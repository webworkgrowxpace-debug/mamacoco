<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/db.php';
require_once __DIR__ . '/whatsapp.php';

mc_start_session();

function normalize_phone10(string $raw): string {
    $d = preg_replace('/\D+/', '', $raw);
    if (strlen($d) === 12 && str_starts_with($d, '91')) {
        $d = substr($d, 2);
    } elseif (strlen($d) === 11 && str_starts_with($d, '0')) {
        $d = substr($d, 1);
    }
    return $d;
}

function load_user_addresses(PDO $pdo, array $row): array {
    $userId = (int) $row['id'];
    $stmt = $pdo->prepare('SELECT * FROM user_addresses WHERE user_id = ? ORDER BY is_default DESC, id DESC');
    $stmt->execute([$userId]);
    $rows = $stmt->fetchAll();

    if (count($rows) === 0 && trim((string) ($row['town'] ?? '')) !== '' && preg_match('/^[1-9]\d{5}$/', (string) ($row['pin'] ?? ''))) {
        $pdo->prepare(
            'INSERT INTO user_addresses (user_id, label, full_name, phone, address, town, state, pin, is_default)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)'
        )->execute([
            $userId,
            'Home',
            trim((string) ($row['full_name'] ?? '')) ?: 'Customer',
            (string) ($row['phone'] ?? ''),
            trim((string) ($row['address'] ?? '')) ?: (string) $row['town'],
            (string) $row['town'],
            'Kerala',
            (string) $row['pin'],
        ]);
        $stmt->execute([$userId]);
        $rows = $stmt->fetchAll();
    }

    return array_map(fn($a) => [
        'id' => (int) $a['id'],
        'label' => (string) $a['label'],
        'fullName' => (string) $a['full_name'],
        'phone' => (string) $a['phone'],
        'address' => (string) $a['address'],
        'town' => (string) $a['town'],
        'state' => (string) ($a['state'] ?: 'Kerala'),
        'pin' => (string) $a['pin'],
        'isDefault' => (bool) $a['is_default'],
    ], $rows);
}

function sync_default_address_to_user(PDO $pdo, int $userId): void {
    $stmt = $pdo->prepare('SELECT * FROM user_addresses WHERE user_id = ? ORDER BY is_default DESC, id DESC LIMIT 1');
    $stmt->execute([$userId]);
    $def = $stmt->fetch();
    if ($def) {
        if ((int) $def['is_default'] !== 1) {
            $pdo->prepare('UPDATE user_addresses SET is_default = 1 WHERE id = ?')->execute([(int) $def['id']]);
        }
        $pdo->prepare('UPDATE users SET full_name = ?, phone = ?, address = ?, town = ?, pin = ? WHERE id = ?')
            ->execute([$def['full_name'], $def['phone'], $def['address'], $def['town'], $def['pin'], $userId]);
    }
}

function public_user(PDO $pdo, array $row): array {
    $email = (string) $row['email'];
    $displayEmail = str_ends_with($email, '@phone.mamacoco.in') ? '' : $email;
    return [
        'id' => (int) $row['id'],
        'email' => $displayEmail,
        'role' => (string) $row['role'],
        'fullName' => (string) $row['full_name'],
        'phone' => (string) $row['phone'],
        'address' => (string) ($row['address'] ?? ''),
        'town' => (string) $row['town'],
        'pin' => (string) $row['pin'],
        'addresses' => load_user_addresses($pdo, $row),
    ];
}

const MC_MAX_LOGIN_FAILS = 8;

/** Slows password guessing: 8 wrong tries per email and connection, then a 15 minute wait. */
function login_attempt_key(string $email): string {
    return hash('sha256', $email . '|' . ($_SERVER['REMOTE_ADDR'] ?? ''));
}

function login_blocked(PDO $pdo, string $key): bool {
    $stmt = $pdo->prepare('SELECT COUNT(*) FROM login_attempts WHERE attempt_key = ? AND created_at > (NOW() - INTERVAL 15 MINUTE)');
    $stmt->execute([$key]);
    return (int) $stmt->fetchColumn() >= MC_MAX_LOGIN_FAILS;
}

const MC_OTP_GAP = 60;          // seconds between two OTPs to one number
const MC_OTP_PER_HOUR = 3;      // per number
const MC_OTP_PER_DAY = 6;       // per number
const MC_OTP_PER_HOUR_IP = 20;  // per connection; mobile networks share one between many people

