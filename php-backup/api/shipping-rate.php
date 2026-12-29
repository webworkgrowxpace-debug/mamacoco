<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/db.php';
require_once __DIR__ . '/order-lib.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    mc_json(['error' => 'Method not allowed'], 405);
}

try {
    $body = mc_read_json();
    $pin = trim((string) ($body['deliveryPostcode'] ?? ''));
    $items = $body['items'] ?? [];
    $cod = !empty($body['cod']);

    if (!preg_match('/^[1-9]\d{5}$/', $pin)) {
        mc_json(['error' => 'Enter a valid 6-digit Indian PIN code.'], 400);
    }
    if (!is_array($items) || count($items) === 0) {
        mc_json(['error' => 'Your snackBox is empty.'], 400);
    }

    $pdo = mc_db();
    $settings = mc_shipping_settings($pdo);

    $skus = [];
    foreach ($items as $it) {
        if (!empty($it['sku']) && is_string($it['sku'])) {
            $skus[] = $it['sku'];
        }
    }
    $skus = array_values(array_unique($skus));
    if (count($skus) === 0) {
        mc_json(['error' => 'No valid items in snackBox.'], 400);
    }

    $placeholders = implode(',', array_fill(0, count($skus), '?'));
    $stmt = $pdo->prepare("SELECT sku, price, weight_grams, length_cm, breadth_cm, height_cm FROM products WHERE is_active = 1 AND sku IN ({$placeholders})");
    $stmt->execute($skus);
    $map = [];
    foreach ($stmt->fetchAll() as $row) {
        $map[$row['sku']] = $row;
    }

    $rows = [];
    $subtotal = 0;

    foreach ($items as $it) {
        $sku = (string) ($it['sku'] ?? '');
        $qty = max(0, min(50, (int) ($it['qty'] ?? 0)));
        if ($qty === 0 || !isset($map[$sku])) {
            continue;
        }
        $v = $map[$sku];
        $rows[] = $v + ['qty' => $qty];
        if ($v['price'] !== null) {
            $subtotal += ((int) $v['price']) * $qty;
        }
    }

    if (count($rows) === 0) {
        mc_json(['error' => 'No matching snacks found in catalogue.'], 400);
    }

    $metrics = mc_parcel_metrics($rows, $settings['packagingTareGrams']);
    $actualKg = $metrics['actualWeightKg'];
    $volumetricKg = $metrics['volumetricWeightKg'];
    $appliedWeightKg = $metrics['appliedWeightKg'];
    $length = $metrics['length'];
    $breadth = $metrics['breadth'];
    $height = $metrics['height'];

    $allowCod = $settings['codEnabled'] && $cod;

    $result = shiprocket_serviceability($pdo, [
        'pickup_postcode' => $settings['pickupPincode'],
        'delivery_postcode' => $pin,
        'weight' => $appliedWeightKg,
        'cod' => $allowCod,
        'length' => $length,
        'breadth' => $breadth,
        'height' => $height,
        'courier_mode' => $settings['courierMode'],
    ]);

    if (empty($result['serviceable'])) {
        mc_json([
            'serviceable' => false,
            'message' => "Sorry, courier delivery is not available to PIN {$pin} right now.",
            'appliedWeightKg' => $appliedWeightKg,
            'actualWeightKg' => $actualKg,
            'volumetricWeightKg' => $volumetricKg,
        ]);
    }

    $threshold = $settings['freeShippingThreshold'];
    $freeApplied = $threshold > 0 && $subtotal >= $threshold;
    $rate = $freeApplied ? 0 : (int) $result['rate'];

    mc_json([
        'serviceable' => true,
        'rate' => $rate,
        'baseRate' => (int) $result['rate'],
        'freeShippingApplied' => $freeApplied,
        'freeShippingThreshold' => $threshold,
        'courierName' => $result['courierName'],
        'etd' => $result['etd'],
        'estimatedDays' => $result['estimatedDays'],
        'actualWeightKg' => $actualKg,
        'volumetricWeightKg' => $volumetricKg,
        'appliedWeightKg' => $appliedWeightKg,
        'dimensions' => ['length' => $length, 'breadth' => $breadth, 'height' => $height],
        'codEnabled' => $settings['codEnabled'],
    ]);
} catch (RuntimeException $e) {
    if ($e->getMessage() === 'SHIPROCKET_NOT_CONFIGURED') {
        mc_json([
            'serviceable' => null,
            'unconfigured' => true,
            'message' => 'Live courier rates are not configured yet. Add SHIPROCKET_EMAIL and SHIPROCKET_PASSWORD on the server.',
        ], 503);
    }
    mc_json([
        'serviceable' => null,
        'error' => 'Could not fetch live courier rate right now. Please try again shortly.',
    ], 502);
} catch (Throwable $e) {
    mc_json(['error' => 'Unexpected shipping calculation error.'], 500);
}
