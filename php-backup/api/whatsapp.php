<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/db.php';

/** Most messages the site may send in one calendar month (India time). */
function whatsapp_monthly_limit(): int {
    $limit = trim(mc_env('WHATSAPP_MONTHLY_LIMIT'));
    return ctype_digit($limit) ? (int) $limit : 1000;
}

function whatsapp_sent_this_month(PDO $pdo): int {
    $stmt = $pdo->prepare('SELECT sent FROM whatsapp_usage WHERE month = ?');
    $stmt->execute([date('Y-m')]);
    return (int) $stmt->fetchColumn();
}

/** Counts one message before it is sent, in one step, so messages sent together cannot pass the limit. */
function whatsapp_reserve(PDO $pdo, string $month): bool {
    $pdo->prepare('INSERT IGNORE INTO whatsapp_usage (month, sent) VALUES (?, 0)')->execute([$month]);
    $stmt = $pdo->prepare('UPDATE whatsapp_usage SET sent = sent + 1 WHERE month = ? AND sent < ?');
    $stmt->execute([$month, whatsapp_monthly_limit()]);
    return $stmt->rowCount() === 1;
}

function whatsapp_is_configured(): bool {
    return mc_env('WHATSAPP_ACCESS_TOKEN') !== ''
        && mc_env('WHATSAPP_PHONE_NUMBER_ID') !== ''
        && mc_env('OWNER_WHATSAPP_NUMBER') !== '';
}

function whatsapp_graph_post(array $payload): array {
    $token = mc_env('WHATSAPP_ACCESS_TOKEN');
    $phoneId = mc_env('WHATSAPP_PHONE_NUMBER_ID');
    if ($token === '' || $phoneId === '') {
        return ['ok' => false, 'unconfigured' => true, 'error' => 'WhatsApp Cloud API credentials are not configured in .env'];
    }

    // No count, no message: if the database fails here nothing is sent, so the limit always holds.
    $month = date('Y-m');
    try {
        $pdo = mc_db();
        if (!whatsapp_reserve($pdo, $month)) {
            return ['ok' => false, 'limitReached' => true, 'error' => 'WhatsApp limit for this month reached (' . whatsapp_monthly_limit() . ' messages). It starts again on the 1st.'];
        }
    } catch (Throwable $e) {
        error_log('Mama Coco WhatsApp count: ' . $e->getMessage());
        return ['ok' => false, 'error' => 'Could not check the monthly WhatsApp limit.'];
    }

    $url = 'https://graph.facebook.com/v21.0/' . rawurlencode($phoneId) . '/messages';
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_POST => true,
        CURLOPT_HTTPHEADER => [
            'Authorization: Bearer ' . $token,
            'Content-Type: application/json',
        ],
        CURLOPT_POSTFIELDS => json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
        CURLOPT_TIMEOUT => 10,
        CURLOPT_CONNECTTIMEOUT => 5,
    ]);

    $raw = curl_exec($ch);
    $err = curl_error($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    if ($raw === false) {
        // Stays counted: Meta may have sent it even though no answer came back.
        return ['ok' => false, 'error' => 'WhatsApp request failed: ' . $err];
    }

    $data = json_decode($raw, true);
    if ($status < 200 || $status >= 300) {
        $pdo->prepare('UPDATE whatsapp_usage SET sent = sent - 1 WHERE month = ? AND sent > 0')->execute([$month]);
        $msg = (string) ($data['error']['message'] ?? 'Meta WhatsApp API error (HTTP ' . $status . ')');
        return ['ok' => false, 'status' => $status, 'error' => $msg, 'raw' => $data];
    }

    return ['ok' => true, 'messageId' => (string) ($data['messages'][0]['id'] ?? ''), 'raw' => $data];
}

function whatsapp_format_items_line(array $items): string {
    $parts = [];
    foreach ($items as $it) {
        $parts[] = ($it['name'] ?? 'Snack') . ' (' . ($it['weight'] ?? '') . ') x' . (int) ($it['qty'] ?? 1);
    }
    return implode(', ', $parts);
}

