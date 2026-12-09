<?php
declare(strict_types=1);

ini_set('display_errors', '0');
ini_set('display_startup_errors', '0');
ini_set('log_errors', '1');

const DATA_KEYS = ['kosku-properties', 'kosku-favorites', 'kosku-reviews', 'kosku-chats'];
const SUPPORT_DATA_KEY = 'kosku-support';
const PROFILE_DATA_KEY = 'kosku-profile';

final class ApiError extends RuntimeException
{
    public int $status;

    public function __construct(int $status, string $message)
    {
        parent::__construct($message);
        $this->status = $status;
    }
}

function respond(int $status, array $payload): never
{
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function database(): PDO
{
    static $connection;
    if ($connection instanceof PDO) {
        return $connection;
    }

    $config = require __DIR__ . '/config.php';
    $dsn = sprintf(
        'mysql:host=%s;port=%s;dbname=%s;charset=utf8mb4',
        $config['host'],
        $config['port'],
        $config['database']
    );
    $connection = new PDO($dsn, $config['username'], $config['password'], [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);
    return $connection;
}

function is_https_request(): bool
{
    if (!empty($_SERVER['HTTPS']) && strtolower((string)$_SERVER['HTTPS']) !== 'off') {
        return true;
    }
    if (strtolower((string)($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')) === 'https') {
        return true;
    }
    return (string)($_SERVER['SERVER_PORT'] ?? '') === '443';
}

function request_data(): array
{
    $contentLength = (int)($_SERVER['CONTENT_LENGTH'] ?? $_SERVER['HTTP_CONTENT_LENGTH'] ?? 0);
    if ($contentLength > 10_000_000) {
        throw new ApiError(413, 'Ukuran permintaan tidak valid atau terlalu besar.');
    }
    $contentType = (string)($_SERVER['CONTENT_TYPE'] ?? $_SERVER['HTTP_CONTENT_TYPE'] ?? '');
    if (stripos($contentType, 'application/json') !== 0) {
        throw new ApiError(415, 'Gunakan format JSON.');
    }

    $rawInput = (string)file_get_contents('php://input');
    $rawLength = strlen($rawInput);
    if ($rawLength <= 0 || $rawLength > 10_000_000) {
        throw new ApiError(413, 'Ukuran permintaan tidak valid atau terlalu besar.');
    }

    $decoded = json_decode($rawInput, true);
    if (!is_array($decoded)) {
        throw new ApiError(400, 'Format JSON tidak valid.');
    }
    return $decoded;
}

function client_id(?array $payload = null): string
{
    $id = $payload['clientId'] ?? $_SERVER['HTTP_X_KOSKU_CLIENT'] ?? '';
    if (!is_string($id) || !preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i', $id)) {
        throw new ApiError(400, 'Identitas browser tidak valid. Muat ulang halaman.');
    }
    return strtolower($id);
}

function current_user(?PDO $pdo = null): ?array
{
    $userId = $_SESSION['user_id'] ?? null;
    if (!is_int($userId) && !ctype_digit((string)$userId)) {
        if (isset($_SESSION['user_id'])) {
            destroy_session();
        }
        return null;
    }

    $statement = ($pdo ?? database())->prepare(
        'SELECT id, name, email, role, password_hash, blocked_at AS blockedAt, created_at AS createdAt
         FROM users WHERE id = ?'
    );
    $statement->execute([(int)$userId]);
    $user = $statement->fetch();
    $sessionFingerprint = $_SESSION['auth_password_fingerprint'] ?? null;
    if (!$user || !empty($user['blockedAt']) || !is_string($sessionFingerprint) ||
        !hash_equals(hash('sha256', (string)$user['password_hash']), $sessionFingerprint)) {
        destroy_session();
        return null;
    }

    unset($user['password_hash']);
    return $user;
}

function owner_key(PDO $pdo, string $key): string
{
    if ($key === 'kosku-properties' || $key === 'kosku-reviews') {
        return 'shared';
    }

    $user = current_user($pdo);
    return $user ? 'user:' . $user['id'] : 'client:' . client_id();
}

function migrate_client_data(PDO $pdo, string $clientId, int $userId): void
{
    $statement = $pdo->prepare(
        'INSERT IGNORE INTO app_data (owner_key, data_key, value_json)
         SELECT ?, data_key, value_json FROM app_data
         WHERE owner_key = ? AND data_key IN (?, ?)'
    );
    $statement->execute([
        'user:' . $userId,
        'client:' . $clientId,
        'kosku-favorites',
        'kosku-chats',
    ]);
}

function new_session(int $userId, string $passwordHash): void
{
    session_regenerate_id(true);
    $_SESSION = [
        'user_id' => $userId,
        'auth_password_fingerprint' => hash('sha256', $passwordHash),
    ];
}

function destroy_session(): void
{
    $_SESSION = [];
    if (session_status() !== PHP_SESSION_ACTIVE) {
        return;
    }

    if (ini_get('session.use_cookies')) {
        $cookie = session_get_cookie_params();
        setcookie(session_name(), '', [
            'expires' => time() - 42000,
            'path' => $cookie['path'],
            'domain' => $cookie['domain'],
            'secure' => $cookie['secure'],
            'httponly' => $cookie['httponly'],
            'samesite' => 'Lax',
        ]);
    }
    session_destroy();
}

function public_user(array $user): array
{
    $profile = read_user_profile(database(), (int)$user['id']);
    return [
        'id' => (int)$user['id'],
        'name' => $user['name'],
        'email' => $user['email'],
        'role' => $user['role'],
        'createdAt' => $user['createdAt'],
        'avatar' => $profile['avatar'] ?? null,
        'phone' => $profile['phone'] ?? '',
    ];
}

function read_user_profile(PDO $pdo, int $userId): array
{
    $statement = $pdo->prepare(
        'SELECT value_json FROM app_data WHERE owner_key = ? AND data_key = ?'
    );
    $statement->execute(['user:' . $userId, PROFILE_DATA_KEY]);
    $profile = json_decode((string)($statement->fetchColumn() ?: ''), true);
    return is_array($profile) ? $profile : [];
}

function client_ip(): string
{
    $ip = $_SERVER['REMOTE_ADDR'] ?? '0.0.0.0';
    return is_string($ip) ? substr($ip, 0, 45) : '0.0.0.0';
}

function check_auth_attempts(PDO $pdo, string $email): void
{
    $statement = $pdo->prepare(
        'SELECT COUNT(*) FROM auth_attempts
         WHERE ip_address = ? AND email = ? AND attempted_at >= DATE_SUB(NOW(), INTERVAL 15 MINUTE)'
    );
    $statement->execute([client_ip(), strtolower(trim($email))]);
    if ((int)$statement->fetchColumn() >= 5) {
        throw new ApiError(429, 'Terlalu banyak percobaan masuk. Coba lagi setelah 15 menit.');
    }
}

function record_auth_attempt(PDO $pdo, string $email): void
{
    $statement = $pdo->prepare(
        'INSERT INTO auth_attempts (ip_address, email) VALUES (?, ?)'
    );
    $statement->execute([client_ip(), strtolower(trim($email))]);
    if (random_int(1, 20) === 1) {
        $pdo->exec('DELETE FROM auth_attempts WHERE attempted_at < DATE_SUB(NOW(), INTERVAL 1 DAY)');
    }
}

function require_admin(PDO $pdo): array
{
    $user = current_user($pdo);
    if (!$user || $user['role'] !== 'admin') {
        throw new ApiError(403, 'Akses dashboard admin ditolak.');
    }
    return $user;
}

function verify_admin_csrf(array $payload): void
{
    $submittedToken = $payload['csrfToken'] ?? $_SERVER['HTTP_X_KOSKU_CSRF'] ?? '';
    $sessionToken = $_SESSION['admin_csrf_token'] ?? '';
    if (!is_string($submittedToken) || !is_string($sessionToken) ||
        $sessionToken === '' || !hash_equals($sessionToken, $submittedToken)) {
        throw new ApiError(403, 'Sesi keamanan tidak valid. Muat ulang dashboard.');
    }
}

function read_shared_data(PDO $pdo, string $key, bool $forUpdate = false): array
{
    $sql = 'SELECT value_json FROM app_data WHERE owner_key = ? AND data_key = ?';
    if ($forUpdate) {
        $sql .= ' FOR UPDATE';
    }
    $statement = $pdo->prepare($sql);
    $statement->execute(['shared', $key]);
    $row = $statement->fetch();
    if (!$row) {
        return [];
    }
    $data = json_decode($row['value_json'], true);
    if (!is_array($data)) {
        throw new RuntimeException('Invalid shared data stored for ' . $key);
    }
    return $data;
}

function validate_property_coordinates($latitude, $longitude): array
{
    if (!is_numeric($latitude) || !is_numeric($longitude)) {
        throw new ApiError(400, 'Koordinat lokasi tidak valid.');
    }

    $latitude = (float)$latitude;
    $longitude = (float)$longitude;
    if (!is_finite($latitude) || !is_finite($longitude) ||
        $latitude < -90 || $latitude > 90 || $longitude < -180 || $longitude > 180) {
        throw new ApiError(400, 'Koordinat harus berada dalam rentang lintang dan bujur.');
    }

    return ['latitude' => $latitude, 'longitude' => $longitude];
}

function save_owner_properties(PDO $pdo, array $payload): void
{
    $account = current_user($pdo);
    if (!$account || $account['role'] !== 'pemilik') {
        throw new ApiError(403, 'Masuk dengan akun pemilik kos untuk mengirim listing.');
    }

    $properties = $payload['properties'] ?? null;
    if (!is_array($properties) || count($properties) > 500) {
        throw new ApiError(400, 'Daftar listing tidak valid.');
    }

    $pdo->beginTransaction();
    try {
        $existing = read_shared_data($pdo, 'kosku-properties', true);
        $knownIds = [];
        foreach ($existing as $property) {
            if (is_array($property) && isset($property['id'])) {
                $knownIds[(string)$property['id']] = true;
            }
        }

        foreach ($properties as $property) {
            if (!is_array($property)) {
                throw new ApiError(400, 'Data listing tidak valid.');
            }
            $id = $property['id'] ?? null;
            if (!is_string($id) || !preg_match('/^custom-[a-zA-Z0-9-]{1,70}$/', $id)) {
                throw new ApiError(400, 'ID listing tidak valid.');
            }
            if (isset($knownIds[$id])) {
                continue;
            }

            $name = trim((string)($property['name'] ?? ''));
            $location = trim((string)($property['location'] ?? ''));
            $price = filter_var($property['price'] ?? null, FILTER_VALIDATE_INT);
            $type = $property['type'] ?? '';
            $contact = trim((string)($property['contact'] ?? ''));
            if (mb_strlen($name) < 2 || mb_strlen($name) > 60 ||
                mb_strlen($location) < 2 || mb_strlen($location) > 60 ||
                $price === false || $price < 1 || $price > 1_000_000_000 ||
                !in_array($type, ['Putra', 'Putri', 'Campur'], true) ||
                !preg_match('/^[+\d\s()-]{8,20}$/', $contact)) {
                throw new ApiError(400, 'Periksa nama, lokasi, harga, tipe, dan kontak listing.');
            }
            $coordinates = validate_property_coordinates(
                $property['latitude'] ?? null,
                $property['longitude'] ?? null
            );
            $availability = $property['availability'] ?? 'available';
            if (!in_array($availability, ['available', 'unavailable'], true)) {
                throw new ApiError(400, 'Status ketersediaan kamar tidak valid.');
            }
            $amenities = $property['amenities'] ?? [];
            if (!is_array($amenities) || count($amenities) > 20) {
                throw new ApiError(400, 'Daftar fasilitas tidak valid.');
            }
            $amenities = array_values(array_filter(array_map(
                static fn($item): string => is_string($item) ? trim($item) : '',
                $amenities
            ), static fn(string $item): bool => $item !== '' && mb_strlen($item) <= 60));
            $description = trim((string)($property['description'] ?? ''));
            if (mb_strlen($description) > 300) {
                throw new ApiError(400, 'Deskripsi listing maksimal 300 karakter.');
            }
            $image = (string)($property['image'] ?? '');
            if ($image !== '' && (!str_starts_with($image, 'data:image/') || strlen($image) > 3_000_000)) {
                $image = 'https://images.unsplash.com/photo-1616486338812-3dadae4b4ace?auto=format&fit=crop&w=900&q=85';
            }

            $existing[] = [
                'id' => $id,
                'ownerId' => (int)$account['id'],
                'name' => $name,
                'location' => $location,
                'address' => $location,
                'latitude' => $coordinates['latitude'],
                'longitude' => $coordinates['longitude'],
                'price' => $price,
                'type' => $type,
                'availability' => $availability,
                'amenities' => $amenities,
                'contact' => $contact,
                'description' => $description,
                'image' => $image ?: 'https://images.unsplash.com/photo-1616486338812-3dadae4b4ace?auto=format&fit=crop&w=900&q=85',
                'status' => 'pending',
                'submittedAt' => gmdate('c'),
            ];
            $knownIds[$id] = true;
        }

        save_shared_data($pdo, 'kosku-properties', $existing);
        $pdo->commit();
    } catch (Throwable $error) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $error;
    }

    respond(200, ['submitted' => true, 'status' => 'pending']);
}

function save_shared_data(PDO $pdo, string $key, array $data): void
{
    $json = json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($json === false) {
        throw new RuntimeException('Could not encode shared data for ' . $key);
    }
    $statement = $pdo->prepare(
        'INSERT INTO app_data (owner_key, data_key, value_json)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE value_json = VALUES(value_json), updated_at = CURRENT_TIMESTAMP'
    );
    $statement->execute(['shared', $key, $json]);
}

function validate_support_ticket_id($value): string
{
    if (!is_string($value) || !preg_match('/^[a-f0-9]{32}$/', $value)) {
        throw new ApiError(400, 'Percakapan bantuan tidak valid.');
    }
    return $value;
}

function read_support_ticket(PDO $pdo, string $ticketId, bool $forUpdate = false): array
{
    $sql = 'SELECT value_json FROM app_data WHERE owner_key = ? AND data_key = ?';
    if ($forUpdate) {
        $sql .= ' FOR UPDATE';
    }
    $statement = $pdo->prepare($sql);
    $statement->execute(['support:' . $ticketId, SUPPORT_DATA_KEY]);
    $row = $statement->fetch();
    $ticket = $row ? json_decode($row['value_json'], true) : null;
    if (!is_array($ticket) || !is_array($ticket['messages'] ?? null)) {
        throw new ApiError(404, 'Percakapan bantuan tidak ditemukan.');
    }
    return $ticket;
}

function save_support_ticket(PDO $pdo, string $ticketId, array $ticket): void
{
    $encoded = json_encode($ticket, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($encoded === false || strlen($encoded) > 500_000) {
        throw new ApiError(413, 'Percakapan bantuan terlalu besar.');
    }
    save_app_data($pdo, 'support:' . $ticketId, SUPPORT_DATA_KEY, $ticket);
}

function support_reset_available(array $ticket): bool
{
    return isset($ticket['resetCodeHash'], $ticket['resetExpiresAt']) &&
        is_string($ticket['resetCodeHash']) &&
        is_string($ticket['resetExpiresAt']) &&
        strtotime($ticket['resetExpiresAt']) > time();
}

function support_messages_without_reset_codes(array $messages): array
{
    return array_values(array_filter($messages, static function ($message): bool {
        return !is_array($message) ||
            !is_string($message['text'] ?? null) ||
            !str_starts_with($message['text'], 'Admin memberikan kode reset sekali pakai: ');
    }));
}

function support_ticket_list(PDO $pdo): array
{
    $statement = $pdo->prepare(
        'SELECT owner_key, value_json FROM app_data
         WHERE owner_key LIKE ? AND data_key = ?
         ORDER BY updated_at DESC LIMIT 200'
    );
    $statement->execute(['support:%', SUPPORT_DATA_KEY]);
    $tickets = [];
    while ($row = $statement->fetch()) {
        $ticketId = substr((string)$row['owner_key'], strlen('support:'));
        $ticket = json_decode($row['value_json'], true);
        if (!preg_match('/^[a-f0-9]{32}$/', $ticketId) ||
            !is_array($ticket) || !is_array($ticket['messages'] ?? null)) {
            continue;
        }
        $tickets[] = [
            'ticketId' => $ticketId,
            'email' => (string)($ticket['email'] ?? ''),
            'createdAt' => (string)($ticket['createdAt'] ?? ''),
            'messages' => $ticket['messages'],
            'resetAvailable' => support_reset_available($ticket),
        ];
    }
    return $tickets;
}

function admin_dashboard(PDO $pdo): void
{
    $account = require_admin($pdo);
    if (!isset($_SESSION['admin_csrf_token'])) {
        $_SESSION['admin_csrf_token'] = bin2hex(random_bytes(32));
    }
    $users = $pdo->query(
        'SELECT id, name, email, role, blocked_at AS blockedAt, created_at AS createdAt FROM users ORDER BY created_at DESC, id DESC LIMIT 200'
    )->fetchAll();
    $properties = read_shared_data($pdo, 'kosku-properties', true);
    foreach ($properties as &$property) {
        if (is_array($property) && !isset($property['status'])) {
            $property['status'] = 'approved';
        }
    }
    unset($property);
    $reviews = read_shared_data($pdo, 'kosku-reviews', true);
    $reviewRows = [];
    foreach ($reviews as $index => $review) {
        if (!is_array($review)) {
            continue;
        }
        $reviewJson = json_encode($review, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $reviewRows[] = [
            'id' => $review['reviewId'] ?? hash('sha256', $index . ':' . $reviewJson),
            ...$review,
        ];
    }
    usort($reviewRows, static fn(array $left, array $right): int =>
        strcmp((string)($right['createdAt'] ?? ''), (string)($left['createdAt'] ?? ''))
    );
    $propertyStatuses = array_count_values(array_map(
        static fn($property): string => is_array($property) ? (string)($property['status'] ?? 'approved') : '',
        $properties
    ));
    $ticketCountStatement = $pdo->prepare(
        'SELECT COUNT(*) FROM app_data WHERE owner_key LIKE ? AND data_key = ?'
    );
    $ticketCountStatement->execute(['support:%', SUPPORT_DATA_KEY]);
    $stats = [
        'users' => (int)$pdo->query('SELECT COUNT(*) FROM users')->fetchColumn(),
        'seekers' => (int)$pdo->query("SELECT COUNT(*) FROM users WHERE role = 'pencari'")->fetchColumn(),
        'owners' => (int)$pdo->query("SELECT COUNT(*) FROM users WHERE role = 'pemilik'")->fetchColumn(),
        'properties' => count($properties),
        'pendingProperties' => (int)($propertyStatuses['pending'] ?? 0),
        'approvedProperties' => (int)($propertyStatuses['approved'] ?? 0),
        'rejectedProperties' => (int)($propertyStatuses['rejected'] ?? 0),
        'reviews' => count($reviews),
        'supportTickets' => (int)$ticketCountStatement->fetchColumn(),
    ];
    respond(200, [
        'account' => public_user($account),
        'csrfToken' => $_SESSION['admin_csrf_token'],
        'stats' => $stats,
        'users' => $users,
        'properties' => array_values(array_reverse($properties)),
        'reviews' => array_slice($reviewRows, 0, 200),
        'supportTickets' => support_ticket_list($pdo),
    ]);
}

function create_support_ticket(PDO $pdo, array $payload): void
{
    $email = strtolower(trim((string)($payload['email'] ?? '')));
    $message = $payload['message'] ?? null;
    if (!filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($email) > 254) {
        throw new ApiError(400, 'Alamat email akun tidak valid.');
    }
    if (!is_string($message) || trim($message) === '' || mb_strlen(trim($message)) > 1_000) {
        throw new ApiError(400, 'Pesan harus diisi dan maksimal 1.000 karakter.');
    }
    check_auth_attempts($pdo, $email);
    record_auth_attempt($pdo, $email);
    $ticketId = bin2hex(random_bytes(16));
    $ticket = [
        'email' => $email,
        'createdAt' => gmdate('c'),
        'messages' => [[
            'sender' => 'user',
            'text' => trim($message),
            'sentAt' => gmdate('c'),
        ]],
    ];
    save_support_ticket($pdo, $ticketId, $ticket);
    respond(201, ['ticketId' => $ticketId, 'messages' => $ticket['messages'], 'resetAvailable' => false]);
}

function support_thread(PDO $pdo): void
{
    $ticketId = validate_support_ticket_id($_GET['ticketId'] ?? null);
    $ticket = read_support_ticket($pdo, $ticketId);
    respond(200, [
        'messages' => support_messages_without_reset_codes($ticket['messages']),
        'resetAvailable' => support_reset_available($ticket),
    ]);
}

function send_support_message(PDO $pdo, array $payload): void
{
    $ticketId = validate_support_ticket_id($payload['ticketId'] ?? null);
    $message = $payload['message'] ?? null;
    if (!is_string($message) || trim($message) === '' || mb_strlen(trim($message)) > 1_000) {
        throw new ApiError(400, 'Pesan harus diisi dan maksimal 1.000 karakter.');
    }
    $account = current_user($pdo);
    if ($account && $account['role'] === 'admin') {
        throw new ApiError(403, 'Balas pesan dukungan melalui dashboard admin.');
    }
    $pdo->beginTransaction();
    try {
        $ticket = read_support_ticket($pdo, $ticketId, true);
        check_auth_attempts($pdo, (string)$ticket['email']);
        record_auth_attempt($pdo, (string)$ticket['email']);
        $ticket['messages'][] = [
            'sender' => 'user',
            'text' => trim($message),
            'sentAt' => gmdate('c'),
        ];
        save_support_ticket($pdo, $ticketId, $ticket);
        $pdo->commit();
    } catch (Throwable $error) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $error;
    }
    respond(201, ['sent' => true]);
}

function admin_support_reply(PDO $pdo, array $payload): void
{
    require_admin($pdo);
    verify_admin_csrf($payload);
    $ticketId = validate_support_ticket_id($payload['ticketId'] ?? null);
    $message = $payload['message'] ?? null;
    if (!is_string($message) || trim($message) === '' || mb_strlen(trim($message)) > 1_000) {
        throw new ApiError(400, 'Balasan harus diisi dan maksimal 1.000 karakter.');
    }
    $pdo->beginTransaction();
    try {
        $ticket = read_support_ticket($pdo, $ticketId, true);
        $ticket['messages'][] = [
            'sender' => 'admin',
            'text' => trim($message),
            'sentAt' => gmdate('c'),
        ];
        save_support_ticket($pdo, $ticketId, $ticket);
        $pdo->commit();
    } catch (Throwable $error) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $error;
    }
    respond(201, ['sent' => true]);
}

function admin_issue_support_reset(PDO $pdo, array $payload): void
{
    require_admin($pdo);
    verify_admin_csrf($payload);
    $ticketId = validate_support_ticket_id($payload['ticketId'] ?? null);
    $pdo->beginTransaction();
    try {
        $ticket = read_support_ticket($pdo, $ticketId, true);
        $userStatement = $pdo->prepare('SELECT id FROM users WHERE email = ?');
        $userStatement->execute([(string)$ticket['email']]);
        if (!$userStatement->fetch()) {
            throw new ApiError(404, 'Tidak ada akun terdaftar dengan email percakapan ini.');
        }
        $code = str_pad((string)random_int(0, 999999), 6, '0', STR_PAD_LEFT);
        $ticket['resetCodeHash'] = password_hash($code, PASSWORD_DEFAULT);
        $ticket['resetExpiresAt'] = gmdate('c', time() + 900);
        save_support_ticket($pdo, $ticketId, $ticket);
        $pdo->commit();
    } catch (Throwable $error) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $error;
    }
    respond(201, ['issued' => true, 'code' => $code]);
}

function support_reset_password(PDO $pdo, array $payload): void
{
    $ticketId = validate_support_ticket_id($payload['ticketId'] ?? null);
    $code = $payload['code'] ?? null;
    $password = $payload['password'] ?? null;
    if (!is_string($code) || !preg_match('/^\d{6}$/', $code)) {
        throw new ApiError(400, 'Kode reset harus terdiri dari 6 angka.');
    }
    if (!is_string($password) || strlen($password) < 8 || strlen($password) > 1024) {
        throw new ApiError(400, 'Kata sandi baru minimal 8 karakter.');
    }
    $ticket = read_support_ticket($pdo, $ticketId);
    $email = (string)($ticket['email'] ?? '');
    check_auth_attempts($pdo, $email);
    $invalidCode = false;
    $pdo->beginTransaction();
    try {
        $ticket = read_support_ticket($pdo, $ticketId, true);
        if (!support_reset_available($ticket) ||
            !password_verify($code, (string)$ticket['resetCodeHash'])) {
            record_auth_attempt($pdo, $email);
            $pdo->commit();
            $invalidCode = true;
        } else {
            $update = $pdo->prepare('UPDATE users SET password_hash = ?, recovery_code_hash = NULL WHERE email = ?');
            $update->execute([password_hash($password, PASSWORD_DEFAULT), $email]);
            if ($update->rowCount() !== 1) {
                throw new ApiError(404, 'Akun dengan email tersebut tidak ditemukan.');
            }
            unset($ticket['resetCodeHash'], $ticket['resetExpiresAt']);
            $ticket['messages'][] = [
                'sender' => 'system',
                'text' => 'Kata sandi berhasil diubah. Silakan masuk dengan kata sandi baru.',
                'sentAt' => gmdate('c'),
            ];
            save_support_ticket($pdo, $ticketId, $ticket);
            $pdo->commit();
        }
    } catch (Throwable $error) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $error;
    }
    if ($invalidCode) {
        throw new ApiError(400, 'Kode reset salah atau sudah kedaluwarsa. Minta bantuan admin kembali.');
    }
    respond(200, ['reset' => true]);
}

function admin_review_property(PDO $pdo, array $payload): void
{
    require_admin($pdo);
    verify_admin_csrf($payload);
    $propertyId = $payload['id'] ?? null;
    $status = $payload['status'] ?? null;
    if (!is_string($propertyId) || !in_array($status, ['approved', 'rejected'], true)) {
        throw new ApiError(400, 'Status moderasi listing tidak valid.');
    }

    $pdo->beginTransaction();
    try {
        $properties = read_shared_data($pdo, 'kosku-properties', true);
        $updated = false;
        foreach ($properties as &$property) {
            if (is_array($property) && (string)($property['id'] ?? '') === $propertyId) {
                $property['status'] = $status;
                $property['reviewedAt'] = gmdate('c');
                $updated = true;
                break;
            }
        }
        unset($property);
        if (!$updated) {
            throw new ApiError(404, 'Listing tidak ditemukan.');
        }
        save_shared_data($pdo, 'kosku-properties', $properties);
        $pdo->commit();
    } catch (Throwable $error) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $error;
    }
    respond(200, ['updated' => true, 'status' => $status]);
}

