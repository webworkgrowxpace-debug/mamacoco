<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/db.php';
require_once __DIR__ . '/shiprocket.php';
require_once __DIR__ . '/whatsapp.php';
require_once __DIR__ . '/mailer.php';

/** One parcel calculation, so the fee shown in the snackBox is the fee charged. Mirrors src/lib/shipping.js. */
function mc_parcel_metrics(array $rows, int $tareGrams): array {
    $grams = 0.0; $vol = 0.0; $maxL = 0.0; $maxB = 0.0; $sumH = 0.0;
    foreach ($rows as $v) {
        $qty = (int) $v['qty'];
        $l = max(1.0, (float) $v['length_cm']);
        $b = max(1.0, (float) $v['breadth_cm']);
        $h = max(1.0, (float) $v['height_cm']);
        $grams += max(1, (int) $v['weight_grams']) * $qty;
        $vol += $l * $b * $h * $qty;
        $maxL = max($maxL, $l);
        $maxB = max($maxB, $b);
        $sumH += $h * $qty;
    }
    $actual = round(($grams + $tareGrams) / 1000, 3);
    $volumetric = round($vol / 5000, 3);
    $length = round(max($maxL, 12.0), 1);
    $breadth = round(max($maxB, 10.0), 1);
    return [
        'actualWeightKg' => $actual,
        'volumetricWeightKg' => $volumetric,
        'appliedWeightKg' => max(0.5, ceil(max($actual, $volumetric) * 2) / 2),
        'length' => $length,
        'breadth' => $breadth,
        'height' => round(max(4.0, min($sumH, max($vol / ($length * $breadth), 4.0))), 1),
    ];
}

function mc_new_order_number(PDO $pdo): string {
    $chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
    $chk = $pdo->prepare('SELECT 1 FROM orders WHERE order_number = ?');
    do {
        $code = '';
        for ($i = 0; $i < 6; $i++) $code .= $chars[random_int(0, 31)];
        $number = 'MC-' . date('Ymd') . '-' . $code;
        $chk->execute([$number]);
    } while ($chk->fetch());
    return $number;
}

function mc_order_by_id(PDO $pdo, int $id): ?array {
    $stmt = $pdo->prepare('SELECT * FROM orders WHERE id = ?');
    $stmt->execute([$id]);
    return $stmt->fetch() ?: null;
}

/** Marks an order paid once. A cancelled order stays cancelled; the owner is told to refund it. */
function mc_mark_paid(PDO $pdo, array $order, string $paymentId, ?string $signature = null): array {
    $upd = $pdo->prepare(
        "UPDATE orders SET payment_status = 'paid', status = IF(status = 'pending', 'confirmed', status),
           razorpay_payment_id = ?, razorpay_signature = COALESCE(?, razorpay_signature)
         WHERE id = ? AND payment_status NOT IN ('paid', 'refunded')"
    );
    $upd->execute([$paymentId, $signature, (int) $order['id']]);
    return mc_order_by_id($pdo, (int) $order['id']) ?? $order;
}

/** Sends the order confirmation exactly once, however many requests ask for it. */
function mc_notify_confirmed(PDO $pdo, array $order): void {
    $claim = $pdo->prepare('UPDATE orders SET confirm_sent_at = NOW() WHERE id = ? AND confirm_sent_at IS NULL');
    $claim->execute([(int) $order['id']]);
    if ($claim->rowCount() !== 1) return;

    $number = (string) $order['order_number'];
    if ($order['status'] === 'cancelled') {
        try { whatsapp_send_owner_text("Payment received for CANCELLED order #{$number}. Please refund it in Razorpay."); } catch (Throwable) {}
        return;
    }
    try { whatsapp_send_owner_order_alert($pdo, $order); } catch (Throwable) {}
    try { whatsapp_send_customer_order_update($order, mc_order_link($number), 'confirmed'); } catch (Throwable) {}
    try { mc_send_customer_order_email($order, 'confirmed'); } catch (Throwable) {}
}

function mc_order_is_payable_done(array $order): bool {
    return in_array($order['payment_status'], ['paid', 'cod_confirmed'], true);
}
