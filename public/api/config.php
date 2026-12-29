<?php
declare(strict_types=1);

date_default_timezone_set('Asia/Kolkata');

/**
 * Loads server-only configuration from outside public_html (Hostinger) or local .env.
 * Never expose this file publicly (blocked by .htaccess).
 */
function mc_env(string $key, string $default = ''): string {
    static $loaded = false;
    static $vars = [];

    if (!$loaded) {
        $loaded = true;
        $candidates = [
            dirname(__DIR__, 2) . '/mamacoco-config.env',
            dirname(__DIR__) . '/.env',
        ];
        foreach ($candidates as $path) {
            if (!is_readable($path)) {
                continue;
            }
            $lines = file($path, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
            if ($lines === false) {
                continue;
            }
            foreach ($lines as $line) {
                $line = trim($line);
                if ($line === '' || str_starts_with($line, '#') || !str_contains($line, '=')) {
                    continue;
                }
                [$k, $v] = explode('=', $line, 2);
                $k = trim($k);
                $v = trim($v);
                if ((str_starts_with($v, '"') && str_ends_with($v, '"')) || (str_starts_with($v, "'") && str_ends_with($v, "'"))) {
                    $v = substr($v, 1, -1);
                }
                $vars[$k] = $v;
            }
            break;
        }
    }

    if (array_key_exists($key, $vars)) {
        return $vars[$key];
    }
    $sys = getenv($key);
    return $sys !== false ? (string) $sys : $default;
}

function mc_is_https(): bool {
    return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
}

function mc_start_session(): void {
    if (session_status() === PHP_SESSION_ACTIVE) {
        return;
    }
    session_set_cookie_params([
        'lifetime' => 60 * 60 * 24 * 365,
        'path' => '/',
        'httponly' => true,
        'secure' => mc_is_https(),
        'samesite' => 'Lax',
    ]);
    session_start();
}

function mc_issue_persistent_login(PDO $pdo, array $userRow): void {
    mc_start_session();
    session_regenerate_id(true);
    $userId = (int) $userRow['id'];
    $_SESSION['user_id'] = $userId;
    $_SESSION['email'] = (string) ($userRow['email'] ?? '');
    $_SESSION['role'] = (string) ($userRow['role'] ?? 'customer');

    $rawToken = bin2hex(random_bytes(32));
    $hash = hash('sha256', $rawToken);
    $expiresAt = gmdate('Y-m-d H:i:s', time() + (365 * 86400));
    try {
        $pdo->prepare('INSERT INTO user_sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
            ->execute([$hash, $userId, $expiresAt]);
    } catch (Throwable) {
        // Fallback to PHP session
    }
    setcookie('mamacoco_auth', $rawToken, [
        'expires' => time() + (365 * 86400),
        'path' => '/',
        'httponly' => true,
        'secure' => mc_is_https(),
        'samesite' => 'Lax',
    ]);
}

function mc_clear_persistent_login(PDO $pdo): void {
    mc_start_session();
    $rawToken = (string) ($_COOKIE['mamacoco_auth'] ?? '');
    if ($rawToken !== '') {
        try {
            $pdo->prepare('DELETE FROM user_sessions WHERE token_hash = ?')->execute([hash('sha256', $rawToken)]);
        } catch (Throwable) {
            // Ignore
        }
    }
    setcookie('mamacoco_auth', '', [
        'expires' => time() - 42000,
        'path' => '/',
        'httponly' => true,
        'secure' => mc_is_https(),
        'samesite' => 'Lax',
    ]);
    $_SESSION = [];
    if (ini_get('session.use_cookies')) {
        $params = session_get_cookie_params();
        setcookie(session_name(), '', time() - 42000, $params['path'], $params['domain'], $params['secure'], $params['httponly']);
    }
    session_destroy();
}

function mc_current_user_row(PDO $pdo): ?array {
    mc_start_session();
    if (!empty($_SESSION['user_id'])) {
        $stmt = $pdo->prepare('SELECT * FROM users WHERE id = ? LIMIT 1');
        $stmt->execute([(int) $_SESSION['user_id']]);
        $row = $stmt->fetch();
        if ($row) {
            $_SESSION['role'] = (string) $row['role'];
            return $row;
        }
    }

    $rawToken = (string) ($_COOKIE['mamacoco_auth'] ?? '');
    if ($rawToken === '') {
        return null;
    }
    try {
        $stmt = $pdo->prepare(
            'SELECT u.* FROM user_sessions s JOIN users u ON u.id = s.user_id
             WHERE s.token_hash = ? AND s.expires_at > UTC_TIMESTAMP() LIMIT 1'
        );
        $stmt->execute([hash('sha256', $rawToken)]);
        $row = $stmt->fetch();
        if ($row) {
            $_SESSION['user_id'] = (int) $row['id'];
            $_SESSION['email'] = (string) $row['email'];
            $_SESSION['role'] = (string) $row['role'];
            return $row;
        }
    } catch (Throwable) {
        return null;
    }
    return null;
}

function mc_json(array $payload, int $status = 200): never {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

/**
 * Answers the customer first, then runs slow work (WhatsApp, email) with the connection already closed.
 */
function mc_json_then(array $payload, int $status, callable $after): never {
    ignore_user_abort(true);
    set_time_limit(90);
    if (session_status() === PHP_SESSION_ACTIVE) session_write_close();
    $out = (string) json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    $finish = function_exists('litespeed_finish_request') ? 'litespeed_finish_request'
        : (function_exists('fastcgi_finish_request') ? 'fastcgi_finish_request' : null);
    if ($finish === null) {
        header('Content-Encoding: none');
        header('Connection: close');
        header('Content-Length: ' . strlen($out));
    }
    echo $out;
    if ($finish !== null) {
        $finish();
    } else {
        while (ob_get_level() > 0) ob_end_flush();
        flush();
    }
    try { $after(); } catch (Throwable $e) { error_log('Mama Coco after-response: ' . $e->getMessage()); }
    exit;
}

/** MySQL time (India) to an ISO date every browser reads the same way. */
function mc_iso(?string $t): ?string {
    return $t ? str_replace(' ', 'T', $t) . '+05:30' : null;
}

function mc_is_duplicate(Throwable $e): bool {
    return $e instanceof PDOException && (int) ($e->errorInfo[1] ?? 0) === 1062;
}

function mc_read_json(): array {
    $raw = file_get_contents('php://input');
    if ($raw === false || trim($raw) === '') {
        return [];
    }
    $data = json_decode($raw, true);
    return is_array($data) ? $data : [];
}

function mc_order_receipt_token(string $orderNumber): string {
    $secret = mc_env('RAZORPAY_KEY_SECRET')
        ?: mc_env('DB_PASS')
        ?: mc_env('WHATSAPP_VERIFY_TOKEN', 'mamacoco_receipt_secret');
    return substr(hash_hmac('sha256', 'receipt:' . $orderNumber, $secret), 0, 24);
}

function mc_require_admin(): array {
    require_once __DIR__ . '/db.php';
    $user = mc_current_user_row(mc_db());
    if (!$user || ($user['role'] ?? '') !== 'admin') {
        mc_json(['error' => 'Admin access required.'], 403);
    }
    return [
        'id' => (int) $user['id'],
        'email' => (string) ($user['email'] ?? ''),
        'role' => 'admin',
    ];
}
