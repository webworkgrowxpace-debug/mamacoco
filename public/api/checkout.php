<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/db.php';
require_once __DIR__ . '/order-lib.php';

mc_start_session();

function razorpay_create_order(int $amountPaise, string $receipt, array $notes = []): array {
    $keyId = trim(mc_env('RAZORPAY_KEY_ID'));
    $keySecret = trim(mc_env('RAZORPAY_KEY_SECRET'));
    if ($keyId === '' || $keySecret === '') {
        throw new RuntimeException('RAZORPAY_NOT_CONFIGURED');
    }

    $ch = curl_init('https://api.razorpay.com/v1/orders');
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_POST => true,
        CURLOPT_USERPWD => $keyId . ':' . $keySecret,
        CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'Accept: application/json'],
        CURLOPT_POSTFIELDS => json_encode([
            'amount' => $amountPaise,
            'currency' => 'INR',
            'receipt' => $receipt,
            'notes' => $notes,
        ]),
        CURLOPT_TIMEOUT => 10,
        CURLOPT_CONNECTTIMEOUT => 5,
    ]);
    $raw = curl_exec($ch);
    $err = curl_error($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    if ($raw === false) throw new RuntimeException('Could not reach Razorpay: ' . $err);
    $data = json_decode($raw, true);
    if ($status < 200 || $status >= 300 || empty($data['id'])) {
        throw new RuntimeException((string) ($data['error']['description'] ?? 'Razorpay order creation failed.'));
    }
    return ['order' => $data, 'keyId' => $keyId];
}

const MC_MAX_QTY = 50;

function build_authoritative_cart(PDO $pdo, array $items, string $pin, bool $isCod): array {
    // Anything we cannot sell exactly as asked is refused; it is never quietly dropped or reduced.
    $qtyBySku = [];
    foreach ($items as $it) {
        $sku = is_array($it) && is_string($it['sku'] ?? null) ? trim($it['sku']) : '';
        $qty = is_array($it) ? (int) ($it['qty'] ?? 0) : 0;
        if ($sku === '' || $qty < 1) continue;
        $qtyBySku[$sku] = ($qtyBySku[$sku] ?? 0) + $qty;
    }
    if (count($qtyBySku) === 0) mc_json(['error' => 'Your snackBox is empty.'], 400);

    $skus = array_map('strval', array_keys($qtyBySku));
    $placeholders = implode(',', array_fill(0, count($skus), '?'));
    $stmt = $pdo->prepare("SELECT sku, name, weight_label, price, weight_grams, length_cm, breadth_cm, height_cm, in_stock FROM products WHERE is_active = 1 AND sku IN ({$placeholders})");
    $stmt->execute($skus);
    $map = [];
    foreach ($stmt->fetchAll() as $r) $map[$r['sku']] = $r;

    $settings = mc_shipping_settings($pdo);
    $snapshot = [];
    $parcelRows = [];
    $subtotal = 0;
    foreach ($qtyBySku as $sku => $qty) {
        $sku = (string) $sku;
        if (!isset($map[$sku])) mc_json(['error' => 'A snack in your snackBox is no longer sold. Please remove it and try again.', 'cartChanged' => true], 400);
        $v = $map[$sku];
        $label = $v['name'] . ' (' . $v['weight_label'] . ')';
        if ((int) $v['in_stock'] !== 1) mc_json(['error' => $label . ' is currently out of stock.', 'cartChanged' => true], 400);
        if ($v['price'] === null) mc_json(['error' => $v['name'] . ' does not have an online price yet.', 'cartChanged' => true], 400);
        if ($qty > MC_MAX_QTY) mc_json(['error' => 'You can order up to ' . MC_MAX_QTY . ' packs of ' . $label . ' online. For more, message us on WhatsApp.'], 400);

        $unitPrice = (int) $v['price'];
        $subtotal += $unitPrice * $qty;
        $parcelRows[] = $v + ['qty' => $qty];
        $snapshot[] = [
            'sku' => $sku,
            'name' => $v['name'],
            'weight' => $v['weight_label'],
            'qty' => $qty,
            'price' => $unitPrice,
            'weightGrams' => (int) $v['weight_grams'],
        ];
    }
    if ($subtotal <= 0) mc_json(['error' => 'No valid priced snacks in your snackBox.'], 400);

    $metrics = mc_parcel_metrics($parcelRows, $settings['packagingTareGrams']);
    $appliedKg = $metrics['appliedWeightKg'];
    $parcelL = $metrics['length'];
    $parcelB = $metrics['breadth'];
    $parcelH = $metrics['height'];

    $shippingFee = 0;
    $courierCompanyId = null;
    $courierName = null;
    $etd = null;
    try {
        $sr = shiprocket_serviceability($pdo, [
            'pickup_postcode' => $settings['pickupPincode'],
            'delivery_postcode' => $pin,
            'weight' => $appliedKg,
            'cod' => $isCod,
            'length' => $parcelL,
            'breadth' => $parcelB,
            'height' => $parcelH,
            'courier_mode' => $settings['courierMode'],
        ]);
        if (empty($sr['serviceable'])) mc_json(['error' => 'Courier delivery is not serviceable to PIN ' . $pin . '.'], 400);
        $shippingFee = (int) $sr['rate'];
        $courierCompanyId = $sr['courierCompanyId'] ?? null;
        $courierName = $sr['courierName'] ?? null;
        $etd = $sr['etd'] ?? null;
    } catch (RuntimeException $e) {
        if ($e->getMessage() === 'SHIPROCKET_NOT_CONFIGURED') {
            $shippingFee = 0;
            $courierName = 'Standard Courier';
        } else {
            error_log('Mama Coco courier rate: ' . $e->getMessage());
            mc_json(['error' => 'We could not check the delivery fee for PIN ' . $pin . ' just now. Please try again in a minute. Your snackBox is saved.'], 502);
        }
    }

    if ($settings['freeShippingThreshold'] > 0 && $subtotal >= $settings['freeShippingThreshold']) {
        $shippingFee = 0;
    }

    return [
        'snapshot' => $snapshot,
        'subtotal' => $subtotal,
        'shippingFee' => $shippingFee,
        'grandTotal' => $subtotal + $shippingFee,
        'courierCompanyId' => $courierCompanyId,
        'courierName' => $courierName,
        'etd' => $etd,
        'appliedWeightKg' => $appliedKg,
        'parcelL' => $parcelL,
        'parcelB' => $parcelB,
        'parcelH' => $parcelH,
    ];
}

