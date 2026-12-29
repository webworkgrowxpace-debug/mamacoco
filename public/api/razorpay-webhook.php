<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/db.php';
require_once __DIR__ . '/order-lib.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') mc_json(['error' => 'Method not allowed'], 405);

$rawBody = file_get_contents('php://input') ?: '';
$webhookSecret = trim(mc_env('RAZORPAY_WEBHOOK_SECRET'));
if ($webhookSecret === '') mc_json(['error' => 'RAZORPAY_WEBHOOK_SECRET is not configured.'], 500);

$sig = (string) ($_SERVER['HTTP_X_RAZORPAY_SIGNATURE'] ?? '');
$expected = hash_hmac('sha256', $rawBody, $webhookSecret);
if ($sig === '' || !hash_equals($expected, $sig)) mc_json(['error' => 'Invalid webhook signature.'], 403);

$event = json_decode($rawBody, true);
if (!is_array($event)) mc_json(['ok' => true]);

try {
    if (($event['event'] ?? '') === 'payment.captured') {
        $payment = $event['payload']['payment']['entity'] ?? [];
        $rzpOrderId = (string) ($payment['order_id'] ?? '');
        $rzpPaymentId = (string) ($payment['id'] ?? '');
        if ($rzpOrderId !== '') {
            $pdo = mc_db();
            $stmt = $pdo->prepare('SELECT * FROM orders WHERE razorpay_order_id = ? LIMIT 1');
            $stmt->execute([$rzpOrderId]);
            if ($order = $stmt->fetch()) {
                $order = mc_mark_paid($pdo, $order, $rzpPaymentId);
                mc_json_then(['ok' => true], 200, fn() => mc_notify_confirmed($pdo, $order));
            }
        }
    }
} catch (Throwable $e) {
    error_log('Mama Coco Razorpay webhook: ' . $e->getMessage());
    mc_json(['ok' => false], 500);
}

mc_json(['ok' => true], 200);
