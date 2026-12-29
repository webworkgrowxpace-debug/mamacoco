<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/db.php';
require_once __DIR__ . '/order-lib.php';

mc_require_admin();

try {
    $pdo = mc_db();
    $method = $_SERVER['REQUEST_METHOD'];

    if ($method === 'GET') {
        // Orders come 100 at a time, filtered here, so a big day never hides orders from the owner.
        $where = ['1 = 1'];
        $args = [];
        $status = (string) ($_GET['status'] ?? 'all');
        if ($status !== 'all' && $status !== '') { $where[] = 'status = ?'; $args[] = $status; }
        $q = trim((string) ($_GET['q'] ?? ''));
        if ($q !== '') {
            $where[] = '(order_number LIKE ? OR customer_name LIKE ? OR phone LIKE ? OR pin LIKE ?)';
            $like = '%' . addcslashes($q, '%_\\') . '%';
            array_push($args, $like, $like, $like, $like);
        }
        if ((int) ($_GET['before'] ?? 0) > 0) { $where[] = 'id < ?'; $args[] = (int) $_GET['before']; }
        $oStmt = $pdo->prepare('SELECT * FROM orders WHERE ' . implode(' AND ', $where) . ' ORDER BY id DESC LIMIT 101');
        $oStmt->execute($args);
        $orderRows = $oStmt->fetchAll();
        $hasMore = count($orderRows) > 100;
        $orders = array_map(fn($r) => [
            'id' => (int) $r['id'],
            'orderNumber' => $r['order_number'],
            'customerName' => $r['customer_name'],
            'email' => $r['email'] ?? '',
            'phone' => $r['phone'],
            'address' => $r['address'],
            'town' => $r['town'],
            'state' => $r['state'] ?? 'Kerala',
            'pin' => $r['pin'],
            'giftTag' => $r['gift_tag'],
            'note' => $r['note'],
            'items' => json_decode((string) $r['items_json'], true) ?: [],
            'subtotal' => (int) $r['subtotal'],
            'shippingFee' => $r['shipping_fee'] !== null ? (int) $r['shipping_fee'] : null,
            'courierName' => $r['courier_name'],
            'estimatedEtd' => $r['estimated_etd'],
            'appliedWeightKg' => (float) $r['applied_weight_kg'],
            'paymentMode' => $r['payment_mode'],
            'paymentStatus' => $r['payment_status'] ?? 'pending',
            'razorpayPaymentId' => $r['razorpay_payment_id'] ?? null,
            'whatsappNotifiedAt' => $r['whatsapp_notified_at'] ?? null,
            'awbCode' => $r['awb_code'] ?? null,
            'pickupStatus' => $r['pickup_status'] ?? null,
            'pickupScheduledDate' => $r['pickup_scheduled_date'] ?? null,
            'labelUrl' => $r['label_url'] ?? null,
            'grandTotal' => $r['grand_total'] !== null ? (int) $r['grand_total'] : null,
            'status' => $r['status'],
            'createdAt' => mc_iso($r['created_at']),
        ], array_slice($orderRows, 0, 100));
        $sum = $pdo->query(
            "SELECT COUNT(*) AS total, COALESCE(SUM(status = 'confirmed'), 0) AS to_pack,
                    COALESCE(SUM(status IN ('ready_to_pickup', 'shipped')), 0) AS pickups,
                    COALESCE(SUM(IF(status <> 'cancelled' AND payment_status IN ('paid', 'cod_confirmed'), COALESCE(grand_total, subtotal), 0)), 0) AS revenue
             FROM orders"
        )->fetch();
        $orderInfo = ['orders' => $orders, 'hasMoreOrders' => $hasMore, 'orderStats' => [
            'total' => (int) $sum['total'], 'toPack' => (int) $sum['to_pack'], 'pickups' => (int) $sum['pickups'], 'revenue' => (int) $sum['revenue'],
        ]];
        if (($_GET['view'] ?? '') === 'orders') mc_json($orderInfo);

        $skus = mc_load_skus($pdo, true);
        $settings = mc_shipping_settings($pdo);

        mc_json([
            'skus' => $skus,
            ...$orderInfo,
            'shippingSettings' => $settings,
            'integrations' => [
                'razorpay' => mc_env('RAZORPAY_KEY_ID') !== '' && mc_env('RAZORPAY_KEY_SECRET') !== '',
                'shiprocket' => mc_env('SHIPROCKET_EMAIL') !== '' && mc_env('SHIPROCKET_PASSWORD') !== '',
                'whatsapp' => whatsapp_is_configured(),
                'whatsappSent' => whatsapp_sent_this_month($pdo),
                'whatsappLimit' => whatsapp_monthly_limit(),
                'ownerWhatsApp' => mc_env('OWNER_WHATSAPP_NUMBER', '917558888422'),
                'email' => mc_mail_is_configured(),
            ],
        ]);
    }

    if ($method !== 'POST') mc_json(['error' => 'Method not allowed'], 405);

    $body = mc_read_json();
    $action = (string) ($body['action'] ?? '');

    if ($action === 'save-skus-bulk') {
        $rows = is_array($body['skus'] ?? null) ? $body['skus'] : [];
        $upd = $pdo->prepare(
            'UPDATE products SET weight_label=?, price=?, weight_grams=?, length_cm=?, breadth_cm=?, height_cm=?, in_stock=?, is_active=? WHERE sku=?'
        );
        $pdo->beginTransaction();
        $count = 0;
        foreach ($rows as $r) {
            $sku = trim((string) ($r['id'] ?? $r['sku'] ?? ''));
            if ($sku === '') continue;
            $price = ($r['price'] === '' || $r['price'] === null) ? null : max(0, (int) $r['price']);
            $upd->execute([
                trim((string) ($r['weight'] ?? '150g')) ?: '150g',
                $price,
                max(1, (int) ($r['weightGrams'] ?? 180)),
                max(0.5, (float) ($r['length'] ?? 14)),
                max(0.5, (float) ($r['breadth'] ?? 10)),
                max(0.5, (float) ($r['height'] ?? 6)),
                !empty($r['inStock']) ? 1 : 0,
                !empty($r['isActive']) ? 1 : 0,
                $sku,
            ]);
            $count++;
        }
        $pdo->commit();
        mc_json(['ok' => true, 'updated' => $count]);
    }

    if ($action === 'save-sku') {
        $s = $body['sku'] ?? [];
        $id = trim((string) ($s['id'] ?? ''));
        if ($id === '') mc_json(['error' => 'SKU id required.'], 400);
        $price = ($s['price'] === '' || $s['price'] === null) ? null : max(0, (int) $s['price']);
        $pdo->prepare(
            'UPDATE products SET name=?, category=?, weight_label=?, price=?, made=?, line=?, note=?, veg=?, egg=?, weight_grams=?, length_cm=?, breadth_cm=?, height_cm=?, in_stock=?, is_active=? WHERE sku=?'
        )->execute([
            trim((string) ($s['name'] ?? '')),
            trim((string) ($s['category'] ?? 'cookies')),
            trim((string) ($s['weight'] ?? '150g')),
            $price,
            trim((string) ($s['made'] ?? '')) ?: null,
            trim((string) ($s['line'] ?? '')),
            trim((string) ($s['note'] ?? '')),
            !empty($s['veg']) ? 1 : 0,
            !empty($s['egg']) ? 1 : 0,
            max(1, (int) ($s['shipping']['weightGrams'] ?? 180)),
            max(0.5, (float) ($s['shipping']['length'] ?? 14)),
            max(0.5, (float) ($s['shipping']['breadth'] ?? 10)),
            max(0.5, (float) ($s['shipping']['height'] ?? 6)),
            !empty($s['inStock']) ? 1 : 0,
            !empty($s['isActive']) ? 1 : 0,
            $id,
        ]);
        mc_json(['ok' => true]);
    }

    if ($action === 'toggle-stock') {
        $id = trim((string) ($body['id'] ?? $body['sku'] ?? ''));
        if ($id === '') mc_json(['error' => 'SKU id required.'], 400);
        $inStock = !empty($body['inStock']) ? 1 : 0;
        $stmt = $pdo->prepare('UPDATE products SET in_stock = ? WHERE sku = ?');
        $stmt->execute([$inStock, $id]);
        if ($stmt->rowCount() === 0) {
            $chk = $pdo->prepare('SELECT sku FROM products WHERE sku = ? LIMIT 1');
            $chk->execute([$id]);
            if (!$chk->fetch()) mc_json(['error' => 'Snack not found.'], 404);
        }
        mc_json(['ok' => true, 'id' => $id, 'inStock' => (bool) $inStock]);
    }

    $buildReviewLinks = function (array $ord) use ($pdo): array {
        $items = is_array($ord['items_json'] ?? null)
            ? $ord['items_json']
            : (json_decode((string) ($ord['items_json'] ?? '[]'), true) ?: []);
        if (empty($items)) return [];
        $skuToParent = [];
        $rows = $pdo->query('SELECT sku, parent_id, name FROM products')->fetchAll();
        foreach ($rows as $r) {
            $skuToParent[(string) $r['sku']] = [
                'parent' => (string) ($r['parent_id'] ?: $r['sku']),
                'name' => (string) $r['name'],
            ];
        }
        $base = mc_site_base_url();
        $seen = [];
        $links = [];
        foreach ($items as $it) {
            $sku = (string) ($it['sku'] ?? $it['id'] ?? '');
            $parentId = (string) ($skuToParent[$sku]['parent'] ?? $it['of'] ?? $sku);
            if ($parentId === '' || isset($seen[$parentId])) continue;
            $seen[$parentId] = true;
            $links[] = [
                'productId' => $parentId,
                'name' => (string) ($it['name'] ?? ($skuToParent[$sku]['name'] ?? $parentId)),
                'url' => $base . '/snack/' . rawurlencode($parentId) . '/reviews',
            ];
        }
        return $links;
    };

    if ($action === 'update-order-status') {
        $id = (int) ($body['id'] ?? 0);
        $status = (string) ($body['status'] ?? '');
        if (!in_array($status, ['pending', 'confirmed', 'ready_to_pickup', 'shipped', 'delivered', 'cancelled'], true)) {
            mc_json(['error' => 'Invalid status.'], 400);
        }
        $ord = mc_order_by_id($pdo, $id);
        if (!$ord) mc_json(['error' => 'Order not found.'], 404);
        if ($ord['status'] === $status) mc_json(['ok' => true, 'unchanged' => true]);
        if (!mc_order_is_payable_done($ord) && $status !== 'cancelled') {
            mc_json(['error' => 'This order is not paid yet. It moves to Confirmed by itself when the payment arrives.'], 409);
        }
        if ($ord['status'] === 'cancelled' && $status !== 'confirmed') {
            mc_json(['error' => 'This order is cancelled. Set it back to Confirmed first.'], 409);
        }
        // COD money is collected at the door, so delivered means paid.
        $payment = $ord['payment_status'];
        if ($ord['payment_mode'] === 'cod' && $payment !== 'refunded') $payment = $status === 'delivered' ? 'paid' : 'cod_confirmed';
        $upd = $pdo->prepare('UPDATE orders SET status = ?, payment_status = ? WHERE id = ? AND status = ?');
        $upd->execute([$status, $payment, $id, $ord['status']]);
        if ($upd->rowCount() !== 1) mc_json(['error' => 'This order was just changed somewhere else. Refresh and try again.'], 409);
        $ord = mc_order_by_id($pdo, $id);

        $todo = [];
        if ($status === 'cancelled') {
            if ($ord['payment_mode'] === 'prepaid' && $ord['payment_status'] === 'paid') $todo[] = 'refund the customer in Razorpay';
            if (!empty($ord['awb_code'])) $todo[] = 'cancel the pickup in Shiprocket';
        }
        $reply = ['ok' => true, 'paymentStatus' => $payment, 'warning' => $todo ? 'Order cancelled. You still need to ' . implode(' and ', $todo) . '.' : null, 'reviewWhatsapp' => null, 'reviewWaUrl' => null];
        if (in_array($status, ['shipped', 'delivered'], true)) {
            $url = mc_order_link((string) $ord['order_number']);
            $reviewLinks = $status === 'delivered' ? $buildReviewLinks($ord) : [];
            if ($status === 'delivered') $reply['reviewWaUrl'] = whatsapp_build_delivered_review_wa_url($ord, $url, $reviewLinks);
            try { $reply['reviewWhatsapp'] = whatsapp_send_customer_order_update($ord, $url, $status, $reviewLinks); } catch (Throwable) {}
            mc_json_then($reply, 200, fn() => mc_send_customer_order_email($ord, $status, $reviewLinks));
        }
        mc_json($reply);
    }

    if ($action === 'send-review-whatsapp') {
        $id = (int) ($body['id'] ?? 0);
        $oStmt = $pdo->prepare('SELECT * FROM orders WHERE id = ? LIMIT 1');
        $oStmt->execute([$id]);
        $ord = $oStmt->fetch();
        if (!$ord) mc_json(['error' => 'Order not found.'], 404);
        if ($ord['status'] !== 'delivered') mc_json(['error' => 'Send the review link after the order is delivered.'], 409);
        $url = mc_order_link((string) $ord['order_number']);
        $reviewLinks = $buildReviewLinks($ord);
        $reviewWaUrl = whatsapp_build_delivered_review_wa_url($ord, $url, $reviewLinks);
        $wa = whatsapp_send_customer_order_update($ord, $url, 'delivered', $reviewLinks);
        mc_json([
            'ok' => true,
            'sent' => !empty($wa['ok']),
            'unconfigured' => !empty($wa['unconfigured']),
            'skipped' => !empty($wa['skipped']),
            'error' => $wa['error'] ?? null,
            'reviewWaUrl' => $reviewWaUrl,
            'reviewLinks' => $reviewLinks,
        ]);
    }

    if ($action === 'ready-to-pickup') {
        $id = (int) ($body['id'] ?? 0);
        $stmt = $pdo->prepare('SELECT * FROM orders WHERE id = ? LIMIT 1');
        $stmt->execute([$id]);
        $order = $stmt->fetch();
        if (!$order) mc_json(['error' => 'Order not found.'], 404);
        try {
            if (!mc_order_is_payable_done($order) || !in_array($order['status'], ['confirmed', 'ready_to_pickup'], true)) {
                mc_json(['error' => mc_order_is_payable_done($order) ? 'This order is ' . str_replace('_', ' ', $order['status']) . ', so a pickup cannot be booked.' : 'This order is not paid yet, so it cannot be shipped.'], 409);
            }
            $dispatch = shiprocket_dispatch_ready_to_pickup($pdo, $order);
            if ($dispatch['alreadyScheduled']) mc_json($dispatch);
            try {
                $lines = [
                    'Pickup Scheduled with Delivery Partner!',
                    "Order: #{$order['order_number']}",
                    'Courier: ' . ($dispatch['courierName'] ?: 'Assigned'),
                    'AWB Tracking: ' . $dispatch['awbCode'],
                    'Pickup Date: ' . ($dispatch['pickupScheduledDate'] ?: 'Next available slot'),
                ];
                if (!empty($dispatch['labelUrl'])) $lines[] = 'Shipping Label PDF: ' . $dispatch['labelUrl'];
                whatsapp_send_owner_text(implode("\n", $lines));
                $updatedOrder = array_merge($order, [
                    'awb_code' => $dispatch['awbCode'] ?? null,
                    'courier_name' => $dispatch['courierName'] ?? $order['courier_name'],
                    'pickup_scheduled_date' => $dispatch['pickupScheduledDate'] ?? null,
                ]);
                $orderUrl = mc_order_link((string) $order['order_number']);
                whatsapp_send_customer_order_update($updatedOrder, $orderUrl, 'ready_to_pickup');
                mc_send_customer_order_email($updatedOrder, 'ready_to_pickup');
            } catch (Throwable) {}
            mc_json($dispatch);
        } catch (RuntimeException $e) {
            if ($e->getMessage() === 'SHIPROCKET_NOT_CONFIGURED') {
                mc_json(['unconfigured' => true, 'error' => 'Add SHIPROCKET_EMAIL and SHIPROCKET_PASSWORD in .env to notify Shiprocket.'], 503);
            }
            mc_json(['error' => $e->getMessage()], 502);
        }
    }

    if ($action === 'resend-whatsapp') {
        $id = (int) ($body['id'] ?? 0);
        $stmt = $pdo->prepare('SELECT * FROM orders WHERE id = ? LIMIT 1');
        $stmt->execute([$id]);
        $order = $stmt->fetch();
        if (!$order) mc_json(['error' => 'Order not found.'], 404);
        $wa = whatsapp_send_owner_order_alert($pdo, $order);
        if (empty($wa['ok'])) {
            mc_json(['error' => $wa['error'] ?? 'Could not send WhatsApp alert.'], !empty($wa['unconfigured']) ? 503 : 502);
        }
        mc_json(['ok' => true, 'messageId' => $wa['messageId'] ?? null]);
    }

    if ($action === 'save-shipping-settings') {
        $s = $body['settings'] ?? [];
        $pin = trim((string) ($s['pickupPincode'] ?? '683550'));
        if (!preg_match('/^[1-9]\d{5}$/', $pin)) mc_json(['error' => 'Pickup PIN must be 6 digits.'], 400);
        $pdo->prepare(
            'INSERT INTO shipping_settings (id, pickup_pincode, packaging_tare_grams, free_shipping_threshold, courier_mode, cod_enabled)
             VALUES (1, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE pickup_pincode=VALUES(pickup_pincode), packaging_tare_grams=VALUES(packaging_tare_grams), free_shipping_threshold=VALUES(free_shipping_threshold), courier_mode=VALUES(courier_mode), cod_enabled=VALUES(cod_enabled)'
        )->execute([
            $pin,
            max(0, (int) ($s['packagingTareGrams'] ?? 60)),
            max(0, (int) ($s['freeShippingThreshold'] ?? 0)),
            (($s['courierMode'] ?? 'cheapest') === 'recommended') ? 'recommended' : 'cheapest',
            !empty($s['codEnabled']) ? 1 : 0,
        ]);
        mc_json(['ok' => true]);
    }

    mc_json(['error' => 'Unknown admin action.'], 400);
} catch (Throwable $e) {
    if (isset($pdo) && $pdo->inTransaction()) $pdo->rollBack();
    error_log('Mama Coco admin: ' . $e->getMessage());
    mc_json(['error' => 'That did not work. Please refresh and try again.'], 500);
}
