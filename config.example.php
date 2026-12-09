<?php
declare(strict_types=1);

/**
 * Contoh konfigurasi database untuk InfinityFree / Shared Hosting / Kustom.
 *
 * Cara pakai:
 * 1. Salin file ini menjadi `config.local.php` di folder `htdocs/` hosting Anda.
 * 2. Isi kredensial sesuai halaman "MySQL Databases" di panel InfinityFree.
 *    (`config.local.php` otomatis dibaca oleh `config.php` dan diabaikan oleh Git).
 */
return [
    'host' => 'sqlXXX.infinityfree.com', // Ganti sesuai MySQL Hostname InfinityFree
    'port' => '3306',
    'database' => 'if0_XXXXXXX_kosku',   // Ganti sesuai MySQL Database Name
    'username' => 'if0_XXXXXXX',         // Ganti sesuai MySQL Username
    'password' => 'ISI_PASSWORD_DATABASE_ANDA',
];
