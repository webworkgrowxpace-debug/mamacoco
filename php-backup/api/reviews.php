<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/db.php';

mc_start_session();

function mc_parent_product_id(PDO $pdo, string $id): string {
    $stmt = $pdo->prepare('SELECT sku, parent_id FROM products WHERE sku = ? LIMIT 1');
    $stmt->execute([$id]);
    $row = $stmt->fetch();
    if ($row && !empty($row['parent_id'])) {
        return (string) $row['parent_id'];
    }
    return $id;
}

function mc_skus_for_product(PDO $pdo, string $parentId): array {
    $stmt = $pdo->prepare('SELECT sku FROM products WHERE sku = ? OR parent_id = ?');
    $stmt->execute([$parentId, $parentId]);
    $rows = $stmt->fetchAll(PDO::FETCH_COLUMN);
    $all = array_merge([$parentId], array_map('strval', $rows));
    return array_values(array_unique(array_filter($all)));
}

/** The buyer's newest delivered order with this snack, and whether one is still on its way. */
function mc_find_verified_order_for_product(PDO $pdo, array $user, string $parentId): array {
    $skuSet = array_flip(mc_skus_for_product($pdo, $parentId));
    $stmt = $pdo->prepare(
        "SELECT id, order_number, status, items_json FROM orders
         WHERE (user_id = ? OR phone = ?) AND status NOT IN ('cancelled', 'pending')
         ORDER BY (status = 'delivered') DESC, id DESC"
    );
    $stmt->execute([(int) $user['id'], (string) ($user['verified_phone'] ?? '') ?: null]);
    foreach ($stmt->fetchAll() as $ord) {
        foreach (json_decode((string) $ord['items_json'], true) ?: [] as $it) {
            if (!isset($skuSet[(string) ($it['sku'] ?? '')])) continue;
            return $ord['status'] === 'delivered'
                ? ['order' => ['id' => (int) $ord['id'], 'orderNumber' => (string) $ord['order_number']], 'onTheWay' => false]
                : ['order' => null, 'onTheWay' => true];
        }
    }
    return ['order' => null, 'onTheWay' => false];
}

function mc_reviews_payload(PDO $pdo, string $parentId, ?array $user): array {
    $stmt = $pdo->prepare(
        'SELECT id, product_id, user_id, order_number, author_name, rating, title, body, created_at, updated_at
         FROM product_reviews
         WHERE product_id = ?
         ORDER BY updated_at DESC, id DESC'
    );
    $stmt->execute([$parentId]);
    $rows = $stmt->fetchAll();

    $reviews = [];
    $sum = 0;
    $existing = null;
    foreach ($rows as $r) {
        $rating = (int) $r['rating'];
        $sum += $rating;
        $mapped = [
            'id' => (int) $r['id'],
            'productId' => (string) $r['product_id'],
            'authorName' => (string) $r['author_name'],
            'rating' => $rating,
            'title' => (string) ($r['title'] ?? ''),
            'body' => (string) $r['body'],
            'verified' => true,
            'createdAt' => mc_iso((string) $r['created_at']),
            'updatedAt' => mc_iso((string) $r['updated_at']),
            'isMine' => $user ? ((int) $r['user_id'] === (int) $user['id']) : false,
        ];
        if ($mapped['isMine']) $existing = $mapped;
        $reviews[] = $mapped;
    }

    $count = count($reviews);
    $found = $user ? mc_find_verified_order_for_product($pdo, $user, $parentId) : ['order' => null, 'onTheWay' => false];
    $verifiedOrder = $found['order'];

    return [
        'reviews' => $reviews,
        'summary' => [
            'count' => $count,
            'average' => $count > 0 ? round($sum / $count, 1) : 0.0,
        ],
        'eligibility' => [
            'loggedIn' => $user !== null,
            'canReview' => $verifiedOrder !== null,
            'onTheWay' => $found['onTheWay'],
            'hasReviewed' => $existing !== null,
            'orderNumber' => $verifiedOrder['orderNumber'] ?? null,
            'existingReview' => $existing,
        ],
    ];
}

try {
    $pdo = mc_db();
    $method = $_SERVER['REQUEST_METHOD'];
    $me = mc_current_user_row($pdo);

    if ($method === 'GET') {
        $raw = trim((string) ($_GET['product'] ?? ''));
        if ($raw === '' || !preg_match('/^[a-z0-9-]+$/i', $raw)) {
            mc_json(['error' => 'Valid product id is required.'], 400);
        }
        $parentId = mc_parent_product_id($pdo, $raw);
        mc_json(mc_reviews_payload($pdo, $parentId, $me));
    }

    if ($method === 'POST') {
        if (!$me) mc_json(['error' => 'Please sign in to write a review.'], 401);
        $body = mc_read_json();
        $raw = trim((string) ($body['productId'] ?? $body['product'] ?? ''));
        $rating = (int) ($body['rating'] ?? 0);
        $title = trim((string) ($body['title'] ?? ''));
        $text = trim((string) ($body['body'] ?? ''));

        if ($raw === '' || !preg_match('/^[a-z0-9-]+$/i', $raw)) {
            mc_json(['error' => 'Invalid snack.'], 400);
        }
        if ($rating < 1 || $rating > 5) {
            mc_json(['error' => 'Please select a star rating between 1 and 5.'], 400);
        }
        if (mb_strlen($text) < 5 || mb_strlen($text) > 1000) {
            mc_json(['error' => 'Please write a review between 5 and 1000 characters.'], 400);
        }
        if (mb_strlen($title) > 140) $title = mb_substr($title, 0, 140);

        $parentId = mc_parent_product_id($pdo, $raw);
        $found = mc_find_verified_order_for_product($pdo, $me, $parentId);
        $verifiedOrder = $found['order'];
        if (!$verifiedOrder) {
            mc_json(['error' => $found['onTheWay'] ? 'You can review this snack once it has been delivered.' : 'Only customers who have received this snack can write a review.'], 403);
        }

        $authorName = trim((string) ($me['full_name'] ?? ''));
        if ($authorName === '') $authorName = 'Verified Customer';

        $stmt = $pdo->prepare(
            'INSERT INTO product_reviews (product_id, user_id, order_id, order_number, author_name, rating, title, body)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE
               order_id = VALUES(order_id),
               order_number = VALUES(order_number),
               author_name = VALUES(author_name),
               rating = VALUES(rating),
               title = VALUES(title),
               body = VALUES(body),
               updated_at = CURRENT_TIMESTAMP'
        );
        $stmt->execute([
            $parentId,
            (int) $me['id'],
            $verifiedOrder['id'],
            $verifiedOrder['orderNumber'],
            $authorName,
            $rating,
            $title,
            $text,
        ]);

        mc_json(array_merge(['ok' => true], mc_reviews_payload($pdo, $parentId, $me)));
    }

    mc_json(['error' => 'Method not allowed'], 405);
} catch (Throwable $e) {
    error_log('Mama Coco reviews: ' . $e->getMessage());
    mc_json(['error' => 'Reviews are not available right now. Please try again.'], 500);
}
