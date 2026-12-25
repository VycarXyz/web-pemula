# Catatan Kerja Proyek

Catatan ini merangkum arahan pengguna untuk perubahan feed video. Ikuti kebutuhan ini saat melanjutkan pekerjaan.

## Perilaku feed video

- Saat video aktif diputar, siapkan lima poster berikutnya secara bertahap: poster urutan ke-1 sampai ke-5 relatif terhadap video aktif.
- Pertahankan maksimal 10 poster di sekitar video aktif: empat sebelumnya, video aktif, dan lima berikutnya.
- Lepaskan poster yang sudah lebih dari lima posisi di belakang agar penggunaan memori tidak terus menumpuk.
- Poster jangan diunduh semua sekaligus. Muat poster saat video terkait mendekati atau masuk ke area tampilan.
- Jika sumber video dilepas, simpan URL-nya agar video dapat dimuat kembali saat pengguna kembali ke video tersebut.

## Pengaturan nomor video

- Sediakan tombol di halaman agar pengguna bisa menampilkan atau menyembunyikan nomor urutan seperti `1/84`.
- Simpan pilihan pengguna supaya tetap berlaku setelah halaman dimuat ulang.
- Jangan mengunci tampilan nomor hanya lewat CSS tanpa menyediakan kontrol untuk pengguna.

## Status terakhir

- Pemuatan poster sudah diubah agar dimulai saat video masuk ke area tampilan.
- Pengelolaan sumber video aktif dan preload bertahap sudah ditambahkan ke `script.js`.
- Tombol pengaturan nomor video masih perlu dibuat. Saat ini nomor disembunyikan lewat CSS.
- Saat melanjutkan, cocokkan perilaku pelepasan video sebelumnya dengan arahan di atas: lima video sebelumnya dilepas dari pemutar/buffer.
## Struktur dan cara kerja website

- Halaman utama `index.html` berada di root agar langsung terbuka saat website diakses. Halaman pendukung, kode, dokumentasi, dan aset website berada di folder `frontend/`. Folder `backend/` disiapkan untuk kode server yang akan ditambahkan nanti.
- `index.html` adalah halaman utama. HTML-nya berisi daftar koleksi video dalam elemen `<details>`, judul koleksi sebagai heading sebelumnya, info kredit sesudah video, pemutar musik, layar loading/login, dan layar masuk sebagai Guest. Beberapa aturan loading/gate juga ditulis dalam `<style>` di file ini.
- `script.js` menjalankan perilaku utama halaman: menyinkronkan volume video, mengatur loading dan login gate, lalu membaca koleksi `<details>` dan membangun feed `.shorts-feed` secara dinamis. Feed mengacak urutan video, mengambil judul/kredit dari HTML asal, mengatur autoplay/pause saat scroll, seek bar, volume, aksi video, serta pemuatan poster dan sumber video. Setelah feed dibangun, pembungkus `<details>` asli dilepas.
- `style.css` dipakai bersama oleh beberapa halaman. Bagian awal mengatur reset, teks, gambar, tombol, musik, dan elemen umum; bagian tengah mengatur tema dan halaman sosial; bagian `.video-page` dan `.shorts-*` mengatur feed video layar penuh, sidebar, kontrol, serta tampilan responsif. Periksa aturan umum dan aturan khusus `.video-page` sebelum mengubah tampilan agar halaman lain tidak ikut berubah.
- `firebase-config.js` menginisialisasi Firebase. `firebase-auth.js` menangani login Google, persistensi sesi, status login, avatar, serta membuka halaman setelah autentikasi.
- Data video yang disukai disimpan di Supabase melalui API Node di `../backend/`. API memverifikasi Firebase ID token sebelum memakai secret key Supabase yang hanya disimpan di `.env` root. Skema tabel ada di `../backend/supabase-schema.sql`.
- `index2.html` adalah halaman profil dan `index3.html` adalah halaman sosial/kotak saran. `form.html`, `latihan.html`, `latihan/latihan.html`, `index-redesign.html`, dan `web class/X-TKJ website.html` adalah halaman terpisah; jangan menganggap semuanya bagian dari feed utama.
- Path video, poster, musik, dan gambar di HTML relatif terhadap lokasi file halaman. Pertahankan nama/path aset kecuali memang memindahkan aset dan memperbarui semua referensinya.
- Proyek ini memakai HTML, CSS, dan JavaScript biasa dengan aset lokal; tidak terlihat memakai framework atau proses build. Perubahan perilaku feed biasanya berada di `script.js`, sedangkan tampilan feed berada di aturan `.shorts-*`/`.video-page` dalam `style.css`.

## Catatan serah terima: halaman YouTube Anime