function add_review(PDO $pdo, array $payload): void
{
    $account = current_user($pdo);
    if (!$account) {
        throw new ApiError(401, 'Masuk terlebih dahulu untuk menulis ulasan.');
    }

    $propertyId = $payload['propertyId'] ?? null;
    $propertyRating = filter_var($payload['propertyRating'] ?? null, FILTER_VALIDATE_INT);
    $ownerRating = filter_var($payload['ownerRating'] ?? null, FILTER_VALIDATE_INT);
    $text = trim((string)($payload['text'] ?? ''));
    if (!is_string($propertyId) && !is_int($propertyId)) {
        throw new ApiError(400, 'ID listing tidak valid.');
    }
    if ($propertyRating === false || $ownerRating === false ||
        $propertyRating < 1 || $propertyRating > 5 ||
        $ownerRating < 1 || $ownerRating > 5) {
        throw new ApiError(400, 'Rating harus bernilai 1 sampai 5.');
    }
    if ($text === '' || mb_strlen($text) > 500) {
        throw new ApiError(400, 'Ulasan harus diisi dan maksimal 500 karakter.');
    }

    $pdo->beginTransaction();
    try {
        $properties = read_shared_data($pdo, 'kosku-properties', true);
        $propertyOwnerId = null;
        foreach ($properties as $property) {
            if (is_array($property) && (string)($property['id'] ?? '') === (string)$propertyId) {
                if (($property['status'] ?? 'approved') !== 'approved') {
                    throw new ApiError(404, 'Listing belum tersedia untuk diulas.');
                }
                $propertyOwnerId = $property['ownerId'] ?? null;
                break;
            }
        }
        if ($propertyOwnerId === null) {
            throw new ApiError(404, 'Listing tidak ditemukan.');
        }

        $reviews = read_shared_data($pdo, 'kosku-reviews', true);
        foreach ($reviews as $review) {
            if (is_array($review) &&
                (string)($review['propertyId'] ?? '') === (string)$propertyId &&
                (int)($review['accountId'] ?? 0) === (int)$account['id']) {
                throw new ApiError(409, 'Anda sudah mengirim ulasan untuk kos ini.');
            }
        }

        $reviews[] = [
            'reviewId' => bin2hex(random_bytes(16)),
            'propertyId' => (string)$propertyId,
            'ownerId' => $propertyOwnerId,
            'accountId' => (int)$account['id'],
            'author' => $account['name'],
            'propertyRating' => $propertyRating,
            'ownerRating' => $ownerRating,
            'text' => $text,
            'createdAt' => gmdate('c'),
        ];
        save_shared_data($pdo, 'kosku-reviews', $reviews);
        $pdo->commit();
    } catch (Throwable $error) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $error;
    }
    respond(201, ['saved' => true]);
}

