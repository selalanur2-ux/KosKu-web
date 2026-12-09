<?php
declare(strict_types=1);

$localConfig = __DIR__ . '/config.local.php';
if (is_file($localConfig)) {
    $config = require $localConfig;
    if (is_array($config)) {
        return $config;
    }
}

return [
    'host' => getenv('KOSKU_DB_HOST') ?: '127.0.0.1',
    'port' => getenv('KOSKU_DB_PORT') ?: '3306',
    'database' => getenv('KOSKU_DB_NAME') ?: 'kosku_workspace',
    'username' => getenv('KOSKU_DB_USER') ?: 'root',
    'password' => getenv('KOSKU_DB_PASSWORD') ?: '',
];