function whatsapp_send_owner_order_alert(PDO $pdo, array $order): array {
    $ownerTo = preg_replace('/\D+/', '', mc_env('OWNER_WHATSAPP_NUMBER', '917558888422'));
    if (!whatsapp_is_configured() || $ownerTo === '') {
        return ['ok' => false, 'unconfigured' => true, 'error' => 'Set WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID, and OWNER_WHATSAPP_NUMBER in .env'];
    }

    $orderNumber = (string) $order['order_number'];
    $items = is_array($order['items_json'] ?? null)
        ? $order['items_json']
        : (json_decode((string) ($order['items_json'] ?? '[]'), true) ?: []);

    $itemsSummary = whatsapp_format_items_line($items);
    $paymentLabel = (($order['payment_mode'] ?? 'prepaid') === 'cod')
        ? 'Cash on Delivery (COD)'
        : 'PAID via Razorpay' . (!empty($order['razorpay_payment_id']) ? ' (' . $order['razorpay_payment_id'] . ')' : '');
    $totalRs = 'Rs.' . (int) ($order['grand_total'] ?? $order['subtotal'] ?? 0);
    $addressLine = trim(($order['address'] ?? '') . ', ' . ($order['town'] ?? '') . ' - PIN ' . ($order['pin'] ?? ''), ', ');
    $buttonPayload = 'READY_PICKUP:' . $orderNumber;

    $templateName = trim(mc_env('WHATSAPP_ORDER_TEMPLATE'));
    if ($templateName !== '') {
        $payload = [
            'messaging_product' => 'whatsapp',
            'to' => $ownerTo,
            'type' => 'template',
            'template' => [
                'name' => $templateName,
                'language' => ['code' => 'en'],
                'components' => [
                    [
                        'type' => 'body',
                        'parameters' => [
                            ['type' => 'text', 'text' => $orderNumber],
                            ['type' => 'text', 'text' => (string) $order['customer_name'] . ' (' . ($order['phone'] ?: 'No phone') . ')'],
                            ['type' => 'text', 'text' => $addressLine],
                            ['type' => 'text', 'text' => mb_substr($itemsSummary, 0, 200)],
                            ['type' => 'text', 'text' => $totalRs . ' · ' . $paymentLabel],
                        ],
                    ],
                    [
                        'type' => 'button',
                        'sub_type' => 'quick_reply',
                        'index' => '0',
                        'parameters' => [['type' => 'payload', 'payload' => $buttonPayload]],
                    ],
                ],
            ],
        ];
    } else {
        $lines = [
            "Order #{$orderNumber}",
            "Payment: {$paymentLabel}",
            "Total: {$totalRs} (Parcel: {$order['applied_weight_kg']} kg)",
            'Customer: ' . $order['customer_name'] . ($order['phone'] ? ' · ' . $order['phone'] : ''),
            "Address: {$addressLine}",
            "Snacks: {$itemsSummary}",
        ];
        if (!empty($order['courier_name'])) $lines[] = 'Courier: ' . $order['courier_name'];
        if (!empty($order['gift_tag'])) $lines[] = 'Gift hamper: ' . $order['gift_tag'];
        if (!empty($order['note'])) $lines[] = 'Note: ' . $order['note'];

        $payload = [
            'messaging_product' => 'whatsapp',
            'recipient_type' => 'individual',
            'to' => $ownerTo,
            'type' => 'interactive',
            'interactive' => [
                'type' => 'button',
                'header' => ['type' => 'text', 'text' => 'New Mama Coco Order Confirmed'],
                'body' => ['text' => mb_substr(implode("\n", $lines), 0, 1000)],
                'footer' => ['text' => 'Pack the snackBox & tap below to notify Shiprocket'],
                'action' => [
                    'buttons' => [[
                        'type' => 'reply',
                        'reply' => ['id' => $buttonPayload, 'title' => 'Ready to Pick Up'],
                    ]],
                ],
            ],
        ];
    }

    $res = whatsapp_graph_post($payload);
    if ($res['ok'] && !empty($order['id'])) {
        $pdo->prepare('UPDATE orders SET whatsapp_msg_id = ?, whatsapp_notified_at = NOW() WHERE id = ?')
            ->execute([$res['messageId'] ?? null, (int) $order['id']]);
    }
    return $res;
}