function admin_delete_property(PDO $pdo, array $payload): void
{
    require_admin($pdo);
    verify_admin_csrf($payload);
    $propertyId = $payload['id'] ?? null;
    if (!is_string($propertyId) && !is_int($propertyId)) {
        throw new ApiError(400, 'ID listing tidak valid.');
    }

    $pdo->beginTransaction();
    try {
        $properties = read_shared_data($pdo, 'kosku-properties', true);
        $remaining = array_values(array_filter(
            $properties,
            static fn($property): bool =>
                !is_array($property) || (string)($property['id'] ?? '') !== (string)$propertyId
        ));
        if (count($remaining) === count($properties)) {
            throw new ApiError(404, 'Listing tidak ditemukan.');
        }
        $reviews = array_values(array_filter(
            read_shared_data($pdo, 'kosku-reviews', true),
            static fn($review): bool =>
                !is_array($review) || (string)($review['propertyId'] ?? '') !== (string)$propertyId
        ));
        save_shared_data($pdo, 'kosku-properties', $remaining);
        save_shared_data($pdo, 'kosku-reviews', $reviews);
        $pdo->commit();
    } catch (Throwable $error) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $error;
    }
    respond(200, ['deleted' => true]);
}

function admin_delete_review(PDO $pdo, array $payload): void
{
    require_admin($pdo);
    verify_admin_csrf($payload);
    $reviewId = $payload['id'] ?? null;
    if (!is_string($reviewId) || !preg_match('/^(?:[a-f0-9]{32}|[a-f0-9]{64})$/', $reviewId)) {
        throw new ApiError(400, 'ID ulasan tidak valid.');
    }

    $pdo->beginTransaction();
    try {
        $reviews = read_shared_data($pdo, 'kosku-reviews', true);
        $remaining = [];
        $deleted = false;
        foreach ($reviews as $index => $review) {
            $reviewJson = json_encode($review, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
            $candidateId = is_array($review) && isset($review['reviewId'])
                ? (string)$review['reviewId']
                : hash('sha256', $index . ':' . $reviewJson);
            if (!$deleted && hash_equals($candidateId, $reviewId)) {
                $deleted = true;
                continue;
            }
            $remaining[] = $review;
        }
        if (!$deleted) {
            throw new ApiError(404, 'Ulasan tidak ditemukan atau sudah dihapus.');
        }
        save_shared_data($pdo, 'kosku-reviews', $remaining);
        $pdo->commit();
    } catch (Throwable $error) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $error;
    }
    respond(200, ['deleted' => true]);
}

