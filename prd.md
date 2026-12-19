# Product Requirements Document (PRD) — Personal WA Agen (AI & Smart Reminder)

---
## ZONA ATAS: SPESIFIKASI KEBUTUHAN PRODUK (BLUEPRINT AWAL)

### 1. Nama Projek & Problem Statement
- **Nama Projek:** Personal WA Agen (nama dapat disesuaikan kapan saja oleh pemilik).
- **Masalah yang Diselesaikan:** Pengguna sering menerima atau memotret informasi tugas/jadwal penting, namun mudah lupa karena tidak langsung tercatat sebagai pengingat terjadwal. Selain itu, pengguna ingin memiliki asisten AI pribadi langsung di dalam WhatsApp tanpa harus membuka aplikasi lain, dengan biaya operasional **Rp 0 (Gratis)** menggunakan stack **GitHub + Vercel + Neon + Google Drive**.

### 2. Peran Pengguna (User Roles)
- **Pemilik Tunggal (Owner):** Hanya 1 nomor WhatsApp pribadi yang terdaftar di whitelist (`ALLOWED_WA_NUMBER`). Nomor lain yang mencoba menghubungi bot akan diabaikan secara diam-diam demi privasi dan keamanan kuota.
- **Akses Web Dashboard:** Pemilik mengakses dashboard melalui browser (HP/PC) dengan otentikasi **PIN/Password pribadi** (`DASHBOARD_PIN`).

### 3. Arsitektur & Lingkungan Kerja
- **Frontend & Backend (Monolith Next.js App Router):** Di-host gratis di **Vercel (Hobby Plan)** dan terhubung ke **GitHub** untuk auto-deploy.
- **Database:** **Neon (PostgreSQL Serverless Free Tier)** untuk menyimpan data pengingat, referensi tautan Google Drive, dan riwayat percakapan singkat (memori AI).
- **Penyimpanan Media (Foto/Video):** **Google Drive** (via Google Drive API) — seluruh foto/video yang dikirim ke WA diunduh dari server Meta, lalu diunggah otomatis ke folder khusus di Google Drive pemilik agar database Neon tetap ringan dan hemat kuota.
- **WhatsApp Gateway:** **Meta WhatsApp Cloud API** (resmi & gratis, menggunakan 1 nomor cadangan khusus bot).
- **Otak AI:** **Google Gemini API (Free Tier, mis. `gemini-2.5-flash`)** — menangani tanya-jawab bebas, analisis gambar (multimodal), serta ekstraksi otomatis tanggal, jam (`Asia/Jakarta`), dan judul tugas dari chat pengguna.
- **Penjadwal Pengingat (Cron):** Endpoint `/api/cron/reminders` di Vercel yang dipanggil secara berkala (setiap 1–5 menit) oleh layanan penjadwal gratis eksternal (**cron-job.org**) karena Vercel Hobby hanya mengizinkan cron bawaan 1x/hari.

### 4. Alur Kerja Aplikasi (User Flow)
1. **Chat Tanya Jawab AI:**
   - Pengguna mengirim pesan teks (atau foto + pertanyaan) ke nomor WA Bot.
   - Webhook Vercel memverifikasi nomor pengirim. Jika cocok dengan `ALLOWED_WA_NUMBER`, pesan diteruskan ke Gemini AI (beserta riwayat chat singkat dari Neon dan gambar jika ada).
   - Gemini menjawab langsung, dan balasan dikirim kembali ke WA pengguna.
2. **Chat Pengingat Tugas + Foto/Video:**
   - Pengguna mengirim foto/video dengan caption perintah pengingat (contoh: *"Ingatkan saya tanggal 25 Desember 2026 jam 09:00 untuk bayar tagihan ini"*).
   - Webhook mengunduh media dari Meta Graph API, mengunggahnya ke Google Drive, dan menyimpan metadata + `driveFileId` / link.
   - Gemini AI mengekstrak maksud pesan (*intent: reminder*), judul tugas, deskripsi, dan waktu target (`YYYY-MM-DD HH:mm:ss` zona `Asia/Jakarta`).
   - Data disimpan ke tabel `reminders` di Neon dengan kode unik sekuensial (`REM-YYYYMM-XXX`), lalu bot membalas konfirmasi ke WA pengguna.
