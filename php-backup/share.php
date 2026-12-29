<?php
declare(strict_types=1);

/**
 * Dynamic Open Graph / WhatsApp Link Preview Renderer for Mama Coco (/snack/<id>).
 * Injects live absolute https:// og:image (1200x630 branded JPEG card), og:title
 * (with live DB price & pack sizes), and og:description (tagline + ingredients)
 * into index.html so WhatsApp, Instagram, Facebook & Telegram show a rich photo card.
 */

require_once __DIR__ . '/api/config.php';
require_once __DIR__ . '/api/db.php';

$id = preg_replace('/[^a-z0-9_-]/', '', strtolower((string) ($_GET['id'] ?? '')));
$scheme = mc_is_https() ? 'https' : 'http';
$host = $_SERVER['HTTP_HOST'] ?? 'mamacoco-foods.com';
$baseUrl = rtrim(trim(mc_env('SITE_URL')), '/') ?: ($scheme . '://' . $host);

$snackHtmlPath = $id !== '' ? __DIR__ . '/snack/' . $id . '/index.html' : '';
$indexPath = __DIR__ . '/index.html';
if ($snackHtmlPath !== '' && is_file($snackHtmlPath)) {
    $html = file_get_contents($snackHtmlPath);
} elseif (is_file($indexPath)) {
    $html = file_get_contents($indexPath);
} else {
    http_response_code(404);
    echo 'Not found';
    exit;
}

$e = static fn(string $s): string => htmlspecialchars($s, ENT_QUOTES, 'UTF-8');

$title = null;
$desc = null;
$imgPath = null;
$parentId = $id;

if ($id !== '') {
    try {
        $pdo = mc_db();
        $stmt = $pdo->prepare('SELECT * FROM products WHERE sku = ? LIMIT 1');
        $stmt->execute([$id]);
        if ($row = $stmt->fetch()) {
            $parentId = (string) ($row['parent_id'] ?: $row['sku']);
            if ($parentId !== $id) {
                $pStmt = $pdo->prepare('SELECT * FROM products WHERE sku = ? LIMIT 1');
                $pStmt->execute([$parentId]);
                if ($parentRow = $pStmt->fetch()) {
                    $row = $parentRow;
                }
            }
            $sStmt = $pdo->prepare('SELECT weight_label, price FROM products WHERE sku = ? OR parent_id = ? ORDER BY sort_order ASC');
            $sStmt->execute([$parentId, $parentId]);
            $variants = $sStmt->fetchAll();

            $sizes = implode(' / ', array_map(fn($v) => (string) $v['weight_label'], $variants));
            $prices = array_values(array_filter(array_map(fn($v) => $v['price'] !== null ? (int) $v['price'] : null, $variants), fn($x) => $x !== null));
            $priceStr = '';
            if (!empty($prices)) {
                $minP = min($prices);
                $priceStr = (count($prices) > 1 ? 'from ' : '') . '₹' . number_format($minP);
            }

            $name = trim((string) $row['name']);
            $title = $name . ($priceStr !== '' ? " — {$priceStr}" : '') . ($sizes !== '' ? " ({$sizes})" : '') . ' · Mama Coco';
            $line = trim((string) ($row['line'] ?? ''));
            $made = trim((string) ($row['made'] ?? ''));
            $diet = !empty($row['veg']) ? '100% Vegetarian.' : (!empty($row['egg']) ? 'Contains eggs.' : '');
            $desc = trim(implode(' ', array_filter([
                $line,
                $made !== '' ? "Made with: {$made}." : '',
                $diet,
                'Homemade in Perumbavoor, Kerala. Order online (Razorpay / COD).',
            ])));
            if (mb_strlen($desc) > 280) {
                $desc = mb_substr($desc, 0, 277) . '…';
            }

            $shareRel = "/img/share/{$parentId}.jpg";
            $imgPath = is_file(__DIR__ . $shareRel) ? $shareRel : '/img/brand/share.jpg';
        }
    } catch (Throwable) {
        // Fallback to static tags below
    }
}

$pageUrl = $baseUrl . ($parentId !== '' ? '/snack/' . rawurlencode($parentId) : '/shop');

if ($title !== null && $desc !== null && $imgPath !== null) {
    $absImg = str_starts_with($imgPath, 'http') ? $imgPath : ($baseUrl . $imgPath);
    $ogBlock = implode("\n    ", [
        '<title>' . $e($title) . '</title>',
        '<meta name="description" content="' . $e($desc) . '" />',
        '<link rel="canonical" href="' . $e($pageUrl) . '" />',
        '<meta property="og:url" content="' . $e($pageUrl) . '" />',
        '<meta property="og:site_name" content="Mama Coco" />',
        '<meta property="og:type" content="product" />',
        '<meta property="og:title" content="' . $e($title) . '" />',
        '<meta property="og:description" content="' . $e($desc) . '" />',
        '<meta property="og:image" content="' . $e($absImg) . '" />',
        '<meta property="og:image:type" content="image/jpeg" />',
        '<meta property="og:image:width" content="1200" />',
        '<meta property="og:image:height" content="630" />',
        '<meta name="twitter:card" content="summary_large_image" />',
        '<meta name="twitter:title" content="' . $e($title) . '" />',
        '<meta name="twitter:description" content="' . $e($desc) . '" />',
        '<meta name="twitter:image" content="' . $e($absImg) . '" />',
    ]);
    $html = preg_replace('/<title>.*?<\/title>/is', '', $html) ?? $html;
    $html = preg_replace('/<meta\s+(?:name="(?:description|twitter:[^"]+)"|property="og:[^"]+")[^>]*>/i', '', $html) ?? $html;
    $html = preg_replace('/<link\s+rel="canonical"[^>]*>/i', '', $html) ?? $html;
    $html = str_replace('<head>', "<head>\n    " . $ogBlock, $html);
} else {
    $html = preg_replace(
        '/(property="og:image"|name="twitter:image")\s+content="(\/[^"]+)"/i',
        '$1 content="' . $e($baseUrl) . '$2"',
        $html
    ) ?? $html;
}

header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: public, max-age=300');
echo $html;