function whatsapp_send_owner_text(string $text): array {
    $ownerTo = preg_replace('/\D+/', '', mc_env('OWNER_WHATSAPP_NUMBER', '917558888422'));
    if (!whatsapp_is_configured() || $ownerTo === '') {
        return ['ok' => false, 'unconfigured' => true];
    }
    return whatsapp_graph_post([
        'messaging_product' => 'whatsapp',
        'to' => $ownerTo,
        'type' => 'text',
        'text' => ['preview_url' => true, 'body' => $text],
    ]);
}

function whatsapp_send_login_otp(string $phone10, string $otp): array {
    if (mc_env('WHATSAPP_ACCESS_TOKEN') === '' || mc_env('WHATSAPP_PHONE_NUMBER_ID') === '') {
        return ['ok' => false, 'unconfigured' => true, 'error' => 'WhatsApp Cloud API credentials are not configured in .env'];
    }
    $to = '91' . preg_replace('/\D+/', '', $phone10);
    $templateName = trim(mc_env('WHATSAPP_OTP_TEMPLATE'));
    if ($templateName !== '') {
        return whatsapp_graph_post([
            'messaging_product' => 'whatsapp',
            'to' => $to,
            'type' => 'template',
            'template' => [
                'name' => $templateName,
                'language' => ['code' => 'en'],
                'components' => [
                    ['type' => 'body', 'parameters' => [['type' => 'text', 'text' => $otp]]],
                    ['type' => 'button', 'sub_type' => 'url', 'index' => '0', 'parameters' => [['type' => 'text', 'text' => $otp]]],
                ],
            ],
        ]);
    }
    return whatsapp_graph_post([
        'messaging_product' => 'whatsapp',
        'recipient_type' => 'individual',
        'to' => $to,
        'type' => 'text',
        'text' => [
            'preview_url' => false,
            'body' => "Your Mama Coco login OTP is *{$otp}*. Valid for 5 minutes. Do not share this code with anyone.",
        ],
    ]);
}

function whatsapp_build_delivered_review_message(array $order, string $orderUrl, array $reviewLinks = []): string {
    $name = (string) ($order['customer_name'] ?? 'Customer');
    $orderNum = (string) ($order['order_number'] ?? '');
    $lines = [
        "Hi {$name}, your Mama Coco snackBox #{$orderNum} has been delivered! 🍪💛",
        '',
        'Hope every bite feels homemade with love! Could you take 30 seconds to share a quick verified review?',
    ];
    if (!empty($reviewLinks)) {
        $lines[] = '';
        foreach ($reviewLinks as $item) {
            $lines[] = '⭐ Review ' . ($item['name'] ?? 'your snack') . ':';
            $lines[] = (string) ($item['url'] ?? $orderUrl);
        }
        $lines[] = '';
        $lines[] = '(Sign in with your order phone number to post your verified review.)';
    }
    $lines[] = "Order receipt: {$orderUrl}";
    return implode("\n", $lines);
}

function whatsapp_build_delivered_review_wa_url(array $order, string $orderUrl, array $reviewLinks = []): ?string {
    $digits = substr(preg_replace('/\D+/', '', (string) ($order['phone'] ?? '')), -10);
    if (!preg_match('/^[6-9]\d{9}$/', $digits)) {
        return null;
    }
    $text = whatsapp_build_delivered_review_message($order, $orderUrl, $reviewLinks);
    return 'https://wa.me/91' . $digits . '?text=' . rawurlencode($text);
}

