<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/db.php';

function shiprocket_http(string $method, string $url, ?array $body = null, ?string $token = null, int $timeout = 8): array {
    $ch = curl_init($url);
    $headers = ['Content-Type: application/json', 'Accept: application/json'];
    if ($token) {
        $headers[] = 'Authorization: Bearer ' . $token;
    }

    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CUSTOMREQUEST => $method,
        CURLOPT_HTTPHEADER => $headers,
        CURLOPT_TIMEOUT => $timeout,
        CURLOPT_CONNECTTIMEOUT => 5,
    ]);
    if ($body !== null) {
        curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($body));
    }

    $raw = curl_exec($ch);
    $err = curl_error($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    if ($raw === false) {
        throw new RuntimeException('Shiprocket request failed: ' . $err);
    }

    $decoded = json_decode($raw, true);
    return ['status' => $status, 'data' => is_array($decoded) ? $decoded : []];
}

function shiprocket_saved_token(PDO $pdo): ?string {
    $row = $pdo->query('SELECT token, expires_at FROM shiprocket_tokens WHERE id = 1')->fetch();
    return $row && !empty($row['token']) && strtotime((string) $row['expires_at']) > time() ? (string) $row['token'] : null;
}

/** $staleToken: the token Shiprocket just refused, if any. Many buyers at once share one login. */
function shiprocket_get_token(PDO $pdo, ?string $staleToken = null): string {
    $saved = shiprocket_saved_token($pdo);
    if ($saved !== null && $saved !== $staleToken) return $saved;

    $lock = $pdo->query("SELECT GET_LOCK('mc_shiprocket_login', 12)")->fetchColumn();
    try {
        $saved = shiprocket_saved_token($pdo);
        if ($saved !== null && $saved !== $staleToken) return $saved;
        return shiprocket_login($pdo);
    } finally {
        if ($lock) $pdo->query("SELECT RELEASE_LOCK('mc_shiprocket_login')")->fetchColumn();
    }
}

function shiprocket_login(PDO $pdo): string {

    $email = mc_env('SHIPROCKET_EMAIL');
    $password = mc_env('SHIPROCKET_PASSWORD');
    if ($email === '' || $password === '') {
        throw new RuntimeException('SHIPROCKET_NOT_CONFIGURED');
    }

    $res = shiprocket_http('POST', 'https://apiv2.shiprocket.in/v1/external/auth/login', [
        'email' => $email,
        'password' => $password,
    ]);

    if ($res['status'] !== 200 || empty($res['data']['token'])) {
        $msg = (string) ($res['data']['message'] ?? 'Authentication failed');
        throw new RuntimeException('Shiprocket login error: ' . $msg);
    }

    $token = (string) $res['data']['token'];
    $expiresAt = gmdate('Y-m-d H:i:s', time() + (228 * 3600));
    $pdo->prepare(
        'INSERT INTO shiprocket_tokens (id, token, expires_at) VALUES (1, ?, ?)
         ON DUPLICATE KEY UPDATE token = VALUES(token), expires_at = VALUES(expires_at)'
    )->execute([$token, $expiresAt]);

    return $token;
}

/**
 * Courier fee for a parcel. Remembered for 30 minutes so a rush does not send one lookup per buyer;
 * if Shiprocket is down, a fee from the last 3 days is used so orders keep working.
 */