function validate_customer_details(array $body): array {
    $name = trim((string) ($body['name'] ?? ''));
    $phone = preg_replace('/\D+/', '', (string) ($body['phone'] ?? ''));
    if (strlen($phone) === 12 && str_starts_with($phone, '91')) $phone = substr($phone, 2);
    elseif (strlen($phone) === 11 && str_starts_with($phone, '0')) $phone = substr($phone, 1);
    $email = trim((string) ($body['email'] ?? ''));
    $address = trim((string) ($body['address'] ?? ''));
    $town = trim((string) ($body['town'] ?? ''));
    $state = trim((string) ($body['state'] ?? '')) ?: 'Kerala';
    $pin = trim((string) ($body['pin'] ?? ''));
    $gift = trim((string) ($body['gift'] ?? ''));
    $note = trim((string) ($body['note'] ?? ''));

    if (strlen($name) < 2) mc_json(['error' => 'Please enter your full name.'], 400);
    if (!preg_match('/^[6-9]\d{9}$/', $phone)) mc_json(['error' => 'Please enter a valid 10-digit mobile number.'], 400);
    if (strlen($address) < 5) mc_json(['error' => 'Please enter your house/street delivery address.'], 400);
    if (strlen($town) < 2) mc_json(['error' => 'Please enter your town or city.'], 400);
    if (!preg_match('/^[1-9]\d{5}$/', $pin)) mc_json(['error' => 'Please enter a valid 6-digit PIN code.'], 400);
    if ($email !== '' && !filter_var($email, FILTER_VALIDATE_EMAIL)) mc_json(['error' => 'Please enter a valid email address.'], 400);

    foreach ([['name', $name, 120], ['email address', $email, 190], ['address', $address, 500], ['town', $town, 120], ['state', $state, 80], ['gift message', $gift, 160], ['note', $note, 1000]] as [$what, $value, $max]) {
        if (mb_strlen($value) > $max) mc_json(['error' => "Please shorten your {$what} (up to {$max} characters)."], 400);
    }

    return compact('name', 'phone', 'email', 'address', 'town', 'state', 'pin', 'gift', 'note');
}

/** The order an earlier tap of the same button already made, if any. */
function find_repeat_order(PDO $pdo, ?string $requestId, string $phone, string $mode): ?array {
    if ($requestId === null) return null;
    $stmt = $pdo->prepare('SELECT * FROM orders WHERE request_id = ? AND phone = ? AND payment_mode = ? LIMIT 1');
    $stmt->execute([$requestId, $phone, $mode]);
    return $stmt->fetch() ?: null;
}

