<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/db.php';

try {
    header('Cache-Control: no-store, no-cache, must-revalidate');
    $pdo = mc_db();
    $skus = mc_load_skus($pdo, false);
    $settings = mc_shipping_settings($pdo);

    mc_json([
        'skus' => $skus,
        'shippingSettings' => [
            'pickupPincode' => $settings['pickupPincode'],
            'packagingTareGrams' => $settings['packagingTareGrams'],
            'freeShippingThreshold' => $settings['freeShippingThreshold'],
            'codEnabled' => $settings['codEnabled'],
        ],
    ]);
} catch (Throwable $e) {
    mc_json(['error' => 'Failed to load products.'], 500);
}