3. **Eksekusi Pengingat Otomatis:**
   - Setiap 1–5 menit, `cron-job.org` memanggil `/api/cron/reminders` (dilindungi `CRON_SECRET`).
   - Sistem mencari tugas berstatus `pending` yang waktu `remindAt`-nya sudah tiba (`<= NOW()`).
   - **Penanganan Aturan 24 Jam Meta:**
     - Jika interaksi terakhir pengguna `< 24 jam`: Bot mengirim ulang foto/media asli (mengambil file dari Google Drive / re-upload ke Meta Media) beserta teks pengingat & rangkuman tugas dari AI.
     - Jika interaksi terakhir `>= 24 jam`: Bot mengirim menggunakan **Template Message** resmi Meta (disertai link Google Drive / header media sesuai template yang disetujui) agar pengiriman tetap berhasil tanpa diblokir Meta.
   - Status pengingat diubah menjadi `sent` setelah berhasil terkirim.
4. **Pengelolaan via Web Dashboard:**
   - Pengguna membuka URL Vercel, memasukkan `DASHBOARD_PIN`.
   - Melihat ringkasan metrik (Total Pengingat, Menunggu Jadwal, Terkirim, Media Tersimpan) dalam grid 2–3 kolom.
   - Mencari, memfilter status, melihat pratinjau foto (tautan Google Drive), menambah/mengedit/menghapus pengingat, atau menandai tugas selesai.

### 5. Desain Basis Data (Neon PostgreSQL)
*(Penamaan tabel tanpa karakter underscore `_` sesuai standar sistem)*

1. **`reminders`**
   - `id` (SERIAL PRIMARY KEY)
   - `code` (VARCHAR(30) UNIQUE NOT NULL) — contoh: `REM-202612-001`
   - `title` (VARCHAR(255) NOT NULL) — ringkasan tugas
   - `message` (TEXT NOT NULL) — detail instruksi / pesan pengingat
   - `remindat` (TIMESTAMP WITH TIME ZONE NOT NULL) — jadwal eksekusi
   - `status` (VARCHAR(20) NOT NULL DEFAULT 'pending') — `pending`, `sent`, `done`, `failed`
   - `mediaid` (INTEGER NULL) — relasi ke `mediafiles.id`
   - `createdat` (TIMESTAMP WITH TIME ZONE DEFAULT NOW())
   - `sentat` (TIMESTAMP WITH TIME ZONE NULL)

2. **`mediafiles`**
   - `id` (SERIAL PRIMARY KEY)
   - `drivefileid` (VARCHAR(255) NOT NULL) — ID file di Google Drive
   - `driveurl` (TEXT NOT NULL) — tautan akses file di Google Drive
   - `mimetype` (VARCHAR(100) NOT NULL) — contoh: `image/jpeg`, `video/mp4`
   - `filename` (VARCHAR(255) NOT NULL)
   - `createdat` (TIMESTAMP WITH TIME ZONE DEFAULT NOW())

3. **`chatlogs`**
   - `id` (SERIAL PRIMARY KEY)
   - `role` (VARCHAR(20) NOT NULL) — `user` atau `model`
   - `content` (TEXT NOT NULL)
   - `hasmedia` (BOOLEAN DEFAULT FALSE)
   - `createdat` (TIMESTAMP WITH TIME ZONE DEFAULT NOW())

### 6. Aturan Validasi & Logika Khusus
- **Whitelist Ketat:** Webhook WA wajib menolak/mengabaikan nomor selain `ALLOWED_WA_NUMBER`.
- **Anti-Duplicate Cron:** Pengiriman pengingat menggunakan database transaction / atomic update (`UPDATE ... WHERE status = 'pending'`) agar tidak terjadi pengiriman ganda jika cron terpanggil bersamaan.
- **Penomoran Sekuensial Aman:** Kode `REM-YYYYMM-XXX` dihitung di backend menggunakan `MAX` nomor urut pada bulan berjalan di dalam transaksi database.
- **Zona Waktu Baku:** Seluruh parsing dan tampilan jadwal menggunakan `Asia/Jakarta` (WIB / UTC+7).
- **Keamanan Kredensial:** Seluruh token (`WHATSAPP_TOKEN`, `WHATSAPP_VERIFY_TOKEN`, `GEMINI_API_KEY`, `DATABASE_URL`, `GOOGLE_DRIVE_REFRESH_TOKEN`, `DASHBOARD_PIN`, `CRON_SECRET`) wajib disimpan di Environment Variables Vercel, tidak pernah di-hardcode.

