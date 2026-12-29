<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/db.php';
require_once __DIR__ . '/shiprocket.php';
require_once __DIR__ . '/whatsapp.php';
require_once __DIR__ . '/mailer.php';

if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    $mode = $_GET['hub_mode'] ?? $_GET['hub.mode'] ?? '';
    $token = $_GET['hub_verify_token'] ?? $_GET['hub.verify_token'] ?? '';
    $challenge = $_GET['hub_challenge'] ?? $_GET['hub.challenge'] ?? '';

    $expectedToken = mc_env('WHATSAPP_VERIFY_TOKEN', 'mamacoco_wa_verify_2026');
    if ($mode === 'subscribe' && $token !== '' && hash_equals($expectedToken, (string) $token)) {
        http_response_code(200);
        header('Content-Type: text/plain; charset=utf-8');
        echo (string) $challenge;
        exit;
    }
    http_response_code(403);
    echo 'Forbidden';
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') mc_json(['error' => 'Method not allowed'], 405);

$rawBody = file_get_contents('php://input') ?: '';
$appSecret = trim(mc_env('WHATSAPP_APP_SECRET'));
if ($appSecret === '') mc_json(['error' => 'WHATSAPP_APP_SECRET is not configured.'], 503);
$sigHeader = (string) ($_SERVER['HTTP_X_HUB_SIGNATURE_256'] ?? '');
if (!hash_equals('sha256=' . hash_hmac('sha256', $rawBody, $appSecret), $sigHeader)) {
    mc_json(['error' => 'Invalid webhook signature.'], 403);
}

$payload = json_decode($rawBody, true);
if (!is_array($payload)) mc_json(['ok' => true]);

$ownerDigits = preg_replace('/\D+/', '', mc_env('OWNER_WHATSAPP_NUMBER', '917558888422'));
$handled = [];

try {
    $pdo = mc_db();
    foreach (($payload['entry'] ?? []) as $entry) {
        foreach (($entry['changes'] ?? []) as $change) {
            foreach (($change['value']['messages'] ?? []) as $msg) {
                $from = preg_replace('/\D+/', '', (string) ($msg['from'] ?? ''));
                if ($ownerDigits !== '' && $from !== '' && !str_ends_with($from, substr($ownerDigits, -10))) continue;

                $buttonId = '';
                if (($msg['type'] ?? '') === 'interactive' && ($msg['interactive']['type'] ?? '') === 'button_reply') {
                    $buttonId = (string) ($msg['interactive']['button_reply']['id'] ?? '');
                } elseif (($msg['type'] ?? '') === 'button') {
                    $buttonId = (string) ($msg['button']['payload'] ?? '');
                }
                if (!str_starts_with($buttonId, 'READY_PICKUP:')) continue;

                $orderNumber = trim(substr($buttonId, strlen('READY_PICKUP:')));
                if ($orderNumber === '') continue;

                $stmt = $pdo->prepare('SELECT * FROM orders WHERE order_number = ? LIMIT 1');
                $stmt->execute([$orderNumber]);
                $order = $stmt->fetch();
                if (!$order) {
                    whatsapp_send_owner_text("Order {$orderNumber} was not found in Mama Coco database.");
                    continue;
                }

                if ($order['pickup_status'] === 'scheduled' && !empty($order['awb_code'])) {
                    whatsapp_send_owner_text("Pickup is ALREADY scheduled for #{$orderNumber}.\nCourier: {$order['courier_name']}\nAWB: {$order['awb_code']}");
                    $handled[] = ['orderNumber' => $orderNumber, 'alreadyScheduled' => true];
                    continue;
                }

                try {
                    $dispatch = shiprocket_dispatch_ready_to_pickup($pdo, $order);
                    if (!empty($dispatch['alreadyScheduled'])) { $handled[] = $dispatch; continue; }
                    $replyLines = [
                        'Pickup Scheduled with Delivery Partner!',
                        "Order: #{$orderNumber}",
                        'Courier: ' . ($dispatch['courierName'] ?: 'Assigned'),
                        'AWB Tracking: ' . $dispatch['awbCode'],
                        'Pickup Date: ' . ($dispatch['pickupScheduledDate'] ?: 'Next available slot'),
                    ];
                    if (!empty($dispatch['labelUrl'])) $replyLines[] = 'Shipping Label PDF: ' . $dispatch['labelUrl'];
                    whatsapp_send_owner_text(implode("\n", $replyLines));

                    $updatedOrder = array_merge($order, [
                        'awb_code' => $dispatch['awbCode'] ?? null,
                        'courier_name' => $dispatch['courierName'] ?? $order['courier_name'],
                        'pickup_scheduled_date' => $dispatch['pickupScheduledDate'] ?? null,
                    ]);
                    $orderUrl = mc_order_link($orderNumber);
                    try { whatsapp_send_customer_order_update($updatedOrder, $orderUrl, 'ready_to_pickup'); } catch (Throwable) {}
                    try { mc_send_customer_order_email($updatedOrder, 'ready_to_pickup'); } catch (Throwable) {}
                    $handled[] = $dispatch;
                } catch (Throwable $srErr) {
                    whatsapp_send_owner_text("Could not schedule Shiprocket pickup for #{$orderNumber}:\n" . $srErr->getMessage());
                    $handled[] = ['orderNumber' => $orderNumber, 'error' => $srErr->getMessage()];
                }
            }
        }
    }
} catch (Throwable $e) {
    error_log('Mama Coco WhatsApp webhook: ' . $e->getMessage());
    mc_json(['ok' => false], 200);
}

mc_json(['ok' => true, 'handled' => $handled], 200);