function save_order(PDO $pdo, string $orderNumber, ?string $requestId, ?int $userId, array $cust, array $cart, string $mode, ?string $rzpOrderId): array {
    $isCod = $mode === 'cod';
    $pdo->prepare(
        'INSERT INTO orders (
            order_number, request_id, user_id, customer_name, email, phone, address, town, state, pin, gift_tag, note,
            items_json, subtotal, unpriced_count, shipping_fee, courier_company_id, courier_name, estimated_etd,
            applied_weight_kg, parcel_length_cm, parcel_breadth_cm, parcel_height_cm,
            payment_mode, payment_status, razorpay_order_id, grand_total, status
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    )->execute([
        $orderNumber, $requestId, $userId, $cust['name'], $cust['email'], $cust['phone'], $cust['address'],
        $cust['town'], $cust['state'], $cust['pin'], $cust['gift'], $cust['note'],
        json_encode($cart['snapshot'], JSON_UNESCAPED_UNICODE),
        $cart['subtotal'], $cart['shippingFee'], $cart['courierCompanyId'], $cart['courierName'], $cart['etd'],
        $cart['appliedWeightKg'], $cart['parcelL'], $cart['parcelB'], $cart['parcelH'],
        $mode, $isCod ? 'cod_confirmed' : 'pending', $rzpOrderId, $cart['grandTotal'], $isCod ? 'confirmed' : 'pending',
    ]);
    return mc_order_by_id($pdo, (int) $pdo->lastInsertId());
}

/** The buyer must agree to the exact total. If it moved since the page loaded, say so instead of charging it. */
function check_expected_total(array $body, array $cart): void {
    if (!isset($body['expectedTotal']) || !is_numeric($body['expectedTotal'])) return;
    if ((int) $body['expectedTotal'] === $cart['grandTotal']) return;
    mc_json(['error' => 'The total is now ₹' . $cart['grandTotal'] . '. Please check it and confirm again.', 'cartChanged' => true, 'grandTotal' => $cart['grandTotal']], 409);
}

function razorpay_start_response(array $order): array {
    return [
        'ok' => true,
        'orderNumber' => $order['order_number'],
        'razorpayOrderId' => $order['razorpay_order_id'],
        'amountPaise' => (int) $order['grand_total'] * 100,
        'currency' => 'INR',
        'keyId' => trim(mc_env('RAZORPAY_KEY_ID')),
        'subtotal' => (int) $order['subtotal'],
        'shippingFee' => (int) $order['shipping_fee'],
        'grandTotal' => (int) $order['grand_total'],
        'courierName' => $order['courier_name'],
        'etd' => $order['estimated_etd'],
    ];
}

function format_order_response(array $r): array {
    return [
        'id' => (int) $r['id'],
        'orderNumber' => $r['order_number'],
        'customerName' => $r['customer_name'],
        'email' => $r['email'],
        'phone' => $r['phone'],
        'address' => $r['address'],
        'town' => $r['town'],
        'state' => $r['state'],
        'pin' => $r['pin'],
        'items' => json_decode((string) $r['items_json'], true) ?: [],
        'subtotal' => (int) $r['subtotal'],
        'shippingFee' => $r['shipping_fee'] !== null ? (int) $r['shipping_fee'] : 0,
        'courierName' => $r['courier_name'],
        'estimatedEtd' => $r['estimated_etd'],
        'appliedWeightKg' => (float) $r['applied_weight_kg'],
        'paymentMode' => $r['payment_mode'],
        'paymentStatus' => $r['payment_status'],
        'razorpayPaymentId' => $r['razorpay_payment_id'],
        'grandTotal' => (int) ($r['grand_total'] ?? $r['subtotal']),
        'status' => $r['status'],
        'awbCode' => $r['awb_code'],
        'pickupStatus' => $r['pickup_status'],
        'createdAt' => mc_iso($r['created_at']),
        'receiptToken' => mc_order_receipt_token((string) $r['order_number']),
    ];
}