### 7. Rencana Antarmuka (Web Dashboard — Desain Anti-AI, Clean & Modern)
- **Target Layar:** Responsif penuh untuk Mobile (HP) & Desktop (PC).
- **Estetika:** Palet Slate/Navy bersih, spasi lapang, bayangan lembut, ikon SVG vektor tajam (tanpa emoji berlebihan), dan efek transisi halus pada tombol/kartu.
- **Halaman & Komponen Utama:**
  - **Layar Kunci PIN:** Input PIN sederhana + tombol masuk dengan feedback error jelas.
  - **Navbar Atas:** Judul aplikasi, indikator status sistem, dan tombol Logout/Kunci + Refresh Data.
  - **Grid Kartu Ringkasan (2–3 Kolom):** Total Tugas, Menunggu Jadwal, Terkirim, Media di Drive.
  - **Panel Filter & Pencarian (Backend-Driven):** Input cari, filter status (`Semua`, `Pending`, `Terkirim`, `Selesai`), dan tombol `+ Tambah Pengingat`.
  - **Tabel / Daftar Pengingat Responsif:** Menampilkan Kode (`REM-...`), Tugas & Rangkuman, Jadwal (WIB), Badge Status, Tautan Foto Drive, dan Aksi (Tandai Selesai / Hapus) menggunakan `data-id` event delegation.
  - **Pagination:** Navigasi halaman (`Prev` / `Next`) dengan Limit & Offset di backend.
  - **Modal Tambah Pengingat & Toast Notifikasi Kustom:** Tanpa `alert()`/`confirm()` bawaan browser.

### 8. Kriteria Pengujian
- [ ] Kirim pesan teks biasa ke WA Bot -> Bot membalas dengan jawaban AI Gemini.
- [ ] Kirim foto + caption pertanyaan ke WA Bot -> Bot membaca foto dan menjawab pertanyaan dengan akurat.
- [ ] Kirim foto + caption perintah jadwal (mis. *"ingatkan 5 menit lagi..."*) -> Foto tersimpan di Google Drive, data masuk ke Neon, dan bot membalas konfirmasi dengan kode `REM-...`.
- [ ] Saat waktu tiba & cron dipanggil -> Bot mengirim ulang foto + teks pengingat ke WA pribadi, status di Neon berubah menjadi `sent`.
- [ ] Buka Web Dashboard -> Terkunci PIN; setelah masuk, daftar pengingat & tautan foto Drive tampil akurat, pencarian/filter/hapus berjalan mulus tanpa error.

---
## ZONA BAWAH: MASTER CONTEXT & LOGIKA SISTEM TERKINI (LIVING CONTEXT)
- **Status Arsitektur Aktif:** Implementasi Selesai (Next.js App Router Monolith, siap deploy ke Vercel).
- **Skema Database Terkini:** `reminders`, `mediafiles`, `chatlogs` (PostgreSQL di Neon, diinisialisasi otomatis oleh `ensureDatabaseSchema()` di `src/lib/db.ts`).
- **Integrasi Aktif:** Fonnte WhatsApp Gateway (`src/lib/whatsapp.ts` via `FONNTE_TOKEN`), Google Gemini API (`src/lib/gemini.ts`), Google Drive API OAuth2 (`src/lib/gdrive.ts`), Vercel + cron-job.org (`/api/cron/reminders`).
- **Log Pembaruan Resmi:**
  - `2026-12-19`: Penyusunan awal `prd.md` dan implementasi Web Dashboard responsif dengan kunci PIN (`DASHBOARD_PIN`).
  - `2026-12-19`: Migrasi WhatsApp Gateway dari Meta Cloud API ke **Fonnte (Scan QR)** dengan fallback tautan Google Drive pada pengiriman media.
