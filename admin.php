<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="theme-color" content="#f6fafb">
  <meta name="robots" content="noindex, nofollow">
  <title>Admin KosKu — Dashboard</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700;800&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="styles.css?v=12">
  <link rel="stylesheet" href="admin.css?v=12">
  <script src="utils.js?v=12" defer></script>
  <script src="i18n.js?v=12" defer></script>
  <script src="admin.js?v=12" defer></script>
</head>
<body class="admin-page">
  <header class="admin-header">
    <a class="brand" href="index.html" aria-label="KosKu Beranda">
      <span class="brand-mark" aria-hidden="true"><svg viewBox="0 0 40 40" fill="none"><rect width="40" height="40" rx="13" fill="currentColor"/><path d="M10.5 18.2 20 10l9.5 8.2v11.3a1.5 1.5 0 0 1-1.5 1.5h-16a1.5 1.5 0 0 1-1.5-1.5V18.2Z" fill="white"/><path d="M17 31V21h6v10" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M8 18.8 20 8.5l12 10.3" stroke="white" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
      <span class="brand-name">kos<span>ku</span></span>
    </a>
    <div class="admin-header-actions">
      <label class="visually-hidden" for="language-select" data-i18n="settings.language">Bahasa</label>
      <select class="preference-select admin-language" id="language-select" aria-label="Bahasa" data-i18n-aria-label="settings.language">
        <option value="id">ID</option><option value="en">EN</option>
      </select>
      <button class="theme-toggle admin-language" id="theme-toggle" type="button" data-i18n-aria-label="settings.toggleTheme">
        <span aria-hidden="true">☾</span><span class="theme-toggle-label" data-i18n="settings.darkMode">Mode gelap</span>
      </button>
      <span class="admin-user" id="admin-user" hidden></span>
      <a class="admin-home-link" href="index.html"><span data-i18n="admin.backToWebsite">Kembali ke website</span> <span aria-hidden="true">→</span></a>
      <button class="admin-logout" id="admin-logout" type="button" hidden data-i18n="nav.logout">Keluar</button>
    </div>
  </header>

  <main class="admin-layout">
    <aside class="admin-sidebar" aria-label="Navigasi dashboard" data-i18n-aria-label="admin.navigation">
      <span class="admin-sidebar-label" data-i18n="admin.menu">MENU ADMIN</span>
      <a class="admin-side-link is-active" href="#overview"><span aria-hidden="true">◫</span> <span data-i18n="admin.overview">Ringkasan</span></a>
      <a class="admin-side-link" href="#listings"><span aria-hidden="true">⌂</span> <span data-i18n="admin.listings">Listing kos</span></a>
      <a class="admin-side-link" href="#users"><span aria-hidden="true">♙</span> <span data-i18n="admin.users">Pengguna</span></a>
      <a class="admin-side-link" href="#support"><span aria-hidden="true">✉</span> <span data-i18n="admin.support">Chat bantuan</span></a>
      <a class="admin-side-link" href="#reviews"><span aria-hidden="true">☆</span> <span data-i18n="admin.reviews">Ulasan</span></a>
      <div class="admin-sidebar-note" data-i18n="admin.sidebarNote">Dashboard hanya dapat diakses akun dengan peran admin.</div>
    </aside>

    <section class="admin-main">
      <div class="admin-access" id="admin-access" role="status" hidden>
        <span class="admin-access-icon" aria-hidden="true">⌑</span>
        <h1 data-i18n="admin.accessRequired">Akses admin diperlukan</h1>
        <p data-i18n="admin.accessDescription">Masuk dengan akun admin untuk melihat dashboard dan mengelola data KosKu.</p>
        <a class="button button-primary" href="login.html" data-i18n="admin.signIn">Masuk ke akun</a>
      </div>

      <div class="admin-loading" id="admin-loading" role="status" data-i18n="admin.loading">Menghubungkan ke dashboard...</div>

      <div id="admin-content" hidden>
        <section class="admin-welcome" id="overview">
          <div>
            <span class="admin-eyebrow"><span></span> <span data-i18n="admin.eyebrow">PUSAT KONTROL KOSKU</span></span>
            <h1 data-i18n="admin.title">Dashboard admin</h1>
            <p data-i18n="admin.description">Ringkasan pengguna, listing, dan aktivitas di platform.</p>
          </div>
          <span class="admin-date" id="admin-date"></span>
        </section>

        <div class="admin-alert" id="admin-alert" role="status" aria-live="polite" hidden></div>

        <section class="admin-stats" aria-label="Statistik KosKu" data-i18n-aria-label="admin.stats">
          <article class="admin-stat-card"><span class="admin-stat-icon icon-blue">♙</span><span class="admin-stat-label" data-i18n="admin.totalUsers">Total pengguna</span><strong id="stat-users">0</strong><small data-i18n="admin.allAccounts">Semua akun terdaftar</small></article>
          <article class="admin-stat-card"><span class="admin-stat-icon icon-orange">⌂</span><span class="admin-stat-label" data-i18n="admin.listings">Listing kos</span><strong id="stat-properties">0</strong><small data-i18n="admin.includesPending">Termasuk menunggu acc</small></article>
          <article class="admin-stat-card admin-stat-pending"><span class="admin-stat-icon icon-pending">◷</span><span class="admin-stat-label" data-i18n="admin.pendingApproval">Menunggu acc</span><strong id="stat-pending-properties">0</strong><small data-i18n="admin.needsReview">Perlu ditinjau admin</small></article>
          <article class="admin-stat-card"><span class="admin-stat-icon icon-violet">☆</span><span class="admin-stat-label" data-i18n="admin.totalReviews">Total ulasan</span><strong id="stat-reviews">0</strong><small data-i18n="admin.catalogReviews">Ulasan di katalog KosKu</small></article>
          <article class="admin-stat-card"><span class="admin-stat-icon icon-green">◉</span><span class="admin-stat-label" data-i18n="admin.owners">Pemilik kos</span><strong id="stat-owners">0</strong><small data-i18n="admin.ownerAccounts">Akun dengan peran pemilik</small></article>
        </section>

        <section class="admin-panel" id="listings">
          <div class="admin-panel-heading">
            <div><span class="admin-panel-kicker" data-i18n="admin.catalogModeration">MODERASI KATALOG</span><h2 data-i18n="admin.listingApproval">Persetujuan listing kos</h2><p data-i18n="admin.listingApprovalDescription">Listing baru hanya tampil setelah disetujui admin.</p></div>
            <label class="admin-search"><span aria-hidden="true">⌕</span><span class="visually-hidden" data-i18n="admin.searchListings">Cari listing</span><input id="listing-search" type="search" placeholder="Cari nama atau lokasi..." data-i18n-placeholder="admin.searchPlaceholder"></label>
          </div>
          <div class="admin-table-wrap">
            <table class="admin-table">
              <thead><tr><th data-i18n="admin.propertyName">Nama kos</th><th data-i18n="admin.location">Lokasi</th><th data-i18n="admin.type">Tipe</th><th data-i18n="admin.pricePerMonth">Harga / bulan</th><th data-i18n="admin.owner">Pemilik</th><th data-i18n="admin.status">Status</th><th data-i18n="admin.actions">Aksi</th></tr></thead>
              <tbody id="listing-rows"></tbody>
            </table>
          </div>
          <p class="admin-empty" id="listing-empty" hidden data-i18n="admin.noListings">Belum ada listing kos yang ditambahkan.</p>
        </section>

        <section class="admin-panel" id="users">
          <div class="admin-panel-heading">
            <div><span class="admin-panel-kicker" data-i18n="admin.community">KOMUNITAS</span><h2 data-i18n="admin.users">Pengguna</h2><p data-i18n="admin.registeredAccounts">Akun terdaftar di KosKu (maksimal 200 terbaru).</p></div>
            <label class="admin-search"><span aria-hidden="true">⌕</span><span class="visually-hidden" data-i18n="admin.searchUsers">Cari pengguna</span><input id="user-search" type="search" placeholder="Cari nama atau email..." data-i18n-placeholder="admin.searchUsersPlaceholder"></label>
          </div>
          <div class="admin-table-wrap">
            <table class="admin-table">
              <thead><tr><th data-i18n="admin.name">Nama</th><th data-i18n="auth.email">Email</th><th data-i18n="admin.role">Peran</th><th data-i18n="admin.registrationDate">Tanggal daftar</th><th data-i18n="admin.actions">Aksi</th></tr></thead>
              <tbody id="user-rows"></tbody>
            </table>
          </div>
          <p class="admin-empty" id="user-empty" hidden data-i18n="admin.noUsers">Belum ada pengguna terdaftar.</p>
        </section>

        <section class="admin-panel" id="support">
          <div class="admin-panel-heading">
            <div><span class="admin-panel-kicker" data-i18n="admin.supportKicker">BANTUAN AKUN</span><h2 data-i18n="admin.support">Chat bantuan</h2><p data-i18n="admin.supportDescription">Balas permintaan pengguna. Verifikasi identitas sebelum menerbitkan kode reset; jangan meminta kata sandi.</p></div>
          </div>
          <div class="support-ticket-list" id="support-ticket-list"></div>
          <p class="admin-empty" id="support-empty" hidden data-i18n="admin.noSupport">Belum ada pesan bantuan.</p>
        </section>

        <section class="admin-panel" id="reviews">
          <div class="admin-panel-heading">
            <div><span class="admin-panel-kicker" data-i18n="admin.tenantFeedback">MASUKAN PENGHUNI</span><h2 data-i18n="admin.latestReviews">Ulasan terbaru</h2><p data-i18n="admin.reviewModerationDescription">Hapus ulasan yang melanggar aturan komunitas.</p></div>
          </div>
          <div class="admin-table-wrap">
            <table class="admin-table review-table">
              <thead><tr><th data-i18n="admin.reviewer">Pengulas</th><th data-i18n="admin.review">Ulasan</th><th data-i18n="admin.rating">Rating</th><th data-i18n="admin.date">Tanggal</th><th data-i18n="admin.actions">Aksi</th></tr></thead>
              <tbody id="review-rows"></tbody>
            </table>
          </div>
          <p class="admin-empty" id="review-empty" hidden data-i18n="admin.noReviews">Belum ada ulasan.</p>
        </section>
        <footer class="admin-footer" data-i18n="admin.footer">KosKu Admin · Data dikelola di server lokal</footer>
      </div>
    </section>
  </main>
</body>
</html>