function whatsapp_send_customer_order_update(array $order, string $orderUrl, string $event = 'confirmed', array $reviewLinks = []): array {
    $digits = substr(preg_replace('/\D+/', '', (string) ($order['phone'] ?? '')), -10);
    $validPhone = (bool) preg_match('/^[6-9]\d{9}$/', $digits);
    $reviewWaUrl = ($event === 'delivered' && $validPhone) ? whatsapp_build_delivered_review_wa_url($order, $orderUrl, $reviewLinks) : null;
    if (mc_env('WHATSAPP_ACCESS_TOKEN') === '' || mc_env('WHATSAPP_PHONE_NUMBER_ID') === '') {
        return ['ok' => false, 'unconfigured' => true, 'waUrl' => $reviewWaUrl];
    }
    if (!$validPhone) {
        return ['ok' => false, 'skipped' => true];
    }
    $to = '91' . $digits;
    $orderNum = (string) ($order['order_number'] ?? '');
    $name = (string) ($order['customer_name'] ?? 'Customer');
    $totalRs = 'Rs.' . (int) ($order['grand_total'] ?? $order['subtotal'] ?? 0);
    $payLabel = (($order['payment_mode'] ?? 'prepaid') === 'cod') ? 'Cash on Delivery' : 'Paid via Razorpay';

    if ($event === 'ready_to_pickup' || $event === 'shipped') {
        $tpl = trim(mc_env('WHATSAPP_CUSTOMER_SHIPPED_TEMPLATE'));
        $courier = (string) ($order['courier_name'] ?? 'Courier Partner');
        $awb = (string) ($order['awb_code'] ?? 'Pending');
        if ($tpl !== '') {
            return whatsapp_graph_post([
                'messaging_product' => 'whatsapp',
                'to' => $to,
                'type' => 'template',
                'template' => [
                    'name' => $tpl,
                    'language' => ['code' => 'en'],
                    'components' => [[
                        'type' => 'body',
                        'parameters' => [
                            ['type' => 'text', 'text' => $name],
                            ['type' => 'text', 'text' => $orderNum],
                            ['type' => 'text', 'text' => $courier],
                            ['type' => 'text', 'text' => $awb],
                            ['type' => 'text', 'text' => $orderUrl],
                        ],
                    ]],
                ],
            ]);
        }
        return whatsapp_graph_post([
            'messaging_product' => 'whatsapp',
            'to' => $to,
            'type' => 'text',
            'text' => [
                'preview_url' => true,
                'body' => "Hi {$name}, your Mama Coco order #{$orderNum} is packed and scheduled for pickup!\nCourier: {$courier}\nAWB Tracking: {$awb}\nTrack order: {$orderUrl}",
            ],
        ]);
    }

    if ($event === 'delivered') {
        $tpl = trim(mc_env('WHATSAPP_CUSTOMER_REVIEW_TEMPLATE'));
        $primaryReviewUrl = (string) ($reviewLinks[0]['url'] ?? $orderUrl);
        if ($tpl !== '') {
            $res = whatsapp_graph_post([
                'messaging_product' => 'whatsapp',
                'to' => $to,
                'type' => 'template',
                'template' => [
                    'name' => $tpl,
                    'language' => ['code' => 'en'],
                    'components' => [[
                        'type' => 'body',
                        'parameters' => [
                            ['type' => 'text', 'text' => $name],
                            ['type' => 'text', 'text' => $orderNum],
                            ['type' => 'text', 'text' => $primaryReviewUrl],
                        ],
                    ]],
                ],
            ]);
            $res['waUrl'] = $reviewWaUrl;
            return $res;
        }
        $res = whatsapp_graph_post([
            'messaging_product' => 'whatsapp',
            'to' => $to,
            'type' => 'text',
            'text' => [
                'preview_url' => true,
                'body' => whatsapp_build_delivered_review_message($order, $orderUrl, $reviewLinks),
            ],
        ]);
        $res['waUrl'] = $reviewWaUrl;
        return $res;
    }

    $tpl = trim(mc_env('WHATSAPP_CUSTOMER_ORDER_TEMPLATE'));
    if ($tpl !== '') {
        return whatsapp_graph_post([
            'messaging_product' => 'whatsapp',
            'to' => $to,
            'type' => 'template',
            'template' => [
                'name' => $tpl,
                'language' => ['code' => 'en'],
                'components' => [[
                    'type' => 'body',
                    'parameters' => [
                        ['type' => 'text', 'text' => $name],
                        ['type' => 'text', 'text' => $orderNum],
                        ['type' => 'text', 'text' => $totalRs . ' (' . $payLabel . ')'],
                        ['type' => 'text', 'text' => $orderUrl],
                    ],
                ]],
            ],
        ]);
    }

    return whatsapp_graph_post([
        'messaging_product' => 'whatsapp',
        'to' => $to,
        'type' => 'text',
        'text' => [
            'preview_url' => true,
            'body' => "Hi {$name}, thank you for your Mama Coco order #{$orderNum}!\nTotal: {$totalRs} ({$payLabel})\nWe will pack your snacks fresh and update you as soon as pickup is scheduled.\nView order details: {$orderUrl}",
        ],
    ]);
}
