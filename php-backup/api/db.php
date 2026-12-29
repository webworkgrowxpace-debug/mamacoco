<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';

function mc_db(): PDO {
    static $pdo = null;
    if ($pdo instanceof PDO) {
        return $pdo;
    }

    $host = mc_env('DB_HOST', 'localhost');
    $name = mc_env('DB_NAME');
    $user = mc_env('DB_USER');
    $pass = mc_env('DB_PASS');

    if ($name === '' || $user === '') {
        throw new RuntimeException('Database credentials are not configured in mamacoco-config.env');
    }

    $dsn = "mysql:host={$host};dbname={$name};charset=utf8mb4";
    // In a rush MySQL can briefly refuse new connections; wait a moment instead of failing the order.
    for ($try = 1; ; $try++) {
        try {
            $pdo = new PDO($dsn, $user, $pass, [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                PDO::ATTR_EMULATE_PREPARES => false,
            ]);
            $pdo->exec("SET time_zone = '+05:30'");
            return $pdo;
        } catch (PDOException $e) {
            $pdo = null;
            if ($try >= 6 || !in_array((int) $e->getCode(), [1040, 1203, 1226], true)) throw $e;
            usleep(random_int(200, 700) * 1000);
        }
    }
}

function mc_load_skus(PDO $pdo, bool $includeInactive = false): array {
    $sql = $includeInactive
        ? 'SELECT * FROM products ORDER BY sort_order ASC, sku ASC'
        : 'SELECT * FROM products WHERE is_active = 1 ORDER BY sort_order ASC, sku ASC';
    $rows = $pdo->query($sql)->fetchAll();

    return array_map(fn($r) => [
        'id' => (string) $r['sku'],
        'of' => $r['parent_id'] ?: null,
        'name' => (string) $r['name'],
        'category' => (string) $r['category'],
        'weight' => (string) $r['weight_label'],
        'price' => $r['price'] !== null ? (int) $r['price'] : null,
        'made' => $r['made'] ?: null,
        'line' => (string) $r['line'],
        'note' => (string) $r['note'],
        'veg' => (bool) $r['veg'],
        'egg' => (bool) $r['egg'],
        'inStock' => (bool) $r['in_stock'],
        'isActive' => (bool) $r['is_active'],
        'imageUrl' => $r['image_url'] ?: null,
        'sortOrder' => (int) $r['sort_order'],
        'shipping' => [
            'weightGrams' => (int) $r['weight_grams'],
            'length' => (float) $r['length_cm'],
            'breadth' => (float) $r['breadth_cm'],
            'height' => (float) $r['height_cm'],
        ],
    ], $rows);
}

function mc_shipping_settings(PDO $pdo): array {
    $row = $pdo->query('SELECT * FROM shipping_settings WHERE id = 1')->fetch();
    if (!$row) {
        return [
            'pickupPincode' => mc_env('PICKUP_PINCODE', '683550'),
            'packagingTareGrams' => (int) mc_env('PACKAGING_TARE_GRAMS', '60'),
            'freeShippingThreshold' => (int) mc_env('FREE_SHIPPING_THRESHOLD', '0'),
            'courierMode' => 'cheapest',
            'codEnabled' => true,
        ];
    }
    return [
        'pickupPincode' => (string) $row['pickup_pincode'],
        'packagingTareGrams' => (int) $row['packaging_tare_grams'],
        'freeShippingThreshold' => (int) $row['free_shipping_threshold'],
        'courierMode' => (string) $row['courier_mode'],
        'codEnabled' => (bool) $row['cod_enabled'],
    ];
}
