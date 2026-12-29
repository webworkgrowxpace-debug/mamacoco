<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/db.php';
require_once __DIR__ . '/shiprocket.php';
require_once __DIR__ . '/order-lib.php';

mc_start_session();

function map_order_row(array $r, bool $includeAdminFields = false): array {
    $out = [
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
        'unpricedCount' => (int) $r['unpriced_count'],
        'shippingFee' => $r['shipping_fee'] !== null ? (int) $r['shipping_fee'] : null,
        'courierName' => $r['courier_name'],
        'estimatedEtd' => $r['estimated_etd'],
        'appliedWeightKg' => (float) $r['applied_weight_kg'],
        'paymentMode' => $r['payment_mode'],
        'paymentStatus' => $r['payment_status'] ?? 'pending',
        'razorpayOrderId' => $r['razorpay_order_id'] ?? null,
        'razorpayPaymentId' => $r['razorpay_payment_id'] ?? null,
        'awbCode' => $r['awb_code'] ?? null,
        'pickupStatus' => $r['pickup_status'] ?? null,
        'pickupScheduledDate' => $r['pickup_scheduled_date'] ?? null,
        'grandTotal' => $r['grand_total'] !== null ? (int) $r['grand_total'] : null,
        'status' => $r['status'],
        'createdAt' => mc_iso($r['created_at']),
        'receiptToken' => mc_order_receipt_token((string) $r['order_number']),
    ];
    if ($includeAdminFields) {
        $out['labelUrl'] = $r['label_url'] ?? null;
        $out['whatsappNotifiedAt'] = $r['whatsapp_notified_at'] ?? null;
        $out['shiprocketOrderId'] = !empty($r['shiprocket_order_id']) ? (int) $r['shiprocket_order_id'] : null;
        $out['shiprocketShipmentId'] = !empty($r['shiprocket_shipment_id']) ? (int) $r['shiprocket_shipment_id'] : null;
    }
    return $out;
}

try {
    $pdo = mc_db();
    if ($_SERVER['REQUEST_METHOD'] === 'POST') {
        // Someone who ordered as a guest keeps the order in the account they are signed in to now.
        $body = mc_read_json();
        if (($body['action'] ?? '') !== 'claim-order') mc_json(['error' => 'Unknown action.'], 400);
        $me = mc_current_user_row($pdo);
        if (!$me) mc_json(['error' => 'Please sign in first.'], 401);
        $number = trim((string) ($body['order'] ?? ''));
        if (!hash_equals(mc_order_receipt_token($number), (string) ($body['token'] ?? ''))) mc_json(['error' => 'Open the order from your receipt link and try again.'], 403);
        $upd = $pdo->prepare('UPDATE orders SET user_id = ? WHERE order_number = ? AND user_id IS NULL');
        $upd->execute([(int) $me['id'], $number]);
        if ($upd->rowCount() !== 1) mc_json(['error' => 'This order is already saved to an account.'], 409);
        mc_json(['ok' => true]);
    }
    if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
        mc_json(['error' => 'Method not allowed'], 405);
    }

    $me = mc_current_user_row($pdo);
    $orderParam = trim((string) ($_GET['order'] ?? ''));

    if ($orderParam !== '') {
        $stmt = $pdo->prepare('SELECT * FROM orders WHERE order_number = ? LIMIT 1');
        $stmt->execute([$orderParam]);
        $row = $stmt->fetch();
        if (!$row) mc_json(['error' => 'Order not found.'], 404);

        $isAdmin = $me && (($me['role'] ?? '') === 'admin');
        $tokenParam = trim((string) ($_GET['token'] ?? ''));
        $hasValidToken = $tokenParam !== '' && hash_equals(mc_order_receipt_token((string) $row['order_number']), $tokenParam);

        $isOwner = false;
        if ($me) {
            if ((int) ($row['user_id'] ?? 0) === (int) $me['id']) {
                $isOwner = true;
            } elseif (!empty($me['verified_phone']) && $me['verified_phone'] === $row['phone']) {
                $isOwner = true; // only a number proven by WhatsApp OTP counts
            }
        }
        if (!$isAdmin && !$isOwner && !$hasValidToken) {
            mc_json(['error' => 'Please sign in to view this order.'], 403);
        }

        $tracking = null;
        if (!empty($_GET['track']) && !empty($row['awb_code'])) {
            try {
                $tracking = shiprocket_track_awb($pdo, (string) $row['awb_code']);
            } catch (Throwable) {
                $tracking = ['available' => false];
            }
        }
        mc_json(['order' => map_order_row($row, $isAdmin), 'tracking' => $tracking, 'canAdmin' => $isAdmin, 'canClaim' => $me && !$isAdmin && $hasValidToken && !$isOwner && empty($row['user_id'])]);
    }

    if (!$me) mc_json(['error' => 'Please sign in to view your orders.'], 401);

    $myId = (int) $me['id'];
    $stmt = $pdo->prepare('SELECT * FROM orders WHERE user_id = ? OR phone = ? ORDER BY id DESC LIMIT 50');
    $stmt->execute([$myId, $me['verified_phone'] ?: null]);
    $rows = array_map(fn($r) => map_order_row($r, ($me['role'] ?? '') === 'admin'), $stmt->fetchAll());
    mc_json(['orders' => $rows]);
} catch (Throwable $e) {
    mc_json(['error' => 'Could not load orders.'], 500);
}