function append_owner_thread_summary(array &$threads, array $message, array $propertyNames): void
{
    $propertyId = (string)($message['propertyId'] ?? '');
    $participantId = (string)($message['fromAccountId'] ?? $message['senderId'] ?? '');
    if ($propertyId === '' || filter_var($participantId, FILTER_VALIDATE_INT) === false) {
        return;
    }
    $threadKey = $propertyId . ':' . $participantId;
    $preview = match ($message['type'] ?? 'text') {
        'image' => 'Foto dikirim',
        'audio' => 'Voice note dikirim',
        'location' => 'Lokasi dibagikan',
        default => mb_substr((string)($message['text'] ?? ''), 0, 120),
    };
    if (!isset($threads[$threadKey])) {
        $threads[$threadKey] = [
            'propertyId' => $propertyId,
            'propertyName' => $propertyNames[$propertyId] ?? 'Listing kos',
            'participantId' => (int)$participantId,
            'participantName' => (string)($message['fromName'] ?? 'Pengguna'),
            'preview' => $preview,
            'type' => (string)($message['type'] ?? 'text'),
            'sentAt' => (string)($message['sentAt'] ?? ''),
            'messageCount' => 0,
        ];
    }
    $threads[$threadKey]['preview'] = $preview;
    $threads[$threadKey]['type'] = (string)($message['type'] ?? 'text');
    $threads[$threadKey]['sentAt'] = (string)($message['sentAt'] ?? '');
    $threads[$threadKey]['messageCount']++;
}

function owner_inbox(PDO $pdo): void
{
    $account = current_user($pdo);
    if (!$account || $account['role'] !== 'pemilik') {
        throw new ApiError(403, 'Masuk dengan akun pemilik kos.');
    }
    $propertyNames = [];
    foreach (read_shared_data($pdo, 'kosku-properties') as $property) {
        if (is_array($property) && isset($property['id'])) {
            $propertyNames[(string)$property['id']] = (string)($property['name'] ?? 'Listing kos');
        }
    }
    $threads = [];
    $canonicalConversations = [];
    $threadRows = $pdo->prepare(
        'SELECT value_json FROM app_data WHERE owner_key LIKE ? AND data_key = ?'
    );
    $threadRows->execute(['thread:' . $account['id'] . ':%', 'kosku-thread']);
    while ($row = $threadRows->fetch()) {
        $messages = json_decode($row['value_json'], true);
        foreach (is_array($messages) ? $messages : [] as $message) {
            if (!is_array($message)) continue;
            $conversationKey = (string)($message['propertyId'] ?? '') . ':' .
                (string)($message['fromAccountId'] ?? $message['senderId'] ?? '');
            $canonicalConversations[$conversationKey] = true;
            append_owner_thread_summary($threads, $message, $propertyNames);
        }
    }

    $statement = $pdo->prepare(
        'SELECT value_json FROM app_data WHERE owner_key = ? AND data_key = ?'
    );
    $statement->execute(['chat:' . $account['id'], 'kosku-inbox']);
    $row = $statement->fetch();
    $legacyMessages = $row ? json_decode($row['value_json'], true) : [];
    foreach (is_array($legacyMessages) ? $legacyMessages : [] as $message) {
        if (!is_array($message)) continue;
        $conversationKey = (string)($message['propertyId'] ?? '') . ':' .
            (string)($message['fromAccountId'] ?? $message['senderId'] ?? '');
        if (!isset($canonicalConversations[$conversationKey])) {
            append_owner_thread_summary($threads, $message, $propertyNames);
        }
    }
    $threads = array_values($threads);
    usort($threads, static function (array $a, array $b): int {
        return (strtotime($b['sentAt']) ?: 0) <=> (strtotime($a['sentAt']) ?: 0);
    });
    respond(200, ['threads' => array_slice($threads, 0, 200)]);
}