- Halaman anime berada di `youtube-anime/anime.html`; data thumbnail dan episode berada di `youtube-anime/anime.js`, sedangkan tampilannya di `youtube-anime/anime.css`.
- Setiap objek di `animeVideos` mewakili satu thumbnail/judul anime. Daftar episode dipasang ke objek anime tersebut, lalu `renderEpisodes()` menampilkan episode dari anime yang sedang dipilih. Dengan begitu, episode dari satu thumbnail tidak tercampur dengan thumbnail lain.

## Pembaruan VyShort

### Identitas dan nama situs
- Nama situs diganti menjadi **VyShort** pada judul browser dan metadata Open Graph.
- Domain Cloudflare Pages yang dimaksud adalah `vyshort.pages.dev`; nama lama tidak dapat diganti langsung, jadi project baru/deployment baru perlu dibuat.

### Pemisahan sumber video
- Sebelumnya tersedia pemisah `Video Code` dan `Database`.
- Pemisah tersebut sudah dihapus dan seluruh video dikembalikan ke feed gabungan `For You`.

### Pencarian
- Pencarian mencocokkan judul, creator, hashtag, dan ID video.
- Urutan hasil didasarkan pada bobot kecocokan judul/teks.
- Jika backend database gagal, pencarian lokal tetap dapat menampilkan hasil.
- Saat submit pencarian dipakai, video aktif diberi jeda agar tidak ikut berbunyi di halaman hasil.
- Setelah kembali dari halaman hasil pencarian, video yang aktif sebelumnya dilanjutkan.
- Pada mobile, pencarian ditempatkan di sidebar sebagai tombol `Cari`.
- Bar pencarian mobile mengecil/sembunyi saat tidak dipakai, lalu melebar penuh hanya saat tombol `Cari` ditekan.
- Hasil pencarian ditampilkan dalam halaman overlay sederhana dengan kartu utuh yang dapat dipencet.

### Profil uploader
- Video dari database menampilkan badge profil uploader di atas tombol Like, Komentar, dan Simpan.
- Profil badge menggunakan nama dan foto akun Google, bukan nama kolom `Creator` yang diketik saat upload.
- Badge hanya muncul pada video hasil database; video yang ditulis langsung di kode tidak memiliki badge uploader.
- Klik badge membuka profil publik yang hanya menampilkan nama, foto, dan thumbnail video milik akun tersebut.
- Profil publik bersifat read-only: tidak menampilkan akun ganti, logout, atau kontrol edit.
- Grid profil publik hanya memuat poster/thumbnail dan tidak memuat pemutar video penuh.

### Upload dan tombol navigasi
- Video maksimal 10 MB.
- File lebih besar dari 10 MB dikompres di perangkat browser sebelum dikirim ke backend.
- Hasil kompresi diuji ulang agar tidak melebihi 10 MB sebelum upload diteruskan.
- Tombol Upload tersedia di sidebar desktop dan melalui menu titik tiga.
- Tombol titik tiga dipisahkan dari tombol profil supaya tidak saling menutupi hitbox.
- Tombol gate, menu, upload, profil, pencarian, dan kembali sudah diberi ukuran/`pointer-events` agar dapat ditekan.

### Keamanan dan performasi
- Verifikasi Cloudflare Turnstile menghasilkan cookie sesi server bertanda tangan selama 10 menit untuk pencarian konten khusus.
- Pencarian sensitif divalidasi oleh backend Express dan Cloudflare Functions.
- Dua video berikutnya di-prereload sebagai metadata, sedangkan video lebih jauh hanya poster sampai mendekat.
- CORS backend disesuaikan untuk mendukung request ber-cookie dari frontend lokal.

### Kolom SQL
- Jalankan `backend/supabase-schema.sql` di Supabase SQL Editor.
- Migrasi menambahkan kolom profil dan identitas akun seperti `creator_photo_url`, `account_name`, dan `account_photo_url`.
- Kanchigai no Atelier Meister sudah memiliki 12 URL episode. Objek Video 2 sampai Video 10 masih berupa slot: masing-masing memperoleh array episode sendiri melalui `emptyEpisodes()`, dengan URL `source` kosong.
- Ganti judul `Video 2`–`Video 10` dan isi `poster` dengan path gambar thumbnail yang sesuai. Saat ini semua slot tersebut memakai `poster/mikadono.jpg`, jadi ganti masing-masing agar thumbnail tidak sama.
- Isi URL pada `source` episode untuk setiap anime. Episode yang URL-nya masih kosong tidak ditampilkan di daftar “Video selanjutnya”.
- Saat melanjutkan, cek halaman di browser: pastikan thumbnail menampilkan poster yang tepat dan daftar “Video selanjutnya” berubah sesuai anime yang dipilih. Perubahan terakhir belum diuji di browser.

### Alur data feed utama

`index.html` (koleksi video sumber) → `script.js` (ekstrak koleksi dan membentuk feed) → `.shorts-feed` (ditata oleh `style.css`). URL sumber video dan poster perlu tetap tersedia di data elemen meski atribut pemuatan dilepas sementara, agar bisa dimuat ulang ketika diperlukan.
