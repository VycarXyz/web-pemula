# Backend penyimpanan video dan komentar

Backend ini memvalidasi Firebase ID token, lalu menyimpan data ke Supabase menggunakan secret key yang hanya tersedia di server. Supabase Third-Party Auth tidak diperlukan.

## 1. Buat tabel

1. Buka `backend/supabase-schema.sql` di VS Code dan salin seluruh isinya.
2. Di dashboard Supabase, buka **SQL Editor > New query**, tempel SQL, lalu klik **Run**.

SQL ini juga menambahkan kolom `creator_name` dengan aman pada tabel `user_videos` yang sudah ada. Jalankan ulang SQL tersebut sebelum memakai upload versi terbaru.

RLS aktif pada tabel. Akses langsung untuk role `anon` dan `authenticated` dicabut; hanya backend yang menggunakan `service_role` yang dapat mengakses tabel.

## 2. Isi root `.env`

Buka file `.env` di root proyek. Ambil **Project URL** dan **Secret key** dari **Supabase > Project Settings > API**, lalu isi:

```env
SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
SUPABASE_SECRET_KEY=sb_secret_...
FIREBASE_PROJECT_ID=myweb-id
CLOUDFLARE_TURNSTILE_SECRET_KEY=0x...
PORT=3001
FRONTEND_ORIGINS=http://localhost:5500,http://127.0.0.1:5500
```

Jika Supabase hanya menampilkan key lama, gunakan `service_role` sebagai `SUPABASE_SECRET_KEY`. Jangan menaruh key ini di file frontend, jangan kirim lewat chat, dan jangan commit `.env`.

Untuk verifikasi checkbox sebelum iframe khusus dibuka, buat widget **Managed** di Cloudflare Turnstile dan daftarkan hostname website. Isi Site Key publik pada `turnstileSiteKey` di `frontend/api-config.js`, lalu simpan Secret Key sebagai `CLOUDFLARE_TURNSTILE_SECRET_KEY` di `.env`. Jangan menaruh Secret Key di frontend.

## 3. Jalankan backend lokal

Dari terminal di root proyek, jalankan satu perintah ini untuk menjalankan API video suka dan komentar:

```powershell
node server.js
```

Perintah tersebut menjalankan `backend/server.js`, yang melayani `/api/liked-videos`, `/api/comments`, `/api/videos`, dan `/api/turnstile/verify` sekaligus. Backend lokal berjalan di `http://localhost:3001`. Cek `http://localhost:3001/health`; status `ok` berarti tabel suka, komentar, dan video unggahan sudah siap. Biarkan proses backend berjalan saat mencoba website lokal.

Video MP4 di atas 25 MB dikompres di browser dengan WebCodecs; file sumber tidak dikirim ke layanan kompresi. Video 25 MB atau kurang diunggah tanpa kompresi. Resolusi dipertahankan dan encoder memakai akselerasi perangkat bila tersedia. Untuk sumber di atas 50 MiB, bitrate dihitung dari durasi agar hasil menargetkan 48 MiB, lalu diturunkan lagi jika hasil melewati batas 50 MiB. Audio dikompres ke AAC 96 kbps bila browser mendukung decode; jika tidak, audio kompatibel dipertahankan tanpa re-encode. Jika browser tidak dapat mempertahankan audio atau tiga percobaan masih melewati batas, unggahan dihentikan dengan pesan kesalahan. Lama proses tetap bergantung pada durasi video, browser, dan perangkat; kompresi ukuran besar tidak bisa dijamin selalu cepat.

Daftar video komunitas diperiksa ulang setiap 15 detik saat halaman aktif. API menyaring video yang objeknya sudah tidak ada di bucket `user-videos`, jadi menghapus file Storage maupun baris `user_videos` akan membersihkannya dari feed dan pencarian. Setiap pencarian video komunitas juga meminta kecocokan nama atau ID terbaru langsung dari `user_videos`; jika tidak ada hasil database maupun video lokal yang cocok, halaman menampilkan pesan bahwa video tidak ditemukan.

Video unggahan diputar melalui endpoint backend `/api/videos?media=ID`, bukan URL Storage publik langsung. Endpoint memeriksa baris database saat video diminta, meneruskan permintaan byte-range untuk pemutaran, dan mengirim `Cache-Control: no-store` agar browser tidak menyimpan respons video di HTTP disk cache.

## 4. Deploy ke Cloudflare Pages

Pages Functions di folder `functions/` menyediakan endpoint produksi `/api/liked-videos`, `/api/comments`, `/api/videos`, `/api/turnstile/verify`, dan `/health`. Fungsi memverifikasi Firebase ID token saat menyimpan data lalu memakai secret Supabase dari environment Cloudflare. Supabase Third-Party Auth tidak diperlukan.

1. Hubungkan repository melalui **Workers & Pages > Create application > Pages > Connect to Git**. Pages Functions tidak didukung melalui Direct Upload.
2. Gunakan root repository sebagai project root, preset **None**, build command kosong, dan build output directory `.`. `index.html` serta folder `functions/` berada di root.
3. Di pengaturan Pages **Settings > Variables and Secrets**, isi untuk Production (dan Preview jika diperlukan):
   - `SUPABASE_URL`
   - `FIREBASE_PROJECT_ID` dengan nilai `myweb-id`
   - `SUPABASE_SECRET_KEY` sebagai **Secret**
   - `CLOUDFLARE_TURNSTILE_SECRET_KEY` sebagai **Secret**
4. Deploy ulang. `frontend/api-config.js` otomatis memakai origin Pages di production, sehingga request menuju Function pada domain yang sama.
5. Di **Supabase > Storage > Settings**, pastikan **Global file size limit** disetel ke 50 MB atau lebih (maksimum paket Free adalah 50 MB).
6. Cek `https://DOMAIN-PAGES-MU/health` dan pastikan hasilnya `{"status":"ok"}`. Setelah itu login dan coba tombol **Suka**, **Komentar**, atau **Upload**.

Secret key tidak boleh dimasukkan ke `frontend/`, tidak boleh di-commit, dan tidak perlu mengatur CORS untuk request same-origin dari Pages.

## 5. Jalankan website lokal

Jalankan `node server.js` dari root proyek, lalu buka `index.html` melalui Live Server (biasanya di port `5500`). Frontend berjalan di port Live Server, sedangkan backend Node.js tetap di `http://localhost:3001`; keduanya memang memakai port berbeda. Data dapat dilihat di **Supabase > Table Editor > video_likes**, **video_comments**, dan **user_videos**. Hasil video yang sudah dikompres disimpan di bucket publik **user-videos**; metadata judul, Creator, dan URL disimpan di tabel **user_videos**. Hanya pengguna login Google yang dapat mengunggah MP4; hasil kompresi maksimal 50 MiB.