try {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') mc_json(['error' => 'Method not allowed'], 405);
    $pdo = mc_db();
    $body = mc_read_json();
    $action = (string) ($body['action'] ?? '');

    $requestId = is_string($body['requestId'] ?? null) && preg_match('/^[A-Za-z0-9-]{8,64}$/', $body['requestId']) ? $body['requestId'] : null;
    $items = is_array($body['items'] ?? null) ? $body['items'] : [];

    if ($action === 'create-razorpay-order' || $action === 'place-cod-order') {
        $mode = $action === 'place-cod-order' ? 'cod' : 'prepaid';
        if ($mode === 'cod' && empty(mc_shipping_settings($pdo)['codEnabled'])) mc_json(['error' => 'Cash on Delivery is currently disabled.'], 400);

        $cust = validate_customer_details($body);
        $repeat = function () use ($pdo, $requestId, $cust, $mode): void {
            $order = find_repeat_order($pdo, $requestId, $cust['phone'], $mode);
            if (!$order) return;
            if ($mode === 'cod') mc_json(['ok' => true, 'order' => format_order_response($order)], 200);
            if ($order['payment_status'] === 'paid') mc_json(['ok' => true, 'alreadyPaid' => true, 'order' => format_order_response($order)], 200);
            if ($order['status'] === 'pending') mc_json(razorpay_start_response($order));
            mc_json(['error' => 'This order was closed. Please refresh the page and order again.'], 409);
        };
        $repeat();

        $me = mc_current_user_row($pdo);
        $cart = build_authoritative_cart($pdo, $items, $cust['pin'], $mode === 'cod');
        check_expected_total($body, $cart);

        $orderNumber = mc_new_order_number($pdo);
        $rzpOrderId = null;
        if ($mode === 'prepaid') {
            try {
                $rzp = razorpay_create_order($cart['grandTotal'] * 100, $orderNumber, [
                    'order_number' => $orderNumber,
                    'customer_name' => $cust['name'],
                    'pin' => $cust['pin'],
                ]);
                $rzpOrderId = (string) $rzp['order']['id'];
            } catch (RuntimeException $e) {
                if ($e->getMessage() === 'RAZORPAY_NOT_CONFIGURED') {
                    mc_json(['unconfigured' => true, 'error' => 'Online payment is not available right now.'], 503);
                }
                error_log('Mama Coco Razorpay: ' . $e->getMessage());
                mc_json(['error' => 'Online payment could not be started. Nothing was charged. Please try again.'], 502);
            }
        }

        $userId = $me ? (int) $me['id'] : null;
        try {
            $order = save_order($pdo, $orderNumber, $requestId, $userId, $cust, $cart, $mode, $rzpOrderId);
        } catch (PDOException $e) {
            if (mc_is_duplicate($e)) $repeat();
            throw $e;
        }

        if ($mode === 'prepaid') mc_json(razorpay_start_response($order));
        mc_json_then(
            ['ok' => true, 'order' => format_order_response($order)],
            201,
            fn() => mc_notify_confirmed($pdo, $order),
        );
    }

    if ($action === 'verify-razorpay-payment') {
        $orderNumber = trim((string) ($body['orderNumber'] ?? ''));
        $rzpOrderId = trim((string) ($body['razorpay_order_id'] ?? ''));
        $rzpPaymentId = trim((string) ($body['razorpay_payment_id'] ?? ''));
        $rzpSignature = trim((string) ($body['razorpay_signature'] ?? ''));
        if ($rzpOrderId === '' || $rzpPaymentId === '' || $rzpSignature === '') mc_json(['error' => 'Missing Razorpay verification fields.'], 400);

        $keySecret = trim(mc_env('RAZORPAY_KEY_SECRET'));
        if ($keySecret === '') mc_json(['error' => 'Razorpay secret not configured.'], 500);
        $expected = hash_hmac('sha256', $rzpOrderId . '|' . $rzpPaymentId, $keySecret);
        if (!hash_equals($expected, $rzpSignature)) mc_json(['error' => 'Payment signature verification failed.'], 400);

        // Only the Razorpay order that was paid decides which order is paid. Never trust the order number sent along.
        $stmt = $pdo->prepare('SELECT * FROM orders WHERE razorpay_order_id = ? LIMIT 1');
        $stmt->execute([$rzpOrderId]);
        $order = $stmt->fetch();
        if (!$order || ($orderNumber !== '' && $order['order_number'] !== $orderNumber)) mc_json(['error' => 'Order record not found.'], 404);

        $order = mc_mark_paid($pdo, $order, $rzpPaymentId, $rzpSignature);
        mc_json_then(['ok' => true, 'order' => format_order_response($order)], 200, fn() => mc_notify_confirmed($pdo, $order));
    }

    mc_json(['error' => 'Unknown checkout action.'], 400);
} catch (Throwable $e) {
    error_log('Mama Coco checkout: ' . $e->getMessage());
    mc_json(['error' => 'Something went wrong while placing your order. Please try again.'], 500);
}