/**
 * Counts this OTP request, or answers with the wait. Counted before sending and under a lock,
 * so many requests sent together cannot slip past. Returns the rows to remove if sending fails.
 */
function otp_reserve(PDO $pdo, string $phone): array {
    $keys = [hash('sha256', 'otp-phone|' . $phone), hash('sha256', 'otp-ip|' . ($_SERVER['REMOTE_ADDR'] ?? ''))];
    if ((int) $pdo->query("SELECT GET_LOCK('mamacoco_otp', 10)")->fetchColumn() !== 1) mc_json(['error' => 'Please try again in a moment.'], 503);

    $stmt = $pdo->prepare(
        'SELECT COUNT(*) AS day_count, COALESCE(SUM(created_at > NOW() - INTERVAL 1 HOUR), 0) AS hour_count,
                TIMESTAMPDIFF(SECOND, MAX(created_at), NOW()) AS elapsed
         FROM login_attempts WHERE attempt_key = ? AND created_at > NOW() - INTERVAL 1 DAY'
    );
    [$mine, $theirs] = array_map(function ($key) use ($stmt) { $stmt->execute([$key]); return $stmt->fetch(); }, $keys);

    $refusal = null;
    $wait = $mine['elapsed'] === null ? 0 : MC_OTP_GAP - (int) $mine['elapsed'];
    if ($wait > 0) $refusal = ['error' => "Please wait {$wait}s before requesting another OTP.", 'retryAfter' => $wait];
    elseif ((int) $mine['day_count'] >= MC_OTP_PER_DAY) $refusal = ['error' => 'OTP limit for today reached for this number. Please try again tomorrow or sign in with email.'];
    elseif ((int) $mine['hour_count'] >= MC_OTP_PER_HOUR || (int) $theirs['hour_count'] >= MC_OTP_PER_HOUR_IP) $refusal = ['error' => 'Too many OTP requests. Please try again in an hour or sign in with email.'];

    $ids = [];
    if (!$refusal) {
        $pdo->exec('DELETE FROM login_attempts WHERE created_at < (NOW() - INTERVAL 1 DAY)');
        $ins = $pdo->prepare('INSERT INTO login_attempts (attempt_key) VALUES (?)');
        foreach ($keys as $key) { $ins->execute([$key]); $ids[] = (int) $pdo->lastInsertId(); }
    }
    $pdo->query("SELECT RELEASE_LOCK('mamacoco_otp')")->fetchColumn();
    if ($refusal) mc_json($refusal, 429);
    return $ids;
}

/**
 * The account for a number just proven by OTP. A number someone merely typed into a profile never matches,
 * so nobody can plant their account on another person's number.
 */