function shiprocket_serviceability(PDO $pdo, array $params): array {
    $key = hash('sha256', json_encode([
        (string) $params['pickup_postcode'], (string) $params['delivery_postcode'], (float) $params['weight'], (bool) $params['cod'],
        (float) $params['length'], (float) $params['breadth'], (float) $params['height'], (string) ($params['courier_mode'] ?? 'cheapest'),
    ]));
    $read = $pdo->prepare('SELECT payload, fetched_at FROM shipping_rate_cache WHERE cache_key = ?');
    $read->execute([$key]);
    $hit = $read->fetch();
    $saved = $hit ? json_decode((string) $hit['payload'], true) : null;
    $age = $hit ? time() - (int) $hit['fetched_at'] : PHP_INT_MAX;
    if (is_array($saved) && $age < 1800) return $saved;

    try {
        $fresh = shiprocket_fetch_rate($pdo, $params);
    } catch (RuntimeException $e) {
        if (is_array($saved) && $age < 3 * 86400 && $e->getMessage() !== 'SHIPROCKET_NOT_CONFIGURED') return $saved;
        throw $e;
    }
    if ($fresh['serviceable']) {
        $pdo->prepare('INSERT INTO shipping_rate_cache (cache_key, payload, fetched_at) VALUES (?, ?, ?)
                       ON DUPLICATE KEY UPDATE payload = VALUES(payload), fetched_at = VALUES(fetched_at)')
            ->execute([$key, json_encode($fresh, JSON_UNESCAPED_UNICODE), time()]);
        if (random_int(1, 200) === 1) $pdo->exec('DELETE FROM shipping_rate_cache WHERE fetched_at < ' . (time() - 3 * 86400));
    }
    return $fresh;
}

function shiprocket_fetch_rate(PDO $pdo, array $params): array {
    $query = http_build_query([
        'pickup_postcode' => $params['pickup_postcode'],
        'delivery_postcode' => $params['delivery_postcode'],
        'weight' => $params['weight'],
        'cod' => $params['cod'] ? 1 : 0,
        'length' => $params['length'],
        'breadth' => $params['breadth'],
        'height' => $params['height'],
    ]);
    $url = 'https://apiv2.shiprocket.in/v1/external/courier/serviceability/?' . $query;

    $token = shiprocket_get_token($pdo);
    $res = shiprocket_http('GET', $url, null, $token);
    if ($res['status'] === 401) {
        $token = shiprocket_get_token($pdo, $token);
        $res = shiprocket_http('GET', $url, null, $token);
    }
    if ($res['status'] !== 200) {
        throw new RuntimeException((string) ($res['data']['message'] ?? 'Unable to check delivery serviceability'));
    }

    $companies = $res['data']['data']['available_courier_companies'] ?? [];
    if (!is_array($companies) || count($companies) === 0) {
        return ['serviceable' => false];
    }

    $mode = $params['courier_mode'] ?? 'cheapest';
    $recommendedId = $res['data']['data']['recommended_courier_company_id'] ?? null;
    $chosen = null;

    if ($mode === 'recommended' && $recommendedId !== null) {
        foreach ($companies as $c) {
            if (($c['courier_company_id'] ?? null) == $recommendedId) {
                $chosen = $c;
                break;
            }
        }
    }
    if ($chosen === null) {
        usort($companies, function ($a, $b) {
            $ra = (float) ($a['rate'] ?? (($a['freight_charge'] ?? 0) + ($a['cod_charges'] ?? 0)));
            $rb = (float) ($b['rate'] ?? (($b['freight_charge'] ?? 0) + ($b['cod_charges'] ?? 0)));
            return $ra <=> $rb;
        });
        $chosen = $companies[0];
    }

    $rate = (int) ceil((float) ($chosen['rate'] ?? (($chosen['freight_charge'] ?? 0) + ($chosen['cod_charges'] ?? 0))));
    return [
        'serviceable' => true,
        'rate' => max(0, $rate),
        'courierCompanyId' => isset($chosen['courier_company_id']) ? (int) $chosen['courier_company_id'] : null,
        'courierName' => (string) ($chosen['courier_name'] ?? 'Courier'),
        'etd' => (string) ($chosen['etd'] ?? ''),
        'estimatedDays' => isset($chosen['estimated_delivery_days']) ? (int) $chosen['estimated_delivery_days'] : null,
    ];
}

function shiprocket_authed_post(PDO $pdo, string $endpoint, array $payload): array {
    $url = 'https://apiv2.shiprocket.in/v1/external/' . ltrim($endpoint, '/');
    $token = shiprocket_get_token($pdo);
    $res = shiprocket_http('POST', $url, $payload, $token, 12);
    if ($res['status'] === 401) {
        $token = shiprocket_get_token($pdo, $token);
        $res = shiprocket_http('POST', $url, $payload, $token, 12);
    }
    return $res;
}

/** Books the courier once per order, even if the button is tapped twice or in two places. */
function shiprocket_dispatch_ready_to_pickup(PDO $pdo, array $order): array {
    $orderId = (int) $order['id'];
    $lockName = 'mc_ship_' . $orderId;
    $lock = $pdo->prepare('SELECT GET_LOCK(?, 20)');
    $lock->execute([$lockName]);
    if (!$lock->fetchColumn()) throw new RuntimeException('This order is already being booked. Check again in a moment.');
    try {
        $stmt = $pdo->prepare('SELECT * FROM orders WHERE id = ?');
        $stmt->execute([$orderId]);
        $fresh = $stmt->fetch();
        if (!$fresh) throw new RuntimeException('Order not found.');
        if (!in_array($fresh['payment_status'], ['paid', 'cod_confirmed'], true)) throw new RuntimeException('This order is not paid yet, so it cannot be shipped.');
        if (!in_array($fresh['status'], ['confirmed', 'ready_to_pickup'], true)) throw new RuntimeException('This order is ' . str_replace('_', ' ', $fresh['status']) . ', so a pickup cannot be booked.');
        $already = $fresh['pickup_status'] === 'scheduled' && !empty($fresh['awb_code']);
        return shiprocket_book_pickup($pdo, $fresh) + ['alreadyScheduled' => $already];
    } finally {
        $rel = $pdo->prepare('SELECT RELEASE_LOCK(?)');
        $rel->execute([$lockName]);
        $rel->fetchColumn();
    }
}

function shiprocket_book_pickup(PDO $pdo, array $order): array {
    $orderId = (int) $order['id'];
    $orderNumber = (string) $order['order_number'];

    $srOrderId = !empty($order['shiprocket_order_id']) ? (int) $order['shiprocket_order_id'] : null;
    $shipmentId = !empty($order['shiprocket_shipment_id']) ? (int) $order['shiprocket_shipment_id'] : null;
    $awbCode = !empty($order['awb_code']) ? (string) $order['awb_code'] : null;
    $courierName = !empty($order['courier_name']) ? (string) $order['courier_name'] : null;
    $pickupStatus = !empty($order['pickup_status']) ? (string) $order['pickup_status'] : null;
    $pickupDate = !empty($order['pickup_scheduled_date']) ? (string) $order['pickup_scheduled_date'] : null;
    $labelUrl = !empty($order['label_url']) ? (string) $order['label_url'] : null;

    if (!$shipmentId) {
        $items = is_array($order['items_json'] ?? null)
            ? $order['items_json']
            : (json_decode((string) ($order['items_json'] ?? '[]'), true) ?: []);

        $orderItems = [];
        foreach ($items as $it) {
            $orderItems[] = [
                'name' => mb_substr((string) ($it['name'] ?? 'Mama Coco Snack') . ' (' . ($it['weight'] ?? '') . ')', 0, 150),
                'sku' => substr((string) ($it['sku'] ?? 'mc-snack'), 0, 50),
                'units' => max(1, (int) ($it['qty'] ?? 1)),
                'selling_price' => max(1, (int) ($it['price'] ?? 0)),
            ];
        }

        $nameParts = preg_split('/\s+/', trim((string) ($order['customer_name'] ?? 'Customer')), 2);
        $firstName = $nameParts[0] ?? 'Customer';
        $lastName = $nameParts[1] ?? '.';
        $digitsPhone = preg_replace('/\D+/', '', (string) ($order['phone'] ?? ''));
        if (strlen($digitsPhone) > 10) {
            $digitsPhone = substr($digitsPhone, -10);
        }

        $isCod = (($order['payment_mode'] ?? 'prepaid') === 'cod');
        $payload = [
            'order_id' => $orderNumber,
            'order_date' => date('Y-m-d H:i', strtotime((string) ($order['created_at'] ?? 'now'))),
            'pickup_location' => mc_env('SHIPROCKET_PICKUP_LOCATION', 'Primary'),
            'billing_customer_name' => $firstName,
            'billing_last_name' => $lastName,
            'billing_address' => trim((string) ($order['address'] ?? '')) ?: (string) ($order['town'] ?? 'Kerala'),
            'billing_city' => (string) ($order['town'] ?? 'Perumbavoor'),
            'billing_pincode' => (string) ($order['pin'] ?? ''),
            'billing_state' => trim((string) ($order['state'] ?? '')) ?: 'Kerala',
            'billing_country' => 'India',
            'billing_email' => trim((string) ($order['email'] ?? '')) ?: 'info@mamacocofoods.com',
            'billing_phone' => $digitsPhone ?: '7558888422',
            'shipping_is_billing' => true,
            'order_items' => $orderItems,
            'payment_method' => $isCod ? 'COD' : 'Prepaid',
            'shipping_charges' => (int) ($order['shipping_fee'] ?? 0),
            'sub_total' => max(1, (int) ($order['subtotal'] ?? 0)),
            'length' => max(1, (float) ($order['parcel_length_cm'] ?? 14)),
            'breadth' => max(1, (float) ($order['parcel_breadth_cm'] ?? 10)),
            'height' => max(1, (float) ($order['parcel_height_cm'] ?? 6)),
            'weight' => max(0.5, (float) ($order['applied_weight_kg'] ?? 0.5)),
        ];

        $createRes = shiprocket_authed_post($pdo, 'orders/create/adhoc', $payload);
        if ($createRes['status'] < 200 || $createRes['status'] >= 300 || empty($createRes['data']['shipment_id'])) {
            throw new RuntimeException((string) ($createRes['data']['message'] ?? 'Shiprocket could not create shipment order.'));
        }
        $srOrderId = (int) ($createRes['data']['order_id'] ?? 0);
        $shipmentId = (int) $createRes['data']['shipment_id'];
        $pdo->prepare('UPDATE orders SET shiprocket_order_id = ?, shiprocket_shipment_id = ? WHERE id = ?')
            ->execute([$srOrderId, $shipmentId, $orderId]);
    }

    if (!$awbCode) {
        $awbPayload = ['shipment_id' => $shipmentId];
        if (!empty($order['courier_company_id'])) {
            $awbPayload['courier_id'] = (int) $order['courier_company_id'];
        }
        $awbRes = shiprocket_authed_post($pdo, 'courier/assign/awb', $awbPayload);
        if (($awbRes['status'] < 200 || $awbRes['status'] >= 300 || empty($awbRes['data']['response']['data']['awb_code'])) && isset($awbPayload['courier_id'])) {
            $awbRes = shiprocket_authed_post($pdo, 'courier/assign/awb', ['shipment_id' => $shipmentId]);
        }
        $awbData = $awbRes['data']['response']['data'] ?? [];
        if (empty($awbData['awb_code'])) {
            throw new RuntimeException((string) ($awbRes['data']['message'] ?? $awbData['awb_assign_error'] ?? 'Shiprocket AWB assignment failed.'));
        }
        $awbCode = (string) $awbData['awb_code'];
        if (!empty($awbData['courier_name'])) {
            $courierName = (string) $awbData['courier_name'];
        }
        $pdo->prepare('UPDATE orders SET awb_code = ?, courier_name = ? WHERE id = ?')->execute([$awbCode, $courierName, $orderId]);
    }

    if ($pickupStatus !== 'scheduled') {
        $pickupRes = shiprocket_authed_post($pdo, 'courier/generate/pickup', ['shipment_id' => [$shipmentId]]);
        if ($pickupRes['status'] >= 200 && $pickupRes['status'] < 300) {
            $pickupStatus = 'scheduled';
            $pickupDate = (string) ($pickupRes['data']['response']['pickup_scheduled_date'] ?? date('Y-m-d'));
        } else {
            throw new RuntimeException((string) ($pickupRes['data']['message'] ?? 'Pickup request could not be scheduled.'));
        }
    }

    if (!$labelUrl) {
        $labelRes = shiprocket_authed_post($pdo, 'courier/generate/label', ['shipment_id' => [$shipmentId]]);
        if ($labelRes['status'] >= 200 && $labelRes['status'] < 300 && !empty($labelRes['data']['label_url'])) {
            $labelUrl = (string) $labelRes['data']['label_url'];
        }
    }

    $pdo->prepare('UPDATE orders SET pickup_status = ?, pickup_scheduled_date = ?, label_url = ?, status = ? WHERE id = ?')
        ->execute([$pickupStatus, $pickupDate, $labelUrl, 'ready_to_pickup', $orderId]);

    return [
        'ok' => true,
        'orderNumber' => $orderNumber,
        'shiprocketOrderId' => $srOrderId,
        'shipmentId' => $shipmentId,
        'awbCode' => $awbCode,
        'courierName' => $courierName,
        'pickupStatus' => $pickupStatus,
        'pickupScheduledDate' => $pickupDate,
        'labelUrl' => $labelUrl,
        'status' => 'ready_to_pickup',
    ];
}

function shiprocket_track_awb(PDO $pdo, string $awbCode): array {
    $awbCode = trim($awbCode);
    if ($awbCode === '') {
        return ['available' => false];
    }
    $url = 'https://apiv2.shiprocket.in/v1/external/courier/track/awb/' . rawurlencode($awbCode);
    $token = shiprocket_get_token($pdo);
    $res = shiprocket_http('GET', $url, null, $token, 8);
    if ($res['status'] === 401) {
        $token = shiprocket_get_token($pdo, $token);
        $res = shiprocket_http('GET', $url, null, $token, 8);
    }
    if ($res['status'] !== 200) {
        return ['available' => false, 'error' => (string) ($res['data']['message'] ?? 'Tracking unavailable right now')];
    }

    $td = $res['data']['tracking_data'] ?? [];
    $shipment = $td['shipment_track'][0] ?? [];
    $activities = $td['shipment_track_activities'] ?? [];
    return [
        'available' => true,
        'trackStatus' => $td['track_status'] ?? null,
        'currentStatus' => (string) ($shipment['current_status'] ?? $td['shipment_status'] ?? ''),
        'courierName' => (string) ($shipment['courier_name'] ?? ''),
        'edd' => (string) ($shipment['edd'] ?? ''),
        'deliveredDate' => (string) ($shipment['delivered_date'] ?? ''),
        'trackUrl' => (string) ($td['track_url'] ?? ("https://shiprocket.co/tracking/{$awbCode}")),
        'activities' => array_slice(array_map(fn($a) => [
            'date' => (string) ($a['date'] ?? ''),
            'status' => (string) ($a['sr-status-label'] ?? $a['status'] ?? ''),
            'activity' => (string) ($a['activity'] ?? ''),
            'location' => (string) ($a['location'] ?? ''),
        ], is_array($activities) ? $activities : []), 0, 15),
    ];
}