function get_chat_thread(PDO $pdo): void
{
    $account = current_user($pdo);
    if (!$account) {
        throw new ApiError(401, 'Masuk terlebih dahulu untuk membuka percakapan.');
    }
    $propertyId = (string)($_GET['propertyId'] ?? '');
    if ($propertyId === '') {
        throw new ApiError(400, 'Listing percakapan tidak valid.');
    }
    $properties = read_shared_data($pdo, 'kosku-properties');
    $property = null;
    foreach ($properties as $item) {
        if (is_array($item) && (string)($item['id'] ?? '') === $propertyId) {
            $property = $item;
            break;
        }
    }
    if (!$property || !is_numeric($property['ownerId'] ?? null)) {
        throw new ApiError(404, 'Percakapan untuk listing ini tidak tersedia.');
    }

    if ($account['role'] === 'pemilik') {
        $recipientId = filter_var($_GET['recipientId'] ?? null, FILTER_VALIDATE_INT);
        if ($recipientId === false || $recipientId < 1 ||
            (string)($property['ownerId'] ?? '') !== (string)$account['id']) {
            throw new ApiError(403, 'Anda tidak memiliki akses ke percakapan listing ini.');
        }
        $threadOwnerId = (int)$account['id'];
        $participantId = (int)$recipientId;
    } elseif ($account['role'] === 'pencari') {
        $threadOwnerId = (int)$property['ownerId'];
        $participantId = (int)$account['id'];
    } else {
        throw new ApiError(403, 'Akun ini tidak dapat membuka percakapan.');
    }

    $threadKey = chat_thread_key($threadOwnerId, $propertyId, $participantId);
    $statement = $pdo->prepare(
        'SELECT value_json FROM app_data WHERE owner_key = ? AND data_key = ?'
    );
    $statement->execute([$threadKey, 'kosku-thread']);
    $row = $statement->fetch();
    if ($row) {
        $messages = json_decode($row['value_json'], true);
        if (!is_array($messages)) {
            throw new RuntimeException('Invalid chat thread data.');
        }
        respond(200, ['messages' => $messages]);
    }
    $messages = legacy_owner_thread_messages($pdo, $threadOwnerId, $propertyId, $participantId);
    if (!$messages && $account['role'] === 'pencari') {
        $statement = $pdo->prepare(
            'SELECT value_json FROM app_data WHERE owner_key = ? AND data_key = ?'
        );
        $statement->execute(['user:' . $account['id'], 'kosku-chats']);
        $row = $statement->fetch();
        $stored = $row ? json_decode($row['value_json'], true) : [];
        foreach (is_array($stored) ? $stored : [] as $thread) {
            if (is_array($thread) && (string)($thread['propertyId'] ?? '') === $propertyId &&
                is_array($thread['messages'] ?? null)) {
                $messages = $thread['messages'];
                break;
            }
        }
    }
    respond(200, ['messages' => $messages]);
}

function owner_listings(PDO $pdo): void
{
    $account = current_user($pdo);
    if (!$account || $account['role'] !== 'pemilik') {
        throw new ApiError(403, 'Masuk dengan akun pemilik kos.');
    }
    $properties = read_shared_data($pdo, 'kosku-properties');
    $mine = array_values(array_filter(
        $properties,
        static fn($property): bool =>
            is_array($property) && (string)($property['ownerId'] ?? '') === (string)$account['id']
    ));
    $ownedIds = array_fill_keys(array_map(
        static fn(array $property): string => (string)$property['id'],
        array_filter($mine, static fn(array $property): bool => isset($property['id']))
    ), true);
    $favoriteCounts = [];
    $favoriteRows = $pdo->prepare(
        'SELECT value_json FROM app_data WHERE owner_key LIKE ? AND data_key = ?'
    );
    $favoriteRows->execute(['user:%', 'kosku-favorites']);
    while ($row = $favoriteRows->fetch()) {
        $favorites = json_decode((string)$row['value_json'], true);
        foreach (is_array($favorites) ? $favorites : [] as $favoriteId) {
            $favoriteId = (string)$favoriteId;
            if (isset($ownedIds[$favoriteId])) {
                $favoriteCounts[$favoriteId] = ($favoriteCounts[$favoriteId] ?? 0) + 1;
            }
        }
    }

    $reviewCounts = [];
    $ratingTotals = [];
    foreach (read_shared_data($pdo, 'kosku-reviews') as $review) {
        if (!is_array($review)) {
            continue;
        }
        $propertyId = (string)($review['propertyId'] ?? '');
        $rating = filter_var($review['propertyRating'] ?? null, FILTER_VALIDATE_INT);
        if (!isset($ownedIds[$propertyId])) {
            continue;
        }
        $reviewCounts[$propertyId] = ($reviewCounts[$propertyId] ?? 0) + 1;
        if ($rating !== false && $rating >= 1 && $rating <= 5) {
            $ratingTotals[$propertyId] = ($ratingTotals[$propertyId] ?? ['sum' => 0, 'count' => 0]);
            $ratingTotals[$propertyId]['sum'] += $rating;
            $ratingTotals[$propertyId]['count']++;
        }
    }
    foreach ($mine as &$property) {
        $propertyId = (string)($property['id'] ?? '');
        $ratingTotal = $ratingTotals[$propertyId] ?? ['sum' => 0, 'count' => 0];
        $property['favoriteCount'] = $favoriteCounts[$propertyId] ?? 0;
        $property['reviewCount'] = $reviewCounts[$propertyId] ?? 0;
        $property['averageRating'] = $ratingTotal['count'] > 0
            ? round($ratingTotal['sum'] / $ratingTotal['count'], 1)
            : null;
    }
    unset($property);
    respond(200, ['properties' => array_reverse($mine)]);
}

function owner_update_property(PDO $pdo, array $payload): void
{
    $account = current_user($pdo);
    if (!$account || $account['role'] !== 'pemilik') {
        throw new ApiError(403, 'Masuk dengan akun pemilik kos.');
    }
    $propertyId = $payload['id'] ?? null;
    if (!is_string($propertyId)) {
        throw new ApiError(400, 'ID listing tidak valid.');
    }
    $pdo->beginTransaction();
    try {
        $properties = read_shared_data($pdo, 'kosku-properties', true);
        $updated = false;
        $updatedStatus = null;
        $updatedAvailability = null;
        foreach ($properties as &$property) {
            if (!is_array($property) || (string)$property['id'] !== $propertyId ||
                (string)($property['ownerId'] ?? '') !== (string)$account['id']) {
                continue;
            }
            $contentChanged = false;
            if (array_key_exists('name', $payload)) {
                $name = is_string($payload['name']) ? trim($payload['name']) : '';
                if (mb_strlen($name) < 2 || mb_strlen($name) > 60) {
                    throw new ApiError(400, 'Nama kos harus 2 sampai 60 karakter.');
                }
                $property['name'] = $name;
                $contentChanged = true;
            }
            if (array_key_exists('location', $payload)) {
                $location = is_string($payload['location']) ? trim($payload['location']) : '';
                if (mb_strlen($location) < 2 || mb_strlen($location) > 60) {
                    throw new ApiError(400, 'Lokasi kos harus 2 sampai 60 karakter.');
                }
                $property['location'] = $location;
                $property['address'] = $location;
                $contentChanged = true;
            }
            if (array_key_exists('price', $payload)) {
                $price = filter_var($payload['price'], FILTER_VALIDATE_INT);
                if ($price === false || $price < 1 || $price > 1_000_000_000) {
                    throw new ApiError(400, 'Harga kos per bulan tidak valid.');
                }
                $property['price'] = $price;
                $contentChanged = true;
            }
            if (array_key_exists('type', $payload)) {
                if (!in_array($payload['type'], ['Putra', 'Putri', 'Campur'], true)) {
                    throw new ApiError(400, 'Tipe kos tidak valid.');
                }
                $property['type'] = $payload['type'];
                $contentChanged = true;
            }
            if (array_key_exists('contact', $payload)) {
                $contact = is_string($payload['contact']) ? trim($payload['contact']) : '';
                if (!preg_match('/^[+\d\s()-]{8,20}$/', $contact)) {
                    throw new ApiError(400, 'Nomor kontak WhatsApp tidak valid.');
                }
                $property['contact'] = $contact;
                $contentChanged = true;
            }
            if (array_key_exists('amenities', $payload)) {
                if (!is_array($payload['amenities']) || count($payload['amenities']) > 20) {
                    throw new ApiError(400, 'Daftar fasilitas tidak valid.');
                }
                $property['amenities'] = array_values(array_filter(array_map(
                    static fn($item): string => is_string($item) ? trim($item) : '',
                    $payload['amenities']
                ), static fn(string $item): bool => $item !== '' && mb_strlen($item) <= 60));
                $contentChanged = true;
            }
            if (array_key_exists('description', $payload)) {
                if (!is_string($payload['description'])) {
                    throw new ApiError(400, 'Deskripsi listing tidak valid.');
                }
                $description = trim($payload['description']);
                if (mb_strlen($description) > 300) {
                    throw new ApiError(400, 'Deskripsi listing maksimal 300 karakter.');
                }
                $property['description'] = $description;
                $contentChanged = true;
            }
            if (array_key_exists('image', $payload)) {
                $image = $payload['image'];
                if (!is_string($image) || $image === '' ||
                    !preg_match('/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+\/=]+$/', $image) ||
                    strlen($image) > 3_000_000) {
                    throw new ApiError(400, 'Foto kos tidak valid atau terlalu besar.');
                }
                $property['image'] = $image;
                $contentChanged = true;
            }
            if (array_key_exists('latitude', $payload) || array_key_exists('longitude', $payload)) {
                $coordinates = validate_property_coordinates(
                    $payload['latitude'] ?? $property['latitude'] ?? null,
                    $payload['longitude'] ?? $property['longitude'] ?? null
                );
                $property['latitude'] = $coordinates['latitude'];
                $property['longitude'] = $coordinates['longitude'];
                $contentChanged = true;
            }
            if (array_key_exists('availability', $payload)) {
                if (!in_array($payload['availability'], ['available', 'unavailable'], true)) {
                    throw new ApiError(400, 'Status ketersediaan kamar tidak valid.');
                }
                $property['availability'] = $payload['availability'];
            }
            if (!$contentChanged && !array_key_exists('availability', $payload)) {
                throw new ApiError(400, 'Tidak ada perubahan listing.');
            }
            if ($contentChanged) {
                $property['status'] = 'pending';
                $property['submittedAt'] = gmdate('c');
            }
            $updatedStatus = $property['status'] ?? 'approved';
            $updatedAvailability = $property['availability'] ?? 'available';
            $updated = true;
            break;
        }
        unset($property);
        if (!$updated) {
            throw new ApiError(404, 'Listing tidak ditemukan atau bukan milik Anda.');
        }
        save_shared_data($pdo, 'kosku-properties', $properties);
        $pdo->commit();
    } catch (Throwable $error) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $error;
    }
    respond(200, [
        'updated' => true,
        'status' => $updatedStatus,
        'availability' => $updatedAvailability,
    ]);
}