function user_for_verified_phone(PDO $pdo, string $phone, string $fullName): array {
    $get = $pdo->prepare('SELECT * FROM users WHERE verified_phone = ? LIMIT 1');
    $get->execute([$phone]);
    if ($row = $get->fetch()) return $row;

    $placeholder = "wa_{$phone}@phone.mamacoco.in";
    $randomHash = password_hash(bin2hex(random_bytes(24)), PASSWORD_DEFAULT);
    $old = $pdo->prepare("SELECT * FROM users WHERE email = ? OR (role = 'admin' AND RIGHT(phone, 10) = ?) ORDER BY role = 'admin' DESC LIMIT 1");
    $old->execute([$placeholder, $phone]);
    if ($row = $old->fetch()) {
        $pdo->prepare('UPDATE users SET verified_phone = ? WHERE id = ?')->execute([$phone, (int) $row['id']]);
        if ($row['role'] !== 'admin') {
            // Made at checkout by someone who had not proven the number: shut out whoever set its password.
            $pdo->prepare('UPDATE users SET password_hash = ? WHERE id = ?')->execute([$randomHash, (int) $row['id']]);
            $pdo->prepare('DELETE FROM user_sessions WHERE user_id = ?')->execute([(int) $row['id']]);
        }
    } else {
        $name = mb_strlen($fullName) >= 2 ? mb_substr($fullName, 0, 120) : ('Mama Coco Customer ' . substr($phone, -4));
        try {
            $pdo->prepare('INSERT INTO users (email, password_hash, role, full_name, phone, verified_phone, address, town, pin) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
                ->execute([$placeholder, $randomHash, 'customer', $name, $phone, $phone, '', '', '']);
        } catch (PDOException $e) {
            if (!mc_is_duplicate($e)) throw $e; // the same sign-in arrived twice
        }
    }
    $get->execute([$phone]);
    return $get->fetch();
}

try {
    $pdo = mc_db();
    $method = $_SERVER['REQUEST_METHOD'];

    if ($method === 'GET') {
        $row = mc_current_user_row($pdo);
        mc_json(['user' => $row ? public_user($pdo, $row) : null]);
    }

    if ($method !== 'POST') {
        mc_json(['error' => 'Method not allowed'], 405);
    }

    $body = mc_read_json();
    $action = (string) ($body['action'] ?? '');

    if ($action === 'logout') {
        mc_clear_persistent_login($pdo);
        mc_json(['ok' => true, 'user' => null]);
    }

    if ($action === 'signup') {
        $email = strtolower(trim((string) ($body['email'] ?? '')));
        $password = (string) ($body['password'] ?? '');
        $fullName = trim((string) ($body['fullName'] ?? ''));
        $phone = trim((string) ($body['phone'] ?? ''));
        $town = trim((string) ($body['town'] ?? ''));
        $pin = trim((string) ($body['pin'] ?? ''));
        $address = trim((string) ($body['address'] ?? ''));

        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) mc_json(['error' => 'Please enter a valid email address.'], 400);
        if (strlen($password) < 6) mc_json(['error' => 'Password must be at least 6 characters.'], 400);
        if (strlen($fullName) < 2) mc_json(['error' => 'Please enter your name.'], 400);
        if ($pin !== '' && !preg_match('/^[1-9]\d{5}$/', $pin)) mc_json(['error' => 'PIN code must be 6 digits.'], 400);

        $exists = $pdo->prepare('SELECT id FROM users WHERE email = ?');
        $exists->execute([$email]);
        if ($exists->fetch()) mc_json(['error' => 'An account with this email already exists.'], 409);

        $adminEmail = strtolower(trim(mc_env('ADMIN_EMAIL', '')));
        $role = ($adminEmail !== '' && $email === $adminEmail) ? 'admin' : 'customer';
        if ($role === 'admin') {
            $adminPassword = trim(mc_env('ADMIN_PASSWORD'));
            if ($adminPassword === '' || !hash_equals($adminPassword, $password)) {
                mc_json(['error' => 'This email is reserved. Create it with the ADMIN_PASSWORD set on the server.'], 403);
            }
        }
        foreach ([$email => 190, $fullName => 120, $phone => 30, $town => 120, $address => 500] as $value => $max) {
            if (mb_strlen((string) $value) > $max) mc_json(['error' => 'One of these details is too long. Please shorten it.'], 400);
        }

        $hash = password_hash($password, PASSWORD_DEFAULT);
        try {
            $pdo->prepare('INSERT INTO users (email, password_hash, role, full_name, phone, address, town, pin) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
                ->execute([$email, $hash, $role, $fullName, $phone, $address, $town, $pin]);
        } catch (PDOException $e) {
            if (mc_is_duplicate($e)) mc_json(['error' => 'An account with this email already exists.'], 409);
            throw $e;
        }
        $id = (int) $pdo->lastInsertId();
        $row = $pdo->query("SELECT * FROM users WHERE id = {$id}")->fetch();
        mc_issue_persistent_login($pdo, $row);
        mc_json(['user' => public_user($pdo, $row)], 201);
    }

    if ($action === 'login') {
        $email = strtolower(trim((string) ($body['email'] ?? '')));
        $password = (string) ($body['password'] ?? '');
        $key = login_attempt_key($email);
        if (login_blocked($pdo, $key)) mc_json(['error' => 'Too many wrong tries. Please wait 15 minutes and try again.'], 429);
        $stmt = $pdo->prepare('SELECT * FROM users WHERE email = ?');
        $stmt->execute([$email]);
        $row = $stmt->fetch();
        if (!$row || !password_verify($password, (string) $row['password_hash'])) {
            $pdo->prepare('INSERT INTO login_attempts (attempt_key) VALUES (?)')->execute([$key]);
            mc_json(['error' => 'Incorrect email or password.'], 401);
        }
        $pdo->prepare('DELETE FROM login_attempts WHERE attempt_key = ? OR created_at < (NOW() - INTERVAL 1 DAY)')->execute([$key]);
        mc_issue_persistent_login($pdo, $row);
        mc_json(['user' => public_user($pdo, $row)]);
    }

    if ($action === 'send-whatsapp-otp') {
        $phone = normalize_phone10((string) ($body['phone'] ?? ''));
        if (!preg_match('/^[6-9]\d{9}$/', $phone)) {
            mc_json(['error' => 'Please enter a valid 10-digit WhatsApp mobile number.'], 400);
        }
        $pdo->exec('DELETE FROM whatsapp_otps WHERE created_at < (NOW() - INTERVAL 1 DAY)');
        $reserved = otp_reserve($pdo, $phone);

        $otp = str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);
        $otpHash = password_hash($otp, PASSWORD_DEFAULT);

        $waRes = whatsapp_send_login_otp($phone, $otp);
        if (empty($waRes['ok'])) {
            $pdo->prepare('DELETE FROM login_attempts WHERE id IN (?, ?)')->execute($reserved);
            if (empty($waRes['unconfigured'])) error_log('Mama Coco OTP: ' . ($waRes['error'] ?? 'send failed'));
            $status = !empty($waRes['unconfigured']) ? 503 : 502;
            $msg = !empty($waRes['unconfigured'])
                ? 'WhatsApp OTP is not configured yet. Please sign in with Email & Password.'
                : (!empty($waRes['limitReached'])
                    ? 'WhatsApp OTP is not available right now. Please sign in with email.'
                    : 'Could not send the OTP on WhatsApp right now. Please try again or sign in with email.');
            mc_json(['error' => $msg, 'unconfigured' => !empty($waRes['unconfigured'])], $status);
        }

        $pdo->prepare('INSERT INTO whatsapp_otps (phone, otp_hash, attempts, expires_at) VALUES (?, ?, 0, DATE_ADD(NOW(), INTERVAL 5 MINUTE))')
            ->execute([$phone, $otpHash]);

        $userCheck = $pdo->prepare('SELECT id FROM users WHERE verified_phone = ? LIMIT 1');
        $userCheck->execute([$phone]);
        mc_json([
            'ok' => true,
            'phone' => $phone,
            'isExistingUser' => (bool) $userCheck->fetch(),
            'cooldownSeconds' => MC_OTP_GAP,
            'expiresInSeconds' => 300,
        ]);
    }

    if ($action === 'verify-whatsapp-otp') {
        $phone = normalize_phone10((string) ($body['phone'] ?? ''));
        $otp = preg_replace('/\D+/', '', (string) ($body['otp'] ?? ''));
        $fullName = trim((string) ($body['fullName'] ?? ''));
        if (!preg_match('/^[6-9]\d{9}$/', $phone) || strlen($otp) !== 6) {
            mc_json(['error' => 'Enter a valid 10-digit mobile number and 6-digit OTP.'], 400);
        }
        $stmt = $pdo->prepare('SELECT * FROM whatsapp_otps WHERE phone = ? AND expires_at > NOW() ORDER BY id DESC LIMIT 1');
        $stmt->execute([$phone]);
        $record = $stmt->fetch();
        if (!$record) mc_json(['error' => 'OTP expired or not found. Please request a new OTP.'], 400);
        // Count the try before checking it, so guesses sent together still stop at 5.
        $try = $pdo->prepare('UPDATE whatsapp_otps SET attempts = attempts + 1 WHERE id = ? AND attempts < 5');
        $try->execute([(int) $record['id']]);
        if ($try->rowCount() !== 1) mc_json(['error' => 'Too many incorrect attempts. Please request a new OTP.'], 429);
        if (!password_verify($otp, (string) $record['otp_hash'])) mc_json(['error' => 'Incorrect OTP. Please check WhatsApp and try again.'], 401);
        $pdo->prepare('DELETE FROM whatsapp_otps WHERE phone = ?')->execute([$phone]);

        $userRow = user_for_verified_phone($pdo, $phone, $fullName);
        if ($fullName !== '' && strlen($fullName) >= 2 && (trim((string) $userRow['full_name']) === '' || str_starts_with((string) $userRow['full_name'], 'Mama Coco Customer '))) {
            $pdo->prepare('UPDATE users SET full_name = ? WHERE id = ?')->execute([$fullName, (int) $userRow['id']]);
            $userRow['full_name'] = $fullName;
        }
        mc_issue_persistent_login($pdo, $userRow);
        mc_json(['user' => public_user($pdo, $userRow)]);
    }

    if ($action === 'save-address') {
        $me = mc_current_user_row($pdo);
        if (!$me) mc_json(['error' => 'Please sign in first.'], 401);
        $userId = (int) $me['id'];
        $addrId = !empty($body['id']) ? (int) $body['id'] : null;
        $label = trim((string) ($body['label'] ?? 'Home')) ?: 'Home';
        $fullName = trim((string) ($body['fullName'] ?? ''));
        $phone = normalize_phone10((string) ($body['phone'] ?? ''));
        $address = trim((string) ($body['address'] ?? ''));
        $town = trim((string) ($body['town'] ?? ''));
        $state = trim((string) ($body['state'] ?? '')) ?: 'Kerala';
        $pin = trim((string) ($body['pin'] ?? ''));
        $isDefault = !empty($body['isDefault']);

        if (strlen($fullName) < 2) mc_json(['error' => 'Enter recipient full name.'], 400);
        if (!preg_match('/^[6-9]\d{9}$/', $phone)) mc_json(['error' => 'Enter a valid 10-digit mobile number.'], 400);
        if (strlen($address) < 5) mc_json(['error' => 'Enter house / street address.'], 400);
        if (mb_strlen($fullName) > 120 || mb_strlen($address) > 500 || mb_strlen($town) > 120 || mb_strlen($state) > 80 || mb_strlen($label) > 40) mc_json(['error' => 'One of these details is too long. Please shorten it.'], 400);
        if (strlen($town) < 2) mc_json(['error' => 'Enter town or city.'], 400);
        if (!preg_match('/^[1-9]\d{5}$/', $pin)) mc_json(['error' => 'Enter a valid 6-digit PIN code.'], 400);

        $cntStmt = $pdo->prepare('SELECT COUNT(*) FROM user_addresses WHERE user_id = ?');
        $cntStmt->execute([$userId]);
        if ((int) $cntStmt->fetchColumn() === 0) $isDefault = true;
        if ($isDefault) $pdo->prepare('UPDATE user_addresses SET is_default = 0 WHERE user_id = ?')->execute([$userId]);

        if ($addrId) {
            $pdo->prepare(
                'UPDATE user_addresses SET label=?, full_name=?, phone=?, address=?, town=?, state=?, pin=?, is_default=IF(?=1,1,is_default) WHERE id=? AND user_id=?'
            )->execute([$label, $fullName, $phone, $address, $town, $state, $pin, $isDefault ? 1 : 0, $addrId, $userId]);
        } else {
            $pdo->prepare(
                'INSERT INTO user_addresses (user_id, label, full_name, phone, address, town, state, pin, is_default) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
            )->execute([$userId, $label, $fullName, $phone, $address, $town, $state, $pin, $isDefault ? 1 : 0]);
        }
        sync_default_address_to_user($pdo, $userId);
        $uStmt = $pdo->prepare('SELECT * FROM users WHERE id = ?');
        $uStmt->execute([$userId]);
        mc_json(['user' => public_user($pdo, $uStmt->fetch())]);
    }

    if ($action === 'delete-address') {
        $me = mc_current_user_row($pdo);
        if (!$me) mc_json(['error' => 'Please sign in first.'], 401);
        $userId = (int) $me['id'];
        $pdo->prepare('DELETE FROM user_addresses WHERE id = ? AND user_id = ?')->execute([(int) ($body['id'] ?? 0), $userId]);
        sync_default_address_to_user($pdo, $userId);
        $uStmt = $pdo->prepare('SELECT * FROM users WHERE id = ?');
        $uStmt->execute([$userId]);
        mc_json(['user' => public_user($pdo, $uStmt->fetch())]);
    }

    if ($action === 'set-default-address') {
        $me = mc_current_user_row($pdo);
        if (!$me) mc_json(['error' => 'Please sign in first.'], 401);
        $userId = (int) $me['id'];
        $addrId = (int) ($body['id'] ?? 0);
        $pdo->prepare('UPDATE user_addresses SET is_default = 0 WHERE user_id = ?')->execute([$userId]);
        $pdo->prepare('UPDATE user_addresses SET is_default = 1 WHERE id = ? AND user_id = ?')->execute([$addrId, $userId]);
        sync_default_address_to_user($pdo, $userId);
        $uStmt = $pdo->prepare('SELECT * FROM users WHERE id = ?');
        $uStmt->execute([$userId]);
        mc_json(['user' => public_user($pdo, $uStmt->fetch())]);
    }

    mc_json(['error' => 'Unknown action.'], 400);
} catch (Throwable $e) {
    error_log('Mama Coco auth: ' . $e->getMessage());
    mc_json(['error' => 'Something went wrong. Please try again.'], 500);
}
