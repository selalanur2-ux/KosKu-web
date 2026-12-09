# KosKu — Aplikasi Katalog & Manajemen Kos

KosKu adalah aplikasi katalog kos untuk mahasiswa (pencari kos), pemilik kos, dan administrator. Aplikasi mendukung dua mode:
- **Mode PHP/MySQL** (XAMPP lokal & hosting seperti InfinityFree) untuk akun lintas perangkat, moderasi admin, dashboard pemilik, serta chat dua arah.
- **Mode Statis (`localStorage`)** pada folder `docs/` untuk demo frontend di GitHub Pages.

## Fitur Utama

- **Pencari Kos**: Pencarian lokasi/daerah, filter budget, filter tipe (Putra/Putri/Campur), filter fasilitas (Wi-Fi & kamar mandi dalam), pengurutan harga/rekomendasi, status ketersediaan kamar, peta lokasi OpenStreetMap, favorit, ulasan kos & pemilik, profil akun (foto, nama, WhatsApp), dwi-bahasa (ID/EN), dan mode terang/gelap.
- **Chat Pencari & Pemilik (Mode PHP/MySQL)**: Pesan teks, kirim foto terkompresi, voice note (maks. 60 detik), berbagi lokasi GPS, pintasan telepon & WhatsApp, serta pembaruan otomatis tiap 5 detik.
- **Dashboard Pemilik Kos**: Pasang listing kos baru (beserta koordinat peta, status ketersediaan, fasilitas, dan kompresi foto otomatis), pantau status moderasi (*Menunggu*, *Disetujui*, *Ditolak*), ubah ketersediaan kamar secara instan, edit informasi & titik peta listing, hapus listing, serta balas pesan pencari dari kotak masuk.
- **Autentikasi & Keamanan**: Hash sandi `password_hash`, fingerprint sesi, CSRF token admin, pembatasan percobaan login (`auth_attempts`), migrasi favorit/chat browser ke akun saat login, serta pemulihan kata sandi via chat bantuan admin dengan kode reset 6 digit sekali pakai (berlaku 15 menit).
- **Dashboard Admin (`admin.php`)**: Statistik ringkas, persetujuan/penolakan/penghapusan listing, pencarian pengguna & listing, pengaturan peran & pemblokiran akun, moderasi ulasan, serta balasan tiket bantuan dan penerbitan kode reset sandi.

---

## 1. Menjalankan di XAMPP (Lokal Windows)

1. Pastikan XAMPP terpasang di `C:\xampp` dan modul **MySQL** sudah dijalankan di XAMPP Control Panel.
2. Buka `http://localhost/phpmyadmin` dan impor file `database.sql` (otomatis membuat database `kosku_workspace`).
3. Klik dua kali `start-kosku.bat`. Skrip akan menyalin file aplikasi ke `C:\xampp\htdocs\kosku`, menyalakan Apache jika belum aktif, memeriksa koneksi database, dan membuka `http://localhost/kosku/`.

### Membuat Akun Admin Pertama
1. Daftar akun biasa melalui `register.html`.
2. Buka tab **SQL** pada database KosKu di phpMyAdmin, lalu jalankan:
   ```sql
   UPDATE users SET role = 'admin' WHERE email = 'email-anda@contoh.com';
   ```
3. Masuk kembali dan buka `admin.php`.

---

## 2. Deploy / Update ke InfinityFree (Hosting PHP & MySQL Gratis)

1. **SSL & Subdomain**: Buat akun hosting di InfinityFree dan aktifkan SSL/HTTPS gratis pada panel hosting (HTTPS diperlukan agar fitur mikrofon voice note dan geolokasi browser diizinkan oleh browser).
2. **Database Hosting**:
   - Buat database MySQL di panel InfinityFree, lalu catat **MySQL Hostname**, **Database Name**, **Username**, dan **Password**.
   - Buka **phpMyAdmin** untuk database tersebut, lalu impor `database.hosting.sql` (file ini dirancang khusus tanpa `CREATE DATABASE` / `USE` sehingga bebas error `#1044 Access Denied`).
3. **Konfigurasi Kredensial (`config.local.php`)**:
   - Salin `config.example.php` menjadi `config.local.php`, lalu isi kredensial MySQL InfinityFree Anda.
   - Jika Anda hanya melakukan **update** pada website InfinityFree yang sudah berjalan, **pertahankan `config.local.php` yang sudah ada di `htdocs/`** agar koneksi database tidak terputus.
4. **Unggah File ke `htdocs/`**:
   - Unggah file aplikasi utama ke folder `htdocs/`:
     - `index.html`, `login.html`, `register.html`
     - `api.php`, `admin.php`, `config.php`, `config.local.php`, `.htaccess`
     - `app.js`, `auth.js`, `admin.js`, `i18n.js`, `utils.js`
     - `styles.css`, `auth.css`, `admin.css`, `owner-avatar.svg`
   - **Jangan unggah** folder `.git`, `.github`, `docs/`, file `*.sql`, `config.example.php`, atau `start-kosku.*` (file `.htaccess` juga sudah disiapkan untuk memblokir akses HTTP langsung ke `config*.php` dan `*.sql`).
5. **Verifikasi**:
   - Buka `https://SUBDOMAIN-ANDA/api.php?action=session` untuk memastikan respons JSON `{"account":null}` muncul dengan bersih.
   - Uji pendaftaran, login, pasang kos, moderasi di `admin.php`, dan chat.

---

## 3. Deploy Statis ke GitHub Pages (`docs/`)

Folder `docs/` berisi salinan frontend statis yang telah disinkronkan (`index.html`, `login.html`, `register.html`, `app.js`, `auth.js`, `i18n.js`, `utils.js`, `styles.css`, `auth.css`, `owner-avatar.svg`, `.nojekyll`).
- Pada repositori GitHub, buka **Settings → Pages**, pilih branch `main` dan folder **`/docs`**.
- Pada mode GitHub Pages, data akun/listing/ulasan berjalan sebagai demo lokal per browser (`localStorage`), sedangkan fitur lintas perangkat (chat dua arah, chat bantuan admin, dan moderasi server `admin.php`) hanya aktif pada deployment PHP/MySQL.