function owner_delete_property(PDO $pdo, array $payload): void
{
    $account = current_user($pdo);
    if (!$account || $account['role'] !== 'pemilik') {
        throw new ApiError(403, 'Masuk dengan akun pemilik kos.');
    }
    $propertyId = $payload['id'] ?? null;
    if (!is_string($propertyId)) {
        throw new ApiError(400, 'ID listing tidak valid.');
    }
    $pdo->beginTransaction();
    try {
        $properties = read_shared_data($pdo, 'kosku-properties', true);
        $remaining = [];
        $deleted = false;
        foreach ($properties as $property) {
            if (is_array($property) && (string)$property['id'] === $propertyId &&
                (string)($property['ownerId'] ?? '') === (string)$account['id']) {
                $deleted = true;
                continue;
            }
            $remaining[] = $property;
        }
        if (!$deleted) {
            throw new ApiError(404, 'Listing tidak ditemukan atau bukan milik Anda.');
        }
        $reviews = array_values(array_filter(
            read_shared_data($pdo, 'kosku-reviews', true),
            static fn($review): bool =>
                !is_array($review) || (string)($review['propertyId'] ?? '') !== $propertyId
        ));
        save_shared_data($pdo, 'kosku-properties', $remaining);
        save_shared_data($pdo, 'kosku-reviews', $reviews);
        $pdo->commit();
    } catch (Throwable $error) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $error;
    }
    respond(200, ['deleted' => true]);
}

function account_update(PDO $pdo, array $payload): void
{
    $account = current_user($pdo);
    if (!$account) {
        throw new ApiError(401, 'Masuk terlebih dahulu.');
    }
    if (array_key_exists('password', $payload)) {
        throw new ApiError(400, 'Perubahan kata sandi tersedia melalui chat admin.');
    }
    $name = trim((string)($payload['name'] ?? ''));
    $updates = [];
    $params = [];
    $profile = read_user_profile($pdo, (int)$account['id']);
    $profileChanged = false;
    if (array_key_exists('name', $payload)) {
        if (mb_strlen($name) < 2 || mb_strlen($name) > 80) {
            throw new ApiError(400, 'Nama harus 2 sampai 80 karakter.');
        }
        $updates[] = 'name = ?';
        $params[] = $name;
    }
    if (array_key_exists('phone', $payload)) {
        $phone = trim((string)$payload['phone']);
        if ($phone !== '' && !preg_match('/^[+\d\s()-]{8,20}$/', $phone)) {
            throw new ApiError(400, 'Nomor telepon harus berisi 8 sampai 20 karakter yang valid.');
        }
        $profile['phone'] = $phone;
        $profileChanged = true;
    }
    if (array_key_exists('avatar', $payload)) {
        $avatar = $payload['avatar'];
        if ($avatar !== null) {
            if (!is_string($avatar) || strlen($avatar) > 1_000_000 ||
                !preg_match('/^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+\/]+={0,2})$/', $avatar, $matches)) {
                throw new ApiError(400, 'Foto profil tidak valid atau terlalu besar.');
            }
            $imageBytes = base64_decode($matches[1], true);
            $imageInfo = $imageBytes === false ? false : getimagesizefromstring($imageBytes);
            if ($imageInfo === false || $imageInfo[0] > 1024 || $imageInfo[1] > 1024 ||
                !in_array($imageInfo['mime'] ?? '', ['image/jpeg', 'image/png', 'image/webp'], true)) {
                throw new ApiError(400, 'Gunakan foto JPEG, PNG, atau WebP berukuran maksimal 1024 × 1024.');
            }
        }
        $profile['avatar'] = $avatar;
        $profileChanged = true;
    }
    if (!$updates && !$profileChanged) {
        throw new ApiError(400, 'Tidak ada perubahan profil.');
    }
    $pdo->beginTransaction();
    try {
        if ($updates) {
            $params[] = (int)$account['id'];
            $statement = $pdo->prepare('UPDATE users SET ' . implode(', ', $updates) . ' WHERE id = ?');
            $statement->execute($params);
        }
        if ($profileChanged) {
            save_app_data($pdo, 'user:' . (int)$account['id'], PROFILE_DATA_KEY, $profile);
        }
        $pdo->commit();
    } catch (Throwable $error) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $error;
    }
    respond(200, ['updated' => true, 'account' => public_user(current_user($pdo))]);
}

function admin_update_user(PDO $pdo, array $payload): void
{
    $admin = require_admin($pdo);
    $userId = filter_var($payload['id'] ?? null, FILTER_VALIDATE_INT);
    $role = $payload['role'] ?? null;
    $blocked = $payload['blocked'] ?? null;
    if ($userId === false || $userId < 1) {
        throw new ApiError(400, 'ID pengguna tidak valid.');
    }
    if (!is_bool($blocked) && $blocked !== null) {
        throw new ApiError(400, 'Status blokir tidak valid.');
    }
    if ($role !== null && !in_array($role, ['pencari', 'pemilik', 'admin'], true)) {
        throw new ApiError(400, 'Peran pengguna tidak valid.');
    }
    if ((int)$admin['id'] === $userId &&
        (($role !== null && $role !== 'admin') || $blocked === true)) {
        throw new ApiError(403, 'Admin tidak dapat menurunkan atau memblokir akun sendiri.');
    }
    $updates = [];
    $params = [];
    if ($role !== null) {
        $updates[] = 'role = ?';
        $params[] = $role;
    }
    if ($blocked !== null) {
        $updates[] = 'blocked_at = ?';
        $params[] = $blocked ? gmdate('Y-m-d H:i:s') : null;
    }
    if (!$updates) {
        throw new ApiError(400, 'Tidak ada perubahan pengguna.');
    }
    $params[] = $userId;
    $statement = $pdo->prepare('UPDATE users SET ' . implode(', ', $updates) . ' WHERE id = ?');
    $statement->execute($params);
    if ($statement->rowCount() === 0) {
        throw new ApiError(404, 'Pengguna tidak ditemukan.');
    }
    respond(200, ['updated' => true]);
}

function send_chat_message(PDO $pdo, array $payload): void
{
    $account = current_user($pdo);
    if (!$account) {
        throw new ApiError(401, 'Masuk terlebih dahulu untuk mengirim pesan.');
    }
    if ($account['role'] !== 'pencari') {
        throw new ApiError(403, 'Akun pemilik membalas pesan dari kotak masuk.');
    }
    $propertyId = (string)($payload['propertyId'] ?? '');
    $message = $payload['message'] ?? null;
    if ($propertyId === '' || !is_array($message)) {
        throw new ApiError(400, 'Pesan atau listing tidak valid.');
    }
    $message = validate_chat_message($message);
    $messageJson = json_encode($message, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($messageJson === false || strlen($messageJson) > 1_000_000) {
        throw new ApiError(413, 'Pesan terlalu besar.');
    }
    $properties = read_shared_data($pdo, 'kosku-properties');
    $ownerId = null;
    $propertyIsPublic = false;
    foreach ($properties as $property) {
        if (is_array($property) && (string)($property['id'] ?? '') === $propertyId) {
            $ownerId = $property['ownerId'] ?? null;
            $propertyIsPublic = in_array($property['status'] ?? 'approved', ['approved'], true);
            break;
        }
    }
    if (!is_numeric($ownerId) || !$propertyIsPublic) {
        throw new ApiError(404, 'Pesan belum bisa dikirim ke listing ini.');
    }
    $pdo->beginTransaction();
    try {
        [$threadKey, $threadMessages] = lock_chat_thread(
            $pdo,
            (int)$ownerId,
            $propertyId,
            (int)$account['id']
        );
        $deliveredMessage = [
            ...$message,
            'id' => bin2hex(random_bytes(12)),
            'senderId' => (int)$account['id'],
            'senderName' => $account['name'],
            'fromAccountId' => (int)$account['id'],
            'fromName' => $account['name'],
            'recipientId' => (int)$ownerId,
            'propertyId' => $propertyId,
        ];
        $threadMessages[] = $deliveredMessage;
        save_chat_thread($pdo, $threadKey, $threadMessages);
        $pdo->commit();
    } catch (Throwable $error) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $error;
    }
    respond(201, ['delivered' => true, 'message' => $deliveredMessage]);
}

function validate_chat_message(array $message): array
{
    $type = $message['type'] ?? 'text';
    $sentAt = gmdate('c');
    if ($type === 'text') {
        $text = $message['text'] ?? null;
        if (!is_string($text)) {
            throw new ApiError(400, 'Pesan teks tidak valid.');
        }
        $text = trim($text);
        if ($text === '' || mb_strlen($text) > 1_000) {
            throw new ApiError(400, 'Pesan teks harus diisi dan maksimal 1.000 karakter.');
        }
        return ['type' => 'text', 'text' => $text, 'sentAt' => $sentAt];
    }
    if ($type === 'image') {
        $image = $message['image'] ?? '';
        if (!is_string($image) || !preg_match('/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+\/=]+$/', $image) || strlen($image) > 900_000) {
            throw new ApiError(400, 'Foto tidak valid atau terlalu besar.');
        }
        return ['type' => 'image', 'image' => $image, 'sentAt' => $sentAt];
    }
    if ($type === 'audio') {
        $audio = $message['audio'] ?? '';
        if (!is_string($audio) || !preg_match('/^data:audio\/(?:webm|ogg|mp4|mpeg);base64,[A-Za-z0-9+\/=]+$/', $audio) || strlen($audio) > 900_000) {
            throw new ApiError(400, 'Voice note tidak valid atau terlalu besar.');
        }
        return ['type' => 'audio', 'audio' => $audio, 'sentAt' => $sentAt];
    }
    if ($type === 'location') {
        $latitude = $message['latitude'] ?? null;
        $longitude = $message['longitude'] ?? null;
        if (!is_numeric($latitude) || !is_numeric($longitude) ||
            !is_finite((float)$latitude) || !is_finite((float)$longitude) ||
            (float)$latitude < -90 || (float)$latitude > 90 ||
            (float)$longitude < -180 || (float)$longitude > 180) {
            throw new ApiError(400, 'Lokasi tidak valid.');
        }
        return [
            'type' => 'location',
            'latitude' => (float)$latitude,
            'longitude' => (float)$longitude,
            'sentAt' => $sentAt,
        ];
    }
    throw new ApiError(400, 'Jenis pesan tidak didukung.');
}

function save_app_data(PDO $pdo, string $ownerKey, string $dataKey, array $value): void
{
    $encoded = json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($encoded === false) {
        throw new RuntimeException('Could not encode application data.');
    }
    $statement = $pdo->prepare(
        'INSERT INTO app_data (owner_key, data_key, value_json)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE value_json = VALUES(value_json), updated_at = CURRENT_TIMESTAMP'
    );
    $statement->execute([$ownerKey, $dataKey, $encoded]);
}

function chat_thread_key(int $ownerId, string $propertyId, int $seekerId): string
{
    return 'thread:' . $ownerId . ':' . substr(hash('sha256', $propertyId), 0, 32) . ':' . $seekerId;
}

function legacy_owner_thread_messages(PDO $pdo, int $ownerId, string $propertyId, int $seekerId): array
{
    $statement = $pdo->prepare(
        'SELECT value_json FROM app_data WHERE owner_key = ? AND data_key = ?'
    );
    $statement->execute(['chat:' . $ownerId, 'kosku-inbox']);
    $row = $statement->fetch();
    $inbox = $row ? json_decode($row['value_json'], true) : [];
    $messages = [];
    foreach (is_array($inbox) ? $inbox : [] as $message) {
        if (is_array($message) &&
            (string)($message['propertyId'] ?? '') === $propertyId &&
            (string)($message['fromAccountId'] ?? $message['senderId'] ?? '') === (string)$seekerId) {
            $messages[] = $message;
        }
    }
    return $messages;
}

function lock_chat_thread(PDO $pdo, int $ownerId, string $propertyId, int $seekerId): array
{
    $threadKey = chat_thread_key($ownerId, $propertyId, $seekerId);
    $insert = $pdo->prepare(
        'INSERT IGNORE INTO app_data (owner_key, data_key, value_json) VALUES (?, ?, ?)'
    );
    $insert->execute([$threadKey, 'kosku-thread', '[]']);
    $created = $insert->rowCount() > 0;
    $statement = $pdo->prepare(
        'SELECT value_json FROM app_data WHERE owner_key = ? AND data_key = ? FOR UPDATE'
    );
    $statement->execute([$threadKey, 'kosku-thread']);
    $row = $statement->fetch();
    $messages = $created ? legacy_owner_thread_messages($pdo, $ownerId, $propertyId, $seekerId)
        : ($row ? json_decode($row['value_json'], true) : []);
    if (!is_array($messages)) {
        throw new RuntimeException('Invalid chat thread data.');
    }
    return [$threadKey, $messages];
}

function save_chat_thread(PDO $pdo, string $threadKey, array $messages): void
{
    $encoded = json_encode($messages, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($encoded === false || strlen($encoded) > 7_500_000) {
        throw new ApiError(413, 'Percakapan terlalu besar.');
    }
    save_app_data($pdo, $threadKey, 'kosku-thread', $messages);
}

function owner_reply(PDO $pdo, array $payload): void
{
    $account = current_user($pdo);
    if (!$account || $account['role'] !== 'pemilik') {
        throw new ApiError(403, 'Masuk dengan akun pemilik kos untuk membalas pesan.');
    }
    $propertyId = (string)($payload['propertyId'] ?? '');
    $recipientId = filter_var($payload['recipientId'] ?? null, FILTER_VALIDATE_INT);
    $message = $payload['message'] ?? null;
    if ($propertyId === '' || $recipientId === false || $recipientId < 1 || !is_array($message)) {
        throw new ApiError(400, 'Percakapan atau pesan tidak valid.');
    }
    $message = validate_chat_message($message);
    $properties = read_shared_data($pdo, 'kosku-properties');
    $ownsProperty = false;
    foreach ($properties as $property) {
        if (is_array($property) && (string)($property['id'] ?? '') === $propertyId &&
            (string)($property['ownerId'] ?? '') === (string)$account['id']) {
            $ownsProperty = true;
            break;
        }
    }
    if (!$ownsProperty) {
        throw new ApiError(403, 'Anda tidak memiliki akses ke percakapan listing ini.');
    }
    $recipientStatement = $pdo->prepare('SELECT id, name FROM users WHERE id = ? AND role = ?');
    $recipientStatement->execute([$recipientId, 'pencari']);
    $recipient = $recipientStatement->fetch();
    if (!$recipient) {
        throw new ApiError(404, 'Akun pencari tidak ditemukan.');
    }

    $pdo->beginTransaction();
    try {
        [$threadKey, $threadMessages] = lock_chat_thread(
            $pdo,
            (int)$account['id'],
            $propertyId,
            (int)$recipientId
        );
        $hasConversation = false;
        foreach ($threadMessages as $existingMessage) {
            if (is_array($existingMessage) &&
                (string)($existingMessage['propertyId'] ?? '') === $propertyId &&
                (string)($existingMessage['fromAccountId'] ?? $existingMessage['senderId'] ?? '') === (string)$recipientId) {
                $hasConversation = true;
                break;
            }
        }
        if (!$hasConversation) {
            throw new ApiError(404, 'Percakapan tidak ditemukan.');
        }

        $reply = [
            ...$message,
            'id' => bin2hex(random_bytes(12)),
            'senderId' => (int)$account['id'],
            'senderName' => $account['name'],
            'fromAccountId' => (int)$recipientId,
            'fromName' => $recipient['name'],
            'recipientId' => (int)$recipientId,
            'propertyId' => $propertyId,
        ];
        $threadMessages[] = $reply;
        save_chat_thread($pdo, $threadKey, $threadMessages);
        $pdo->commit();
    } catch (Throwable $error) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $error;
    }
    respond(201, ['delivered' => true, 'message' => $reply]);
}

function handle_request(): void
{
    $pdo = database();
    $action = (string)($_GET['action'] ?? '');
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

    if (isset($_SESSION['user_id']) && !($method === 'POST' && $action === 'logout')) {
        current_user($pdo);
    }

    if ($method === 'GET' && $action === 'session') {
        $user = current_user($pdo);
        respond(200, ['account' => $user ? public_user($user) : null]);
    }

    if ($method === 'GET' && $action === 'data') {
        $user = current_user($pdo);
        $data = array_fill_keys(DATA_KEYS, []);
        $statement = $pdo->prepare('SELECT value_json FROM app_data WHERE owner_key = ? AND data_key = ?');
        foreach (DATA_KEYS as $key) {
            $owner = in_array($key, ['kosku-properties', 'kosku-reviews'], true)
                ? 'shared'
                : ($user ? 'user:' . $user['id'] : 'client:' . client_id());
            $statement->execute([$owner, $key]);
            $row = $statement->fetch();
            if ($row) {
                $decoded = json_decode($row['value_json'], true);
                if (!is_array($decoded)) {
                    throw new RuntimeException('Invalid JSON stored for ' . $key);
                }
                if ($key === 'kosku-properties') {
                    $decoded = array_values(array_filter(
                        $decoded,
                        static fn($property): bool =>
                            is_array($property) && in_array($property['status'] ?? 'approved', ['approved'], true)
                    ));
                    foreach ($decoded as &$property) {
                        if (is_array($property) && isset($property['ownerId']) &&
                            filter_var($property['ownerId'], FILTER_VALIDATE_EMAIL)) {
                            $ownerEmail = (string)$property['ownerId'];
                            $ownerStatement = $pdo->prepare('SELECT id FROM users WHERE email = ?');
                            $ownerStatement->execute([$ownerEmail]);
                            $owner = $ownerStatement->fetch();
                            $property['ownerId'] = $owner ? (int)$owner['id'] : null;
                        }
                    }
                    unset($property);
                }
                if ($key === 'kosku-reviews') {
                    foreach ($decoded as &$review) {
                        if (is_array($review)) {
                            unset($review['accountId']);
                        }
                    }
                    unset($review);
                }
                $data[$key] = $decoded;
            }
        }
        respond(200, ['data' => $data]);
    }

    if ($method === 'GET' && $action === 'admin-dashboard') {
        admin_dashboard($pdo);
    }

    if ($method === 'GET' && $action === 'owner-listings') {
        owner_listings($pdo);
    }
    if ($method === 'GET' && $action === 'owner-inbox') {
        owner_inbox($pdo);
    }
    if ($method === 'GET' && $action === 'chat-thread') {
        get_chat_thread($pdo);
    }
    if ($method === 'GET' && $action === 'support-thread') {
        support_thread($pdo);
    }

    if (($method === 'PUT' || ($method === 'POST' && isset($_GET['key']))) && $action === 'data') {
        $key = (string)($_GET['key'] ?? '');
        if (!in_array($key, DATA_KEYS, true)) {
            throw new ApiError(404, 'Jenis data tidak dikenal.');
        }
        if (in_array($key, ['kosku-properties', 'kosku-reviews'], true)) {
            throw new ApiError(405, 'Gunakan endpoint khusus untuk mengubah data ini.');
        }
        $value = request_data();
        $encoded = json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        if ($encoded === false || strlen($encoded) > 8_000_000) {
            throw new ApiError(413, 'Data terlalu besar untuk disimpan.');
        }
        if ($key === 'kosku-favorites' && (!is_array($value) || count($value) > 500)) {
            throw new ApiError(413, 'Jumlah favorit terlalu banyak.');
        }
        if ($key === 'kosku-chats' && (!is_array($value) || strlen($encoded) > 7_500_000)) {
            throw new ApiError(413, 'Riwayat chat terlalu besar.');
        }
        $owner = owner_key($pdo, $key);
        if (str_starts_with($owner, 'client:')) {
            $countStatement = $pdo->query(
                "SELECT COUNT(*) FROM app_data WHERE owner_key LIKE 'client:%'"
            );
            if ((int)$countStatement->fetchColumn() >= 10_000) {
                throw new ApiError(429, 'Kapasitas penyimpanan browser anonim sudah penuh.');
            }
        }
        $statement = $pdo->prepare(
            'INSERT INTO app_data (owner_key, data_key, value_json)
             VALUES (?, ?, ?)
             ON DUPLICATE KEY UPDATE value_json = VALUES(value_json), updated_at = CURRENT_TIMESTAMP'
        );
        $statement->execute([$owner, $key, $encoded]);
        respond(200, ['saved' => true]);
    }

    if ($method !== 'POST') {
        throw new ApiError(405, 'Metode permintaan tidak didukung.');
    }
    $payload = request_data();

    if ($action === 'admin-review-property') {
        admin_review_property($pdo, $payload);
    }
    if ($action === 'admin-delete-property') {
        admin_delete_property($pdo, $payload);
    }
    if ($action === 'admin-delete-review') {
        admin_delete_review($pdo, $payload);
    }
    if ($action === 'submit-property') {
        save_owner_properties($pdo, ['properties' => [$payload['property'] ?? null]]);
    }
    if ($action === 'add-review') {
        add_review($pdo, $payload);
    }
    if ($action === 'send-chat') {
        send_chat_message($pdo, $payload);
    }
    if ($action === 'owner-reply') {
        owner_reply($pdo, $payload);
    }
    if ($action === 'support-create') {
        create_support_ticket($pdo, $payload);
    }
    if ($action === 'support-message') {
        send_support_message($pdo, $payload);
    }
    if ($action === 'support-reset-password') {
        support_reset_password($pdo, $payload);
    }
    if ($action === 'admin-support-reply') {
        admin_support_reply($pdo, $payload);
    }
    if ($action === 'admin-support-reset') {
        admin_issue_support_reset($pdo, $payload);
    }
    if ($action === 'owner-update-property') {
        owner_update_property($pdo, $payload);
    }
    if ($action === 'owner-delete-property') {
        owner_delete_property($pdo, $payload);
    }
    if ($action === 'admin-update-user') {
        verify_admin_csrf($payload);
        admin_update_user($pdo, $payload);
    }
    if ($action === 'account-update') {
        account_update($pdo, $payload);
    }

    if ($action === 'register') {
        $name = trim((string)($payload['name'] ?? ''));
        $email = strtolower(trim((string)($payload['email'] ?? '')));
        $role = $payload['role'] ?? '';
        $password = $payload['password'] ?? null;
        check_auth_attempts($pdo, $email);
        if (mb_strlen($name) < 2 || mb_strlen($name) > 80) {
            throw new ApiError(400, 'Nama harus berisi 2 sampai 80 karakter.');
        }
        if (!filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($email) > 254) {
            throw new ApiError(400, 'Alamat email tidak valid.');
        }
        if (!in_array($role, ['pencari', 'pemilik'], true)) {
            throw new ApiError(400, 'Pilih peran akun yang valid.');
        }
        if (!is_string($password) || strlen($password) < 8 || strlen($password) > 1024) {
            throw new ApiError(400, 'Kata sandi minimal 8 karakter.');
        }

        $clientId = client_id($payload);
        $passwordHash = password_hash($password, PASSWORD_DEFAULT);
        $statement = $pdo->prepare(
            'INSERT INTO users (name, email, role, password_hash) VALUES (?, ?, ?, ?)'
        );
        try {
            $statement->execute([
                $name,
                $email,
                $role,
                $passwordHash,
            ]);
        } catch (PDOException $error) {
            if ($error->getCode() === '23000') {
                record_auth_attempt($pdo, $email);
                throw new ApiError(409, 'Email sudah terdaftar. Silakan masuk.');
            }
            throw $error;
        }
        $userId = (int)$pdo->lastInsertId();
        migrate_client_data($pdo, $clientId, $userId);
        new_session($userId, $passwordHash);
        $user = current_user($pdo);
        respond(201, ['account' => public_user($user)]);
    }

    if ($action === 'login') {
        $email = strtolower(trim((string)($payload['email'] ?? '')));
        $password = $payload['password'] ?? null;
        if (!filter_var($email, FILTER_VALIDATE_EMAIL) || !is_string($password)) {
            throw new ApiError(400, 'Email dan kata sandi wajib diisi.');
        }
        check_auth_attempts($pdo, $email);
        $clientId = client_id($payload);
        $statement = $pdo->prepare('SELECT id, password_hash, blocked_at FROM users WHERE email = ?');
        $statement->execute([$email]);
        $user = $statement->fetch();
        if (!$user || !password_verify($password, $user['password_hash'])) {
            record_auth_attempt($pdo, $email);
            throw new ApiError(401, 'Email atau kata sandi salah.');
        }
        if (!empty($user['blocked_at'])) {
            throw new ApiError(403, 'Akun ini diblokir.');
        }
        migrate_client_data($pdo, $clientId, (int)$user['id']);
        new_session((int)$user['id'], (string)$user['password_hash']);
        respond(200, ['account' => public_user(current_user($pdo))]);
    }

    if ($action === 'logout') {
        destroy_session();
        respond(200, ['signedOut' => true]);
    }

    throw new ApiError(404, 'Endpoint tidak ditemukan.');
}

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
session_name('kosku_workspace_session');
ini_set('session.gc_maxlifetime', (string)(60 * 60 * 24 * 30));
session_set_cookie_params([
    'lifetime' => 60 * 60 * 24 * 30,
    'path' => '/',
    'secure' => is_https_request(),
    'httponly' => true,
    'samesite' => 'Lax',
]);
session_start();

try {
    handle_request();
} catch (ApiError $error) {
    respond($error->status, ['error' => $error->getMessage()]);
} catch (Throwable $error) {
    error_log('[KosKu workspace API] ' . $error->getMessage());
    respond(500, ['error' => 'Server belum siap. Periksa konfigurasi database atau hubungi administrator.']);
}
