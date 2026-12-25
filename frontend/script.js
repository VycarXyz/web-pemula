
// ==========================================
// ANALYTICS SHIM
// ==========================================
{
  window.si = window.si || function () {
    (window.si.q = window.si.q || []).push(arguments);
  };
}

// ==========================================
// AUDIO SINEMATIK: Sinkron Volume dan Mute
// ==========================================
{
const feedVideos = new Set();
const videoAudioStorageKey = "site-video-audio";
let savedVideoAudio = null;
try {
    savedVideoAudio = JSON.parse(localStorage.getItem(videoAudioStorageKey) || "null");
} catch {}
const storedVolume = Number(savedVideoAudio?.volume);
let sharedVideoVolume = Number.isFinite(storedVolume)
    ? Math.min(1, Math.max(0, storedVolume))
    : 0.10;
let sharedVideoMuted = typeof savedVideoAudio?.muted === "boolean"
    ? savedVideoAudio.muted
    : true;
let syncingVideoSettings = false;

function syncVideoSettings(sourceVideo) {
    if (syncingVideoSettings) return;
    sharedVideoVolume = sourceVideo.volume;
    sharedVideoMuted = sourceVideo.muted;
    try {
        localStorage.setItem(videoAudioStorageKey, JSON.stringify({
            volume: sharedVideoVolume,
            muted: sharedVideoMuted
        }));
    } catch {}
    syncingVideoSettings = true;
    feedVideos.forEach(video => {
        if (video === sourceVideo) return;
        if (video.volume !== sharedVideoVolume) video.volume = sharedVideoVolume;
        if (video.muted !== sharedVideoMuted) video.muted = sharedVideoMuted;
    });
    syncingVideoSettings = false;
}

function registerFeedVideoAudio(video) {
    if (!video || video.closest("#gate") || feedVideos.has(video)) return;
    feedVideos.add(video);
    video.volume = sharedVideoVolume;
    video.muted = sharedVideoMuted;
    video.addEventListener("volumechange", () => syncVideoSettings(video));
}

document.querySelectorAll("video").forEach(registerFeedVideoAudio);
window.registerFeedVideoAudio = registerFeedVideoAudio;
}

// ==========================================
// LOADING GATE: Buka Situs dan Putar Awal
// ==========================================
{
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.getRegistrations().then((registrations) => {
      registrations
        .filter((registration) => registration.active?.scriptURL.endsWith("/offline.js"))
        .forEach((registration) => registration.unregister());
    }).catch(() => {});
  }
  if ("caches" in window) {
    caches.delete("vyshorts-video-offline-v1").catch(() => {});
  }
const gate = document.getElementById("gate");
const site = document.getElementById("site");
const loadingMessage = document.getElementById("teks");
const guestButton = document.getElementById("tombol");
const googleGateButton = document.getElementById("tombolGoogle");
window.userSignedIn = false;

guestButton?.addEventListener("click", (event) => {
  event.preventDefault();
  event.stopPropagation();
  window.openSite?.(true);
});
googleGateButton?.addEventListener("click", (event) => {
  event.preventDefault();
  event.stopPropagation();
  window.loginGoogle?.();
});


// Tugas: Cek persetujuan autoplay saat halaman dimuat
const audioAutoplayKey = "site-audio-autoplay-approved";
window.siteIsOpen = false;
document.addEventListener("DOMContentLoaded", () => {
  if (!gate || !site) return;
  let audioAutoplayApproved = false;
  try { audioAutoplayApproved = localStorage.getItem(audioAutoplayKey) === "true"; } catch {}
  if (!audioAutoplayApproved) {
    gate.style.display = "block";
    return;
  }
  gate.style.display = "none";
  site.style.display = "block";
  if (!window.siteIsOpen) {
    window.siteIsOpen = true;
    window.playInitialVideo?.();
  }
});


// Tugas: Membuka situs setelah interaksi pengguna
window.openSite = function openSite(userInitiated = false) {
  if (!gate || !site) return;
  if (userInitiated) {
    try { localStorage.setItem(audioAutoplayKey, "true"); } catch {}
  }
  if (window.siteIsOpen) return;
  window.siteIsOpen = true;
  if (loadingMessage) loadingMessage.textContent = "Welcome to My Website";
  gate.style.opacity = "0";
  gate.style.transition = "2s ease";
  window.playInitialVideo?.();

  setTimeout(() => {
    gate.style.display = "none";
    site.style.display = "block";
  }, 900);
}
}

// ==========================================
// PEMUTARAN EKSKLUSIF: Satu Video Aktif
// ==========================================
{
const allVideos = document.querySelectorAll("video");

allVideos.forEach(activeVideo => {
    activeVideo.addEventListener("play", () => {
        allVideos.forEach(videoItem => {
            if (videoItem !== activeVideo) videoItem.pause();
        });
    });
});
}

// ==========================================
// SHORTS FEED: Inisialisasi Fitur Utama
// ==========================================
{
(() => {
  // Tugas: Siapkan koleksi video dan struktur feed
  let autoScrollEnabled = false;
  try { autoScrollEnabled = localStorage.getItem("site-auto-scroll") === "true"; } catch {}
  const collections = [...document.querySelectorAll("details")]
    .map((details) => ({
      details,
      videos: [...details.querySelectorAll("video")],
      embeds: [...details.querySelectorAll("iframe")]
    }))
    .filter((collection) => collection.videos.length || collection.embeds.length);
  if (!collections.length) return;

  // Tugas: Buat markup kontrol, navigasi, dan pencarian
  const feed = document.createElement("section");
  feed.className = "shorts-feed";
  feed.id = "video-feed";
  feed.setAttribute("aria-label", "Feed video");
  feed.innerHTML = `
    <form class="video-search-bar" id="videoSearchForm" role="search">
      <label class="video-search-label" for="videoCategorySearch">Cari video berdasarkan judul, hashtag, creator, atau ID</label>
      <input id="videoCategorySearch" type="search" placeholder="Cari video atau buka riwayat" autocomplete="off" role="combobox" aria-autocomplete="list" aria-controls="searchSuggestions" aria-expanded="false">
      <button type="button" class="video-search-clear" id="videoSearchClear" aria-label="Hapus pencarian" hidden>×</button>
      <button type="submit" aria-label="Cari video">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></svg>
      </button>
      <div class="search-suggestions" id="searchSuggestions" role="listbox" aria-label="Riwayat pencarian" hidden></div>
    </form>
    <header class="shorts-heading">
      <p class="shorts-eyebrow">VIDEO FEED</p>
      <h2>Jelajahi video</h2>
      <p>Scroll ke bawah untuk lanjut ke video berikutnya.</p>
    </header>
    <section class="search-results-page" id="searchResultsPage" aria-label="Hasil pencarian" hidden>
      <header class="search-results-heading">
        <button class="search-results-back" id="searchResultsBack" type="button" aria-label="Kembali ke video">←</button>
        <div>
          <h2 id="searchResultsTitle"></h2>
        </div>
      </header>
      <p class="search-results-status" id="searchResultsStatus" role="status" aria-live="polite"></p>
      <nav class="search-filter-tabs" aria-label="Filter hasil pencarian">
        <button type="button" class="is-active" data-search-filter="all" aria-pressed="true">Semua</button>
        <button type="button" data-search-filter="video" aria-pressed="false">Video</button>
        <button type="button" data-search-filter="creator" aria-pressed="false">Creator</button>
      </nav>
      <div class="search-results-grid" id="searchResultsGrid"></div>
    </section>
    <section class="human-check-overlay" id="humanCheckOverlay" role="dialog" aria-modal="true" aria-labelledby="humanCheckTitle" hidden>
      <div class="human-check-dialog">
        <h2 id="humanCheckTitle">Verifikasi Cloudflare</h2>
        <p>Centang verifikasi untuk membuka video.</p>
        <div class="turnstile-widget" id="humanCheckWidget"></div>
        <p class="human-check-status" id="humanCheckStatus" role="status" aria-live="polite"></p>
        <div class="human-check-actions">
          <button type="button" id="humanCheckCancel">Batal</button>
        </div>
      </div>
    </section>
    <nav class="video-sidebar" id="videoSidebar" aria-label="Navigasi video">
      <button class="video-side-link is-active" type="button" data-feed-home><span class="video-side-icon">⌂</span><span>For You</span></button>
      <button class="video-side-link" type="button" data-mobile-search-open><span class="video-side-icon" aria-hidden="true">⌕</span><span>Cari</span></button>
            <button class="video-side-link" type="button" data-upload-open><span class="video-side-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2"/><path d="M12 8v8M8 12h8"/></svg></span><span>Upload</span></button>
      <a class="video-side-link" href="https://vynime.pages.dev/"><span class="video-side-icon" aria-hidden="true">✦</span><span>Anime</span></a>
      <div class="video-side-link video-side-link-static"><span class="video-side-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="3.2"/><path d="M5.5 20v-1.2a6.5 6.5 0 0 1 13 0V20"/></svg></span><span>Following</span></div>
      <div class="video-side-link video-side-link-static"><span class="video-side-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.4"/><path d="M2.8 20v-1a6.2 6.2 0 0 1 12.4 0v1M15.3 15.3a4.8 4.8 0 0 1 5.9 4.7"/></svg></span><span>Friends</span></div>
      <div class="video-side-link video-side-link-static"><span class="video-side-icon video-side-live"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/></svg></span><span>LIVE</span></div>
      <div class="video-side-link video-side-link-static"><span class="video-side-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5.5h18v13H8l-5 3v-16Z"/><path d="M7 10h10M7 14h7"/></svg></span><span>Messages</span></div>
      <div class="video-side-link video-side-link-static"><span class="video-side-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16v13H9l-5 4V4Z"/><path d="M8 10h8M8 13h5"/></svg></span><span>Activity</span></div>
      <button class="video-side-link" type="button" data-profile-open><span id="videoSidebarAvatar" class="video-side-icon video-side-profile" aria-hidden="true"><span class="video-side-profile-initial"></span><img alt=""></span><span>Profile</span></button>
      <a class="video-side-link" href="frontend/index3.html"><span class="video-side-icon">⌕</span><span>Saran & Sosmed</span></a>
            <a class="video-side-link" href="frontend/music.html"><span class="video-side-icon">🎶</span><span>Music</span></a>
      <div class="video-side-link video-side-link-static"><span class="video-side-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></svg></span><span>More</span></div>
    </nav>
    <nav class="video-actions" aria-label="Aksi video">
      <button class="video-uploader" id="videoUploaderButton" type="button" aria-label="Profil uploader" hidden></button>
      <button class="video-action" id="videoLikeButton" type="button" aria-pressed="false" aria-label="Suka video" title="Login untuk menyukai video" disabled>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z"/></svg>
        <span>Suka</span>
      </button>
      <button class="video-action" id="videoCommentLink" type="button" aria-label="Komentar video">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H6l-3 2v-5.5A7.5 7.5 0 1 1 20 11.5Z"/><path d="M8 11.5h.01M12 11.5h.01M16 11.5h.01"/></svg>
        <span>Komentar</span>
      </button>
      <button class="video-action" id="videoSaveButton" type="button" aria-pressed="false" aria-label="Simpan video">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3.5h12v17L12 17l-6 3.5v-17Z"/></svg>
        <span>Simpan</span>
      </button>
    </nav>
    <p class="video-action-status" id="videoActionStatus" role="status" aria-live="polite"></p>
    <div class="shorts-menu-wrap">
      <button class="shorts-menu-trigger" id="shortsMenuTrigger" type="button" aria-label="Buka menu" aria-expanded="false" aria-controls="shortsMenu">⋮</button>
      <div class="shorts-menu" id="shortsMenu" hidden>
        <button class="shorts-menu-option" id="menuUploadButton" type="button">
          <span>Upload video</span><span aria-hidden="true">＋</span>
        </button>
        <button class="shorts-menu-option" id="autoScrollToggle" type="button" role="switch" aria-checked="false">
          <span>Autoscroll</span><span class="shorts-menu-switch" aria-hidden="true"></span>
        </button>
      </div>
    </div>
    <section class="profile-overlay" id="profileOverlay" aria-label="Profil" aria-modal="true" role="dialog" hidden>
      <div class="profile-dialog">
        <button class="profile-close" id="profileClose" type="button" aria-label="Tutup profil">×</button>
        <button class="profile-account-menu-trigger" id="profileAccountMenuTrigger" type="button" aria-label="Pilihan akun" aria-expanded="false" aria-controls="profileAccountMenu">⋮</button>
        <div class="profile-identity">
          <img class="profile-avatar" id="profileAvatar" alt="Foto profil" hidden>
          <h2 id="profileName">Pengunjung</h2>
        </div>
        <section class="profile-account-switcher" id="profileAccountMenu" aria-labelledby="profileAccountsTitle" hidden>
          <h3 id="profileAccountsTitle">Akun Google</h3>
          <div class="profile-account-slots" id="profileAccountSlots"></div>
        </section>
        <section class="profile-liked" aria-labelledby="profileLikedTitle">
          <h3 id="profileLikedTitle">Video yang disukai <span id="profileLikedCount">(0)</span></h3>
          <p id="profileLikedEmpty">Belum ada video yang disukai.</p>
          <div class="profile-liked-grid" id="profileLikedGrid"></div>
        </section>
        <button class="profile-logout" id="profileLogout" type="button">Log out</button>
        <p class="profile-status" id="profileStatus" role="status"></p>
      </div>
    </section>
    <section class="profile-overlay public-profile-overlay" id="publicProfileOverlay" aria-label="Profil pengguna" aria-modal="true" role="dialog" hidden>
      <div class="profile-dialog public-profile-dialog">
        <button class="profile-close" id="publicProfileClose" type="button" aria-label="Tutup profil pengguna">×</button>
        <div class="profile-identity">
          <img class="profile-avatar" id="publicProfileAvatar" alt="Foto profil pengguna" hidden>
          <h2 id="publicProfileName">Pengguna</h2>
          <p id="publicProfileStatus" class="public-profile-status">Profil publik - hanya dapat dilihat</p>
        </div>
        <section class="profile-liked public-profile-videos" aria-labelledby="publicProfileVideosTitle">
          <h3 id="publicProfileVideosTitle">Video pengguna <span id="publicProfileVideoCount">(0)</span></h3>
          <p id="publicProfileEmpty">Belum ada video.</p>
          <div class="profile-liked-grid" id="publicProfileVideoGrid"></div>
        </section>
      </div>
    </section>
    <section class="comments-overlay" id="commentsOverlay" aria-modal="true" role="dialog" aria-labelledby="commentsTitle" hidden>
      <div class="comments-panel">
        <header class="comments-header">
          <div>
            <h2 id="commentsTitle">Komentar</h2>
            <p class="comments-video-title" id="commentsVideoTitle"></p>
          </div>
          <button class="comments-close" id="commentsClose" type="button" aria-label="Tutup komentar">×</button>
        </header>
        <p class="comments-status" id="commentsStatus" role="status" aria-live="polite"></p>
        <button class="comments-retry" id="commentsRetry" type="button" hidden>Coba muat lagi</button>
        <div class="comments-list" id="commentsList" aria-label="Daftar komentar"></div>
        <form class="comments-form" id="commentForm" hidden>
          <label for="commentInput">Tulis komentar</label>
          <textarea id="commentInput" maxlength="1000" rows="3" placeholder="Bagikan pendapatmu..." required></textarea>
          <div class="comments-form-footer">
            <span id="commentCharacterCount">0/1000</span>
            <button type="submit">Komentar</button>
          </div>
        </form>
        <div class="comments-login" id="commentLoginPrompt" hidden>
          <p>Login dengan Google untuk ikut berkomentar.</p>
          <button id="commentLoginButton" type="button">Login untuk komentar</button>
        </div>
      </div>
    </section>
    <section class="upload-overlay" id="uploadOverlay" aria-modal="true" role="dialog" aria-labelledby="uploadTitleHeading" hidden>
      <div class="upload-dialog">
        <header class="upload-header">
          <div>
            <p class="upload-eyebrow">VYSHORT COMMUNITY</p>
            <h2 id="uploadTitleHeading">Bagikan video</h2>
            <p class="upload-subtitle">Tambahkan video ke feed komunitas.</p>
          </div>
          <button class="upload-close" id="uploadClose" type="button" aria-label="Tutup upload">×</button>
        </header>
        <p class="upload-status" id="uploadStatus" role="status" aria-live="polite"></p>
        <button class="upload-retry" id="uploadRetry" type="button" hidden>Coba muat daftar lagi</button>
        <form class="upload-form" id="videoUploadForm" hidden>
          <label class="upload-field-label" for="uploadVideoTitle">Judul video</label>
          <input id="uploadVideoTitle" type="text" maxlength="120" placeholder="Contoh: Video favoritku" required>
          <label class="upload-field-label" for="uploadVideoCreator">Creator</label>
          <input id="uploadVideoCreator" type="text" maxlength="600" placeholder="Masukkan nama Creator (opsional)">
          <label class="upload-field-label" for="uploadVideoHashtags">Hashtag</label>
          <input id="uploadVideoHashtags" type="text" maxlength="300" placeholder="#genshin #edit #anime">
          <span class="upload-field-label">File video</span>
          <label class="upload-dropzone" id="uploadDropzone" for="uploadVideoFile">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5M5 14.5v4A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5v-4"/></svg>
            <span class="upload-drop-title"><strong>Pilih video</strong> atau tarik ke sini</span>
            <span class="upload-drop-hint">Video · di atas 10 MB akan dikompres ·</span>
            <input id="uploadVideoFile" class="upload-file-input" type="file" accept=".mp4,video/mp4" required>
          </label>
          <div class="upload-selected-file" id="uploadSelectedFile" hidden>
            <span class="upload-file-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="m10 9 5 3-5 3z"/></svg>
            </span>
            <span class="upload-file-details"><strong id="uploadFileName"></strong><span id="uploadFileSize"></span></span>
            <button class="upload-file-remove" id="uploadFileRemove" type="button" aria-label="Hapus file yang dipilih">×</button>
          </div>
          <p class="upload-guidelines">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/></svg>
            Resolusi otomatis dibatasi hingga 1080p untuk mempercepat kompresi. Video yang diunggah dapat ditonton semua pengunjung.
          </p>
          <progress class="upload-progress" id="uploadProgress" max="100" value="0" aria-label="Progres kompresi atau upload video" hidden></progress>
          <button class="upload-cancel" id="uploadCancel" type="button" hidden>Batal proses</button>
          <button class="upload-submit" id="uploadSubmit" type="submit" disabled>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5M5 14.5v4A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5v-4"/></svg>
            <span id="uploadSubmitLabel">Unggah video</span>
          </button>
        </form>
        <div class="upload-login" id="uploadLoginPrompt" hidden>
          <span class="upload-login-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="3.2"/><path d="M5.5 20v-1.2a6.5 6.5 0 0 1 13 0V20"/></svg>
          </span>
          <h3>Satu langkah lagi</h3>
          <p>Masuk dengan Google untuk membagikan video ke komunitas.</p>
          <button id="uploadLoginButton" type="button">Lanjutkan dengan Google</button>
        </div>
      </div>
    </section>
    <aside class="upload-background-task" id="uploadBackgroundTask" aria-live="polite" hidden>
      <button class="upload-background-open" id="uploadBackgroundOpen" type="button">
        <span class="upload-background-title">Mengunggah video</span>
        <span class="upload-background-status" id="uploadBackgroundStatus">Menyiapkan proses...</span>
        <progress class="upload-background-progress" id="uploadBackgroundProgress" max="100" value="0"></progress>
      </button>
      <button class="upload-background-cancel" id="uploadBackgroundCancel" type="button" aria-label="Batalkan unggahan">×</button>
    </aside>
    <div class="shorts-list" id="shortsList" aria-label="Daftar video"></div>`;

  // Tugas: Konversi elemen HTML menjadi data klip
  const clips = [];
  const embeddedVideos = [];
  const embeddedItems = [];
  const buildVideoClip = ({ video, collectionName, collectionId = "", credit = "", hashtags = "", key = "", uploader = null }) => {
    const posterSrc = video.getAttribute("poster") || video.dataset.posterSrc || video.getAttribute("data-poster");
    if (posterSrc) {
      video.dataset.posterSrc = posterSrc;
      video.removeAttribute("poster");
    }
    const sourceElements = [...video.querySelectorAll("source")];
    sourceElements.forEach((source) => {
      source.dataset.src = source.getAttribute("src") || "";
      source.removeAttribute("src");
    });
    const directVideoSrc = video.getAttribute("src");
    if (directVideoSrc) {
      video.dataset.videoSrc = directVideoSrc;
      video.removeAttribute("src");
    }
    video.controls = false;
    video.preload = "none";
    video.load();
    video.playsInline = true;
    video.loop = true;
    window.registerFeedVideoAudio(video);

    const item = document.createElement("article");
    item.className = "shorts-item is-loading";
    item.setAttribute("aria-busy", "true");
    video.addEventListener("ended", () => {
      if (!autoScrollEnabled) return;
      const currentIndex = clips.findIndex((clip) => clip.video === video);
      const nextClip = clips[(currentIndex + 1) % clips.length];
      if (nextClip) list.scrollTo({ top: nextClip.item.offsetTop, behavior: "smooth" });
    });
    video.addEventListener("click", () => {
      if (video.paused) video.play().catch(() => {});
      else video.pause();
    });
    item.innerHTML = `<div class="shorts-video"><div class="shorts-video-frame"></div></div><div class="shorts-caption"><p class="shorts-collection"></p><p class="shorts-credit"></p></div><div class="shorts-volume-control"><button class="shorts-volume-toggle" type="button" aria-label="Nyalakan suara" title="Nyalakan suara"><svg viewBox="0 0 24 24" aria-hidden="true"></svg></button><input class="shorts-volume-slider" type="range" min="0" max="100" step="1" value="10" aria-label="Volume video"></div><div class="shorts-controls"><input class="shorts-seek" type="range" min="0" max="100" step="0.1" value="0" aria-label="Posisi video"><span class="shorts-time">0:00 / 0:00</span></div>`;
    const videoFrame = item.querySelector(".shorts-video-frame");
    const pauseOverlay = document.createElement("button");
    pauseOverlay.type = "button";
    pauseOverlay.className = "shorts-pause-overlay";
    pauseOverlay.setAttribute("aria-label", "Putar video");
    pauseOverlay.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>';
    pauseOverlay.hidden = true;
    pauseOverlay.addEventListener("click", (event) => {
      event.stopPropagation();
      video.play().catch(() => {});
    });
    videoFrame.append(pauseOverlay);
    const videoSkeleton = document.createElement("div");
    videoSkeleton.className = "shorts-video-skeleton";
    videoSkeleton.setAttribute("aria-hidden", "true");
    videoSkeleton.innerHTML = '<span class="feed-skeleton-caption"><i></i><i></i></span><span class="feed-skeleton-actions"><i></i><i></i><i></i></span>';
    videoFrame.append(videoSkeleton);
    const bufferSpinner = document.createElement("div");
    bufferSpinner.className = "shorts-buffer-spinner";
    bufferSpinner.setAttribute("role", "status");
    bufferSpinner.setAttribute("aria-label", "Memuat video");
    bufferSpinner.hidden = false;
    videoFrame.append(bufferSpinner);
    const finishVideoLoading = () => {
      item.classList.remove("is-loading");
      item.removeAttribute("aria-busy");
      bufferSpinner.hidden = true;
      updatePauseOverlay();
    };
    const showVideoLoading = () => {
      bufferSpinner.hidden = false;
      if (!item.classList.contains("is-loading")) {
        item.classList.add("is-loading");
        item.setAttribute("aria-busy", "true");
      }
      updatePauseOverlay();
    };
    video.addEventListener("loadeddata", finishVideoLoading, { once: true });
    video.addEventListener("canplay", finishVideoLoading, { once: true });
    video.addEventListener("waiting", showVideoLoading);
    video.addEventListener("stalled", showVideoLoading);
    video.addEventListener("seeking", showVideoLoading);
    video.addEventListener("seeked", finishVideoLoading);
    video.addEventListener("suspend", () => {
      if (video.readyState < 2) showVideoLoading();
    });
    video.addEventListener("playing", finishVideoLoading);
    video.addEventListener("error", () => {
      videoSkeleton.textContent = "Video gagal dimuat";
      videoSkeleton.classList.add("is-error");
      finishVideoLoading();
    }, { once: true });
    const setFrameRatio = (width, height) => {
      if (width > 0 && height > 0) {
        videoFrame.style.aspectRatio = `${width} / ${height}`;
        videoFrame.style.setProperty("--portrait-ratio", String(width / height));
        item.classList.toggle("is-portrait", height > width);
      }
    };
    video.addEventListener("loadedmetadata", () => setFrameRatio(video.videoWidth, video.videoHeight));
    videoFrame.append(video);
    item.querySelector(".shorts-collection").textContent = collectionName;
    const creditElement = item.querySelector(".shorts-credit");
    creditElement.textContent = credit;
    creditElement.hidden = !credit;

    const seekSlider = item.querySelector(".shorts-seek");
    const timeLabel = item.querySelector(".shorts-time");
    const volumeToggle = item.querySelector(".shorts-volume-toggle");
    const volumeSlider = item.querySelector(".shorts-volume-slider");
    const formatTime = (seconds) => {
      if (!Number.isFinite(seconds)) return "0:00";
      const minutes = Math.floor(seconds / 60);
      const remainder = Math.floor(seconds % 60).toString().padStart(2, "0");
      return `${minutes}:${remainder}`;
    };
    const updateControls = () => {
      const duration = video.duration;
      if (Number.isFinite(duration) && duration > 0) {
        seekSlider.value = String((video.currentTime / duration) * 100);
      }
      timeLabel.textContent = `${formatTime(video.currentTime)} / ${formatTime(duration)}`;
    };
    const updateVolumeControls = () => {
      const icon = volumeToggle.querySelector("svg");
      icon.innerHTML = video.muted
        ? '<path d="M11 5 6.5 9H3v6h3.5l4.5 4V5Z"/><path d="m16 9 5 5M21 9l-5 5"/>'
        : '<path d="M11 5 6.5 9H3v6h3.5l4.5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18 6a8.5 8.5 0 0 1 0 12"/>';
      volumeToggle.setAttribute("aria-label", video.muted ? "Nyalakan suara" : "Matikan suara");
      volumeToggle.title = video.muted ? "Nyalakan suara" : "Matikan suara";
      volumeSlider.value = String(Math.round(video.volume * 100));
    };
    volumeToggle.addEventListener("click", () => { video.muted = !video.muted; });
    volumeSlider.addEventListener("input", () => {
      const volume = Number(volumeSlider.value) / 100;
      video.volume = volume;
      video.muted = volume === 0;
    });
    video.addEventListener("volumechange", updateVolumeControls);
    updateVolumeControls();
    const updatePauseOverlay = () => {
      pauseOverlay.hidden = item.classList.contains("is-loading") || !video.paused;
    };
    video.addEventListener("play", updatePauseOverlay);
    video.addEventListener("pause", updatePauseOverlay);
    updatePauseOverlay();
    seekSlider.addEventListener("input", () => {
      if (Number.isFinite(video.duration) && video.duration > 0) {
        video.currentTime = (Number(seekSlider.value) / 100) * video.duration;
      }
    });
    ["timeupdate", "loadedmetadata", "durationchange"].forEach((eventName) => {
      video.addEventListener(eventName, updateControls);
    });
    updateControls();

    const clipKey = key || sourceElements[0]?.dataset.src || video.dataset.videoSrc || video.dataset.posterSrc || `${collectionName}-${clips.length}`;
    const clip = { item, video, sources: sourceElements, collectionName, collectionId, credit, hashtags, key: clipKey, uploader };
    clips.push(clip);
    return clip;
  };
  collections.forEach(({ details, videos, embeds }) => {
    const heading = details.previousElementSibling;
    const collectionName = heading && /^H[1-3]$/.test(heading.tagName)
      ? heading.textContent.replace(/\s+/g, " ").trim()
      : "Koleksi video";
    if (heading && /^H[1-3]$/.test(heading.tagName)) heading.hidden = true;

    embeds.forEach((embed) => {
      const src = embed.getAttribute("src");
      if (!src) return;
      const nextText = embed.nextElementSibling;
      const credit = nextText && /^(P|H[1-6])$/.test(nextText.tagName)
        ? nextText.textContent.replace(/\s+/g, " ").trim()
        : "";
      if (heading?.id !== "video hentai") {
        const item = document.createElement("article");
        item.className = "shorts-item shorts-embed-item";
        item.setAttribute("aria-label", `Video ${collectionName}`);
        item.innerHTML = `<div class="embed-frame"></div><div class="shorts-caption"><p class="shorts-collection"></p><p class="shorts-credit"></p></div>`;
        const frame = document.createElement("iframe");
        frame.src = src;
        frame.title = `Video ${collectionName}`;
        frame.loading = "lazy";
        frame.referrerPolicy = "strict-origin-when-cross-origin";
        frame.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture";
        frame.allowFullscreen = true;
        item.querySelector(".embed-frame").append(frame);
        item.querySelector(".shorts-collection").textContent = collectionName;
        item.querySelector(".shorts-credit").textContent = credit;
        item.querySelector(".shorts-credit").hidden = !credit;
        embeddedItems.push(item);
      }
      embeddedVideos.push({ collectionId: heading?.id || "", collectionName, credit, src });
    });

    videos.forEach((video) => {
      const nextText = video.nextElementSibling;
      const credit = nextText && /^(P|H[1-6])$/.test(nextText.tagName)
        ? nextText.textContent.replace(/\s+/g, " ").trim()
        : "";
      buildVideoClip({ video, collectionName, collectionId: heading?.id || "", credit });
    });
    details.remove();
  });

  // Tugas: Simpan katalog dan acak urutan video
  const videoCatalog = Object.fromEntries(clips.map(({ item, video, collectionName, key }) => [key, {
    src: video.dataset.videoSrc || video.querySelector("source")?.dataset.src || "",
    poster: video.dataset.posterSrc || "",
    collectionName,
    credit: item.querySelector(".shorts-credit")?.textContent.trim() || ""
  }]));
  try { localStorage.setItem("site-video-catalog", JSON.stringify(videoCatalog)); } catch {}
  document.body.insertAdjacentElement("afterbegin", feed);

  for (let index = clips.length - 1; index > 0; index--) {
    const randomIndex = Math.floor(Math.random() * (index + 1));
    [clips[index], clips[randomIndex]] = [clips[randomIndex], clips[index]];
  }

  const list = document.getElementById("shortsList");
  const menuTrigger = document.getElementById("shortsMenuTrigger");
  const menu = document.getElementById("shortsMenu");
  const menuUploadButton = document.getElementById("menuUploadButton");
  const autoScrollToggle = document.getElementById("autoScrollToggle");
  const setAutoScroll = (enabled) => {
    autoScrollEnabled = enabled;
    autoScrollToggle.setAttribute("aria-checked", String(enabled));
    clips.forEach(({ video }) => { video.loop = !enabled; });
    try { localStorage.setItem("site-auto-scroll", String(enabled)); } catch {}
  };
  setAutoScroll(autoScrollEnabled);
  menuTrigger.addEventListener("click", () => {
    const isOpen = menuTrigger.getAttribute("aria-expanded") === "true";
    menu.hidden = isOpen;
    menuTrigger.setAttribute("aria-expanded", String(!isOpen));
    menuTrigger.setAttribute("aria-label", isOpen ? "Buka menu" : "Tutup menu");
  });
  menuUploadButton.addEventListener("click", () => {
    menu.hidden = true;
    menuTrigger.setAttribute("aria-expanded", "false");
    setMobileSidebarOpen(false);
    openUpload();
  });
  autoScrollToggle.addEventListener("click", () => setAutoScroll(!autoScrollEnabled));
  document.addEventListener("click", (event) => {
    if (menu.hidden || menu.contains(event.target) || menuTrigger.contains(event.target)) return;
    menu.hidden = true;
    menuTrigger.setAttribute("aria-expanded", "false");
    menuTrigger.setAttribute("aria-label", "Buka menu");
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || menu.hidden) return;
    menu.hidden = true;
    menuTrigger.setAttribute("aria-expanded", "false");
    menuTrigger.setAttribute("aria-label", "Buka menu");
    menuTrigger.focus();
  });
  const requestedUrl = new URL(window.location.href);
  const requestedVideoKey = requestedUrl.searchParams.get("video");
  const requestedClipIndex = requestedVideoKey ? clips.findIndex(({ key }) => key === requestedVideoKey) : -1;
  if (requestedVideoKey) {
    requestedUrl.searchParams.delete("video");
    window.history.replaceState(window.history.state, "", `${requestedUrl.pathname}${requestedUrl.search}${requestedUrl.hash}`);
  }
  clips.forEach(({ item }) => list.append(item));
  embeddedItems.forEach((item) => list.append(item));

  // ==========================================
  // PROFIL PENGGUNA
  // ==========================================
  const profileOverlay = document.getElementById("profileOverlay");
  const profileName = document.getElementById("profileName");
  const profileAvatar = document.getElementById("profileAvatar");
  const profileLikedGrid = document.getElementById("profileLikedGrid");
  const profileLikedCount = document.getElementById("profileLikedCount");
  const profileLikedEmpty = document.getElementById("profileLikedEmpty");
  const profileStatus = document.getElementById("profileStatus");
  const profileAccountSlots = document.getElementById("profileAccountSlots");
  const profileAccountMenuTrigger = document.getElementById("profileAccountMenuTrigger");
  const profileAccountMenu = document.getElementById("profileAccountMenu");
  const setProfileAccountMenu = (open) => {
    if (!profileAccountMenu || !profileAccountMenuTrigger) return;
    profileAccountMenu.hidden = !open;
    profileAccountMenuTrigger.setAttribute("aria-expanded", String(open));
  };
  const renderProfileAccountSlots = () => {
    if (!profileAccountSlots) return;
    const slots = window.getGoogleAccountSlots?.() || [];
    const activeEmail = window.siteCurrentUser?.email || "";
    profileAccountSlots.replaceChildren();

    for (let index = 0; index < 3; index++) {
      const slot = slots[index];
      const button = document.createElement("button");
      button.type = "button";
      button.className = "profile-account-slot";
      if (slot?.email && slot.email === activeEmail) button.classList.add("is-active");
      button.setAttribute("aria-label", slot ? `Ganti ke ${slot.displayName || slot.email}` : "Tambah akun Google");

      if (!slot) {
        button.innerHTML = '<span class="profile-account-slot-initial">+</span><span class="profile-account-slot-name">Tambah akun</span>';
      } else {
        const name = slot.displayName || slot.email || "Akun Google";
        if (slot.photoURL) {
          const image = document.createElement("img");
          image.alt = "";
          image.referrerPolicy = "no-referrer";
          image.src = slot.photoURL;
          const label = document.createElement("span");
          label.className = "profile-account-slot-name";
          label.textContent = name;
          button.append(image, label);
        } else {
          const initial = document.createElement("span");
          initial.className = "profile-account-slot-initial";
          initial.textContent = name.trim().charAt(0).toUpperCase() || "A";
          const label = document.createElement("span");
          label.className = "profile-account-slot-name";
          label.textContent = name;
          button.append(initial, label);
        }
      }

      button.addEventListener("click", async () => {
        try {
          profileStatus.textContent = slot ? "Mengganti akun..." : "Menambah akun...";
          await window.switchGoogleAccount?.(slot);
          renderProfile();
          renderProfileAccountSlots();
          profileStatus.textContent = "";
        } catch (error) {
          if (error?.code !== "auth/popup-closed-by-user") {
            profileStatus.textContent = "Gagal mengganti akun Google.";
          }
        }
      });
      profileAccountSlots.append(button);
    }
  };
  const renderProfile = async () => {
    const user = window.siteCurrentUser;
    profileName.textContent = user?.displayName || "Pengunjung";
    renderProfileAccountSlots();
    if (user?.photoURL) {
      profileAvatar.onload = () => {
        profileAvatar.hidden = false;
      };
      profileAvatar.onerror = () => {
        profileAvatar.hidden = true;
      };
      try {
        const photoUrl = new URL(user.photoURL);
        if (photoUrl.hostname === "lh3.googleusercontent.com" && !photoUrl.searchParams.has("sz")) {
          photoUrl.searchParams.set("sz", "192");
        }
        profileAvatar.src = photoUrl.href;
      } catch {
        profileAvatar.src = user.photoURL;
      }
    } else {
      profileAvatar.removeAttribute("src");
      profileAvatar.hidden = true;
    }
    profileLikedGrid.replaceChildren();
    profileLikedCount.textContent = "(0)";
    profileLikedEmpty.hidden = false;
    if (!user) {
      profileLikedEmpty.textContent = "Login untuk melihat video yang disukai.";
      return;
    }

    profileLikedEmpty.textContent = "Memuat video yang disukai...";
    try {
      const likedVideos = await window.likedVideosApi.list(user);
      if (window.siteCurrentUser?.uid !== user.uid) return;
      profileLikedCount.textContent = `(${likedVideos.length})`;
      profileLikedEmpty.hidden = likedVideos.length > 0;
      profileLikedEmpty.textContent = "Belum ada video yang disukai.";
      profileStatus.textContent = "";
      likedVideos.forEach((record) => {
        const clip = clips.find((candidate) => candidate.key === record.video_key);
        const card = document.createElement("article");
        card.className = "profile-liked-card";
        const playButton = document.createElement("button");
        playButton.className = "profile-liked-play";
        playButton.type = "button";
        playButton.setAttribute("aria-label", `Putar ${record.collection_name || "video yang disukai"}`);
        const poster = document.createElement("img");
        poster.src = record.poster_src || "";
        poster.alt = "";
        poster.loading = "lazy";
        const title = document.createElement("span");
        title.textContent = record.collection_name || "Video yang disukai";
        playButton.append(poster, title);
        playButton.addEventListener("click", () => {
          if (!clip) {
            profileStatus.textContent = "Video ini tidak tersedia di halaman saat ini.";
            return;
          }
          profileResumeVideo = null;
          profileOverlay.hidden = true;
          list.scrollTo({ top: clip.item.offsetTop, behavior: "smooth" });
        });
        const removeButton = document.createElement("button");
        removeButton.className = "profile-liked-remove";
        removeButton.type = "button";
        removeButton.textContent = "×";
        removeButton.setAttribute("aria-label", `Hapus ${record.collection_name || "video"} dari daftar suka`);
        removeButton.title = "Hapus dari video yang disukai";
        removeButton.addEventListener("click", async () => {
          removeButton.disabled = true;
          profileStatus.textContent = "Menghapus video dari daftar suka...";
          try {
            await window.likedVideosApi.remove(record.video_key, user);
            card.remove();
            likedClipKeys = likedClipKeys.filter((key) => key !== record.video_key);
            profileLikedCount.textContent = `(${profileLikedGrid.children.length})`;
            updateVideoActions();
            if (profileLikedGrid.children.length === 0) {
              profileLikedEmpty.hidden = false;
              profileLikedEmpty.textContent = "Belum ada video yang disukai.";
            }
            profileStatus.textContent = "";
          } catch (error) {
            console.error("Gagal menghapus video yang disukai:", error);
            profileStatus.textContent = error instanceof Error ? error.message : "Video gagal dihapus dari daftar suka.";
            removeButton.disabled = false;
          }
        });
        card.append(playButton, removeButton);
        profileLikedGrid.append(card);
      });
    } catch (error) {
      console.error("Gagal memuat video yang disukai dari Supabase:", error);
      if (window.siteCurrentUser?.uid !== user.uid) return;
      profileLikedEmpty.hidden = false;
      profileLikedEmpty.textContent = "Gagal memuat video yang disukai.";
      profileStatus.textContent = error instanceof Error ? error.message : "Periksa konfigurasi dan koneksi Supabase.";
    }
  };
  let profileResumeVideo = null;
  let publicProfileResumeVideo = null;
  const closePublicProfile = () => {
    const publicProfileOverlay = document.getElementById("publicProfileOverlay");
    publicProfileOverlay.hidden = true;
    if (publicProfileResumeVideo) publicProfileResumeVideo.play().catch(() => {});
    publicProfileResumeVideo = null;
  };
  window.openPublicProfile = ({ userId = "", name = "Pengguna", photoUrl = "" } = {}) => {
    const publicProfileOverlay = document.getElementById("publicProfileOverlay");
    const publicProfileName = document.getElementById("publicProfileName");
    const publicProfileAvatar = document.getElementById("publicProfileAvatar");
    const publicProfileVideoGrid = document.getElementById("publicProfileVideoGrid");
    const publicProfileVideoCount = document.getElementById("publicProfileVideoCount");
    const publicProfileEmpty = document.getElementById("publicProfileEmpty");

    publicProfileResumeVideo = clips[activeClipIndex]?.video || null;
    clips.forEach(({ video }) => video.pause());
    publicProfileName.textContent = name;
    if (photoUrl) {
      publicProfileAvatar.src = photoUrl;
      publicProfileAvatar.hidden = false;
    } else {
      publicProfileAvatar.removeAttribute("src");
      publicProfileAvatar.hidden = true;
    }

    const publicClips = clips.filter((clip) =>
      clip.uploader &&
      ((userId && clip.uploader.userId === userId) ||
       (!userId && clip.uploader.name === name))
    );
    publicProfileVideoGrid.replaceChildren();
    publicProfileVideoCount.textContent = `(${publicClips.length})`;
    publicProfileEmpty.hidden = publicClips.length > 0;
    publicProfileEmpty.textContent = "Belum ada video.";

    publicClips.forEach((clip) => {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "profile-liked-card";
      card.innerHTML = '<span class="profile-liked-play"></span>';
      const play = card.querySelector(".profile-liked-play");
      play.className = "profile-liked-play";
      if (clip.video.dataset.posterSrc) {
        const image = document.createElement("img");
        image.src = clip.video.dataset.posterSrc;
        image.alt = "";
        play.append(image);
      }
      const title = document.createElement("span");
      title.textContent = clip.collectionName;
      play.append(title);
      card.addEventListener("click", () => {
        closePublicProfile();
        activeClipIndex = clips.indexOf(clip);
        activeClipScope = publicClips;
        clips.forEach((candidate) => {
          candidate.item.hidden = !publicClips.includes(candidate);
        });
        list.scrollTo({ top: clip.item.offsetTop, behavior: "smooth" });
      });
      publicProfileVideoGrid.append(card);
    });

    publicProfileOverlay.hidden = false;
    document.getElementById("publicProfileClose").focus();
  };
  document.getElementById("publicProfileClose").addEventListener("click", closePublicProfile);
  document.getElementById("publicProfileOverlay").addEventListener("click", (event) => {
    if (event.target === event.currentTarget) closePublicProfile();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !document.getElementById("publicProfileOverlay").hidden) closePublicProfile();
  });
  const openProfile = () => {
    profileResumeVideo = clips[activeClipIndex]?.video || null;
    clips.forEach(({ video }) => video.pause());
    renderProfile();
    profileOverlay.hidden = false;
    document.getElementById("profileClose").focus();
  };
  const closeProfile = () => {
    setProfileAccountMenu(false);
    profileOverlay.hidden = true;
    const videoToResume = profileResumeVideo;
    profileResumeVideo = null;
    if (videoToResume) videoToResume.play().catch(() => {});
  };
  feed.querySelector("[data-profile-open]").addEventListener("click", () => {
    setMobileSidebarOpen(false);
    openProfile();
  });
  document.getElementById("profileClose").addEventListener("click", closeProfile);
  profileOverlay.addEventListener("click", (event) => {
    if (event.target === profileOverlay) closeProfile();
  });
  profileAccountMenuTrigger?.addEventListener("click", () => {
    setProfileAccountMenu(profileAccountMenu?.hidden);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !profileOverlay.hidden) closeProfile();
  });
  document.getElementById("profileLogout").addEventListener("click", async () => {
    const logoutButton = document.getElementById("profileLogout");
    logoutButton.disabled = true;
    profileStatus.textContent = "Sedang keluar...";
    try {
      try { localStorage.removeItem("site-google-profile"); } catch {}
      await window.logoutGoogle?.();
      profileStatus.textContent = "";
      closeProfile();
    } catch (error) {
      console.error("Logout gagal:", error);
      profileStatus.textContent = "Logout gagal. Coba lagi.";
    } finally {
      logoutButton.disabled = false;
    }
  });
  window.addEventListener("site-auth-state-change", renderProfile);


  if (requestedClipIndex >= 0) list.scrollTop = requestedClipIndex * list.clientHeight;

  // Tugas: Kelola penyimpanan lokal untuk suka dan simpan
  const readClipSet = (storageKey) => {
    try {
      const stored = JSON.parse(localStorage.getItem(storageKey) || "[]");
      return Array.isArray(stored) ? stored : [];
    } catch {
      return [];
    }
  };
  const userClipStorageKey = (storageKey) => {
    const uid = window.siteCurrentUser?.uid;
    return uid ? `${storageKey}:${uid}` : null;
  };
  let likedClipKeys = [];
  let isSignedIn = false;
  let likeLoadVersion = 0;
  let pendingLikeTimer = null;
  const pendingLikeChanges = new Map();
  let savedClipKeys = readClipSet("site-saved-videos");
  const likeButton = document.getElementById("videoLikeButton");
  const saveButton = document.getElementById("videoSaveButton");
  const commentButton = document.getElementById("videoCommentLink");
  const uploaderButton = document.getElementById("videoUploaderButton");
  const videoActions = feed.querySelector(".video-actions");
  const videoActionStatus = document.getElementById("videoActionStatus");
  let activeClipIndex = requestedClipIndex >= 0 ? requestedClipIndex : 0;
  let activeClipScope = clips;
  window.playInitialVideo = () => {
    const firstVideo = clips[activeClipIndex]?.video;
    if (!firstVideo) return;
    firstVideo.muted = false;
    firstVideo.playsInline = true;
    firstVideo.play().catch(() => {});
  };
  let actionPositionFrame = 0;
  const positionVideoActions = () => {
    const clip = clips[activeClipIndex];
    if (!clip || !videoActions) return;
    if (videoActions.parentElement !== clip.item) clip.item.append(videoActions);
    videoActions.classList.remove("is-attached");
    videoActions.style.removeProperty("left");
    videoActions.style.removeProperty("right");
    videoActions.style.removeProperty("top");
    videoActions.style.removeProperty("bottom");

    const volumeControl = clip.item.querySelector(".shorts-volume-control");
    if (volumeControl) {
      volumeControl.style.removeProperty("right");
      volumeControl.style.removeProperty("bottom");
    }
  };
  const updateVideoActions = () => {
    const clip = clips[activeClipIndex];
    if (!clip) return;
    positionVideoActions();
    if (clip.uploader) {
      uploaderButton.hidden = false;
      uploaderButton.textContent = "";
      uploaderButton.setAttribute("aria-label", `Profil ${clip.uploader.name}`);
      uploaderButton.title = clip.uploader.name;
      uploaderButton.replaceChildren();
      if (clip.uploader.photoUrl) {
        const image = document.createElement("img");
        image.src = clip.uploader.photoUrl;
        image.alt = "";
        image.referrerPolicy = "no-referrer";
        uploaderButton.append(image);
      } else {
        uploaderButton.textContent = clip.uploader.name.trim().charAt(0).toUpperCase() || "U";
      }
      uploaderButton.onclick = () => window.openPublicProfile?.(clip.uploader);
    } else {
      uploaderButton.hidden = true;
      uploaderButton.onclick = null;
    }
    const isLiked = likedClipKeys.includes(clip.key);
    const isSaved = savedClipKeys.includes(clip.key);
    likeButton.setAttribute("aria-pressed", String(isLiked));
    likeButton.classList.toggle("is-active", isLiked);
    saveButton.setAttribute("aria-pressed", String(isSaved));
    saveButton.classList.toggle("is-active", isSaved);
  };
  const syncLikeAccess = async (signedIn) => {
    const requestVersion = ++likeLoadVersion;
    const user = window.siteCurrentUser;
    isSignedIn = signedIn === true && Boolean(user);
    likeButton.disabled = !isSignedIn;
    likeButton.title = isSignedIn ? "Suka video" : "Login untuk menyukai video";
    saveButton.disabled = !isSignedIn;
    saveButton.title = isSignedIn ? "Simpan video" : "Login untuk menyimpan video";
    commentButton.disabled = !isSignedIn;
    commentButton.title = isSignedIn ? "Komentar video" : "Login untuk berkomentar";
    if (!isSignedIn) {
      likedClipKeys = [];
      videoActionStatus.textContent = "";
      updateVideoActions();
      return;
    }

    likeButton.disabled = true;
    videoActionStatus.textContent = "Memuat daftar suka...";
    try {
      const legacyStorageKey = userClipStorageKey("site-liked-videos");
      const legacyKeys = legacyStorageKey ? readClipSet(legacyStorageKey) : [];
      const legacyRecords = legacyKeys.map((legacyKey) => {
        const clip = clips.find(({ key }) => key === legacyKey || key.replace(/^frontend\//, "") === legacyKey);
        const videoSrc = clip?.video.dataset.videoSrc || clip?.sources[0]?.dataset.src || "";
        if (!clip || !videoSrc) return null;
        return {
          legacyKey,
          video_key: clip.key,
          video_src: videoSrc,
          poster_src: clip.video.dataset.posterSrc || "",
          collection_name: clip.collectionName,
          credit: clip.item.querySelector(".shorts-credit")?.textContent.trim() || ""
        };
      }).filter(Boolean);

      if (legacyRecords.length > 0) {
        await window.likedVideosApi.upsertMany(legacyRecords, user);
        const migratedKeys = new Set(legacyRecords.map(({ legacyKey }) => legacyKey));
        const remainingKeys = legacyKeys.filter((key) => !migratedKeys.has(key));
        try {
          if (remainingKeys.length > 0) localStorage.setItem(legacyStorageKey, JSON.stringify(remainingKeys));
          else localStorage.removeItem(legacyStorageKey);
        } catch (error) {
          console.warn("Data suka lama berhasil disalin, tetapi penyimpanan lokal tidak dapat dibersihkan:", error);
        }
        if (remainingKeys.length > 0) {
          console.warn("Sebagian video suka lama tidak ditemukan dan belum dapat dipindahkan:", remainingKeys);
        }
      }

      const likedVideos = await window.likedVideosApi.list(user);
      if (requestVersion !== likeLoadVersion || window.siteCurrentUser?.uid !== user.uid) return;
      likedClipKeys = likedVideos.map(({ video_key }) => video_key);
      videoActionStatus.textContent = "";
      updateVideoActions();
    } catch (error) {
      console.error("Gagal memuat video yang disukai dari Supabase:", error);
      if (requestVersion === likeLoadVersion && window.siteCurrentUser?.uid === user.uid) {
        likedClipKeys = [];
        videoActionStatus.textContent = error instanceof Error ? error.message : "Gagal memuat suka dari Supabase.";
        updateVideoActions();
      }
    } finally {
      if (requestVersion === likeLoadVersion && window.siteCurrentUser?.uid === user.uid) {
        likeButton.disabled = false;
      }
    }
  };
  window.addEventListener("site-auth-state-change", (event) => {
    syncLikeAccess(event.detail?.signedIn);
  });
  if (typeof window.userSignedIn === "boolean") syncLikeAccess(window.userSignedIn);
  const persistClipSet = (storageKey, values) => {
    try { localStorage.setItem(storageKey, JSON.stringify(values)); } catch {}
  };
  likeButton.addEventListener("click", async () => {
    if (!isSignedIn) return;
    const clip = clips[activeClipIndex];
    const user = window.siteCurrentUser;
    if (!clip || !user) return;

    const shouldBeLiked = !likedClipKeys.includes(clip.key);
    likedClipKeys = shouldBeLiked
      ? [...likedClipKeys, clip.key]
      : likedClipKeys.filter((key) => key !== clip.key);
    updateVideoActions();

    pendingLikeChanges.set(clip.key, {
      liked: shouldBeLiked,
      record: shouldBeLiked ? {
        video_key: clip.key,
        video_src: clip.video.dataset.videoSrc || clip.sources[0]?.dataset.src || "",
        poster_src: clip.video.dataset.posterSrc || "",
        collection_name: clip.collectionName,
        credit: clip.item.querySelector(".shorts-credit")?.textContent.trim() || ""
      } : null
    });

    if (pendingLikeTimer) clearTimeout(pendingLikeTimer);
    videoActionStatus.textContent = "Menyimpan perubahan...";

    pendingLikeTimer = setTimeout(async () => {
      pendingLikeTimer = null;
      const changes = Array.from(pendingLikeChanges.entries());
      pendingLikeChanges.clear();
      try {
        const likedRecords = changes
          .filter(([, change]) => change.liked)
          .map(([, change]) => change.record);
        const removeKeys = changes
          .filter(([, change]) => !change.liked)
          .map(([videoKey]) => videoKey);

        await Promise.all([
          likedRecords.length > 0
            ? window.likedVideosApi.upsertMany(likedRecords, user)
            : Promise.resolve(),
          ...removeKeys.map((videoKey) => window.likedVideosApi.remove(videoKey, user))
        ]);
        videoActionStatus.textContent = "";
      } catch (error) {
        console.error("Gagal menyimpan perubahan suka di Supabase:", error);
        videoActionStatus.textContent = error instanceof Error ? error.message : "Gagal menyimpan perubahan ke Supabase.";
      }
    }, 600);
  });
  saveButton.addEventListener("click", () => {
    if (!isSignedIn) return;
    const key = clips[activeClipIndex]?.key;
    if (!key) return;
    savedClipKeys = savedClipKeys.includes(key)
      ? savedClipKeys.filter((savedKey) => savedKey !== key)
      : [...savedClipKeys, key];
    persistClipSet("site-saved-videos", savedClipKeys);
    updateVideoActions();
  });
  const commentsOverlay = document.getElementById("commentsOverlay");
  const commentsList = document.getElementById("commentsList");
  const commentsStatus = document.getElementById("commentsStatus");
  const commentsRetry = document.getElementById("commentsRetry");
  const commentForm = document.getElementById("commentForm");
  const commentInput = document.getElementById("commentInput");
  const commentSubmit = commentForm.querySelector('button[type="submit"]');
  const commentLoginPrompt = document.getElementById("commentLoginPrompt");
  let commentsRequestId = 0;
  let commentsClip = null;
  let commentsAnimationId = 0;
  let commentsCloseTimer = null;
  const commentsAnimationDuration = window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ? 0
    : 240;

  const updateCommentComposer = () => {
    const signedIn = Boolean(window.siteCurrentUser);
    commentForm.hidden = !signedIn;
    commentLoginPrompt.hidden = signedIn;
  };
  const formatCommentDate = (value) => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return new Intl.DateTimeFormat("id-ID", {
      dateStyle: "medium",
      timeStyle: "short"
    }).format(date);
  };
  const renderComments = (records) => {
    commentsList.replaceChildren();
    if (records.length === 0) {
      const emptyState = document.createElement("p");
      emptyState.className = "comments-empty";
      emptyState.textContent = "Belum ada komentar. Jadilah yang pertama!";
      commentsList.append(emptyState);
      return;
    }

    records.slice().reverse().forEach((record) => {
      const item = document.createElement("article");
      item.className = "comment-item";
      const avatar = document.createElement("span");
      avatar.className = "comment-avatar";
      avatar.setAttribute("aria-hidden", "true");
      avatar.textContent = (record.author_name || "P").trim().charAt(0).toUpperCase() || "P";

      const content = document.createElement("div");
      content.className = "comment-content";
      const metadata = document.createElement("div");
      metadata.className = "comment-metadata";
      const author = document.createElement("strong");
      author.textContent = record.author_name || "Pengunjung";
      const date = document.createElement("time");
      date.textContent = formatCommentDate(record.created_at);
      if (record.created_at) date.dateTime = record.created_at;
      const message = document.createElement("p");
      message.textContent = record.content || "";
      metadata.append(author, date);
      content.append(metadata, message);
      item.append(avatar, content);
      commentsList.append(item);
    });
  };
  const loadComments = async (clip) => {
    const requestId = ++commentsRequestId;
    commentsStatus.textContent = "Memuat komentar...";
    commentsRetry.hidden = true;
    commentsList.replaceChildren();
    try {
      const records = await window.videoCommentsApi.list(clip.key);
      if (requestId !== commentsRequestId) return;
      renderComments(records);
      commentsStatus.textContent = "";
    } catch (error) {
      console.error("Gagal memuat komentar dari Supabase:", error);
      if (requestId !== commentsRequestId) return;
      commentsStatus.textContent = error instanceof Error ? error.message : "Komentar gagal dimuat.";
      commentsRetry.hidden = false;
    }
  };
  const closeComments = () => {
    if (commentsOverlay.hidden) return;
    commentsOverlay.classList.remove("is-open");
    commentsRequestId += 1;
    const animationId = ++commentsAnimationId;
    window.clearTimeout(commentsCloseTimer);
    commentsCloseTimer = window.setTimeout(() => {
      if (animationId !== commentsAnimationId) return;
      commentsOverlay.hidden = true;
      commentsClip = null;
      commentButton.focus({ preventScroll: true });
    }, commentsAnimationDuration);
  };
  const openComments = () => {
    if (!isSignedIn) return;
    if (!commentsOverlay.hidden) return;
    commentsClip = clips[activeClipIndex];
    if (!commentsClip) return;
    const animationId = ++commentsAnimationId;
    window.clearTimeout(commentsCloseTimer);
    commentsOverlay.classList.remove("is-open");
    commentsOverlay.hidden = false;
    requestAnimationFrame(() => {
      if (animationId === commentsAnimationId && !commentsOverlay.hidden) {
        commentsOverlay.classList.add("is-open");
      }
    });
    document.getElementById("commentsVideoTitle").textContent = commentsClip.collectionName;
    updateCommentComposer();
    loadComments(commentsClip);
    (window.siteCurrentUser ? commentInput : document.getElementById("commentLoginButton")).focus();
  };
  commentButton.addEventListener("click", openComments);
  document.getElementById("commentsClose").addEventListener("click", closeComments);
  commentsOverlay.addEventListener("click", (event) => {
    if (event.target === commentsOverlay) closeComments();
  });
  commentsRetry.addEventListener("click", () => {
    if (commentsClip) loadComments(commentsClip);
  });
  document.getElementById("commentLoginButton").addEventListener("click", () => {
    window.loginGoogle?.();
  });
  commentInput.addEventListener("input", () => {
    document.getElementById("commentCharacterCount").textContent = `${commentInput.value.length}/1000`;
  });
  commentForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const content = commentInput.value.trim();
    const user = window.siteCurrentUser;
    if (!commentsClip || !user || content.length === 0 || content.length > 1000) return;

    commentSubmit.disabled = true;
    commentInput.disabled = true;
    commentsStatus.textContent = "Mengirim komentar...";
    try {
      await window.videoCommentsApi.create(commentsClip.key, content, user);
      commentInput.value = "";
      document.getElementById("commentCharacterCount").textContent = "0/1000";
      await loadComments(commentsClip);
      if (window.siteCurrentUser?.uid === user.uid) commentsStatus.textContent = "Komentar berhasil dikirim.";
    } catch (error) {
      console.error("Gagal menyimpan komentar ke Supabase:", error);
      commentsStatus.textContent = error instanceof Error ? error.message : "Komentar gagal dikirim.";
    } finally {
      commentSubmit.disabled = false;
      commentInput.disabled = false;
    }
  });
  window.addEventListener("site-auth-state-change", updateCommentComposer);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !commentsOverlay.hidden) closeComments();
  });
  updateCommentComposer();
  updateVideoActions();

  // ==========================================
  // SIDEBAR DAN NAVIGASI MOBILE
  // ==========================================
  const sidebar = feed.querySelector(".video-sidebar");
  const sidebarLinks = [...sidebar.querySelectorAll(".video-side-link")];
  const mobileSearchTrigger = sidebar.querySelector("[data-mobile-search-open]");
  const searchBar = document.getElementById("videoSearchForm");
  const mobileNavToggle = document.getElementById("mobileNavToggle");
  const mobileNavMedia = window.matchMedia("(max-width: 767px)");
  const setMobileSidebarOpen = (open) => {
    const shouldOpen = mobileNavMedia.matches && open;
    sidebar.classList.toggle("is-open", shouldOpen);
    feed.classList.toggle("mobile-nav-open", shouldOpen);
    sidebar.setAttribute("aria-hidden", String(mobileNavMedia.matches && !shouldOpen));
    sidebar.inert = mobileNavMedia.matches && !shouldOpen;
    mobileNavToggle.setAttribute("aria-expanded", String(shouldOpen));
    mobileNavToggle.setAttribute("aria-label", shouldOpen ? "Tutup menu" : "Buka menu");
  };
  mobileNavToggle.disabled = !mobileNavMedia.matches;
  setMobileSidebarOpen(false);
  mobileNavToggle.addEventListener("click", () => {
    setMobileSidebarOpen(!sidebar.classList.contains("is-open"));
  });
  mobileNavMedia.addEventListener("change", () => {
    mobileNavToggle.disabled = !mobileNavMedia.matches;
    searchBar.classList.remove("is-mobile-open");
    setMobileSidebarOpen(false);
  });
  document.addEventListener("click", (event) => {
    if (!mobileNavMedia.matches || !sidebar.classList.contains("is-open")) return;
    if (!sidebar.contains(event.target) && !mobileNavToggle.contains(event.target)) setMobileSidebarOpen(false);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      searchBar.classList.remove("is-mobile-open");
      setMobileSidebarOpen(false);
    }
  });
  const setActiveNav = (activeLink) => {
    sidebarLinks.forEach((link) => link.classList.toggle("is-active", link === activeLink));
  };
  const setSearchSidebarMode = (enabled) => {
    const homeLink = sidebar.querySelector("[data-feed-home]");
    sidebar.classList.toggle("is-search-mode", enabled);
    homeLink.querySelector(".video-side-icon").textContent = enabled ? "←" : "⌂";
    homeLink.lastElementChild.textContent = enabled ? "Kembali ke halaman utama" : "For You";
  };
  mobileSearchTrigger?.addEventListener("click", () => {
    setMobileSidebarOpen(false);
    if (mobileNavMedia.matches) {
      const playingVideo = clips.find(({ video }) => !video.paused)?.video;
      if (playingVideo) videoToResumeAfterSearch = playingVideo;
      clips.forEach(({ video }) => video.pause());
      searchBar.classList.add("is-mobile-open");
      window.setTimeout(() => categorySearch.focus(), 80);
    }
  });

  // ==========================================
  // VERIFIKASI KEAMANAN
  // ==========================================
  const searchForm = feed.querySelector("#videoSearchForm");
  const categorySearch = feed.querySelector("#videoCategorySearch");
  const searchResultsPage = feed.querySelector("#searchResultsPage");
  const searchResultsTitle = feed.querySelector("#searchResultsTitle");
  const searchResultsStatus = feed.querySelector("#searchResultsStatus");
  const searchResultsGrid = feed.querySelector("#searchResultsGrid");
  const searchResultsBack = feed.querySelector("#searchResultsBack");
  const searchClearButton = feed.querySelector("#videoSearchClear");
  const searchFilterTabs = [...feed.querySelectorAll("[data-search-filter]")];
  const humanCheckOverlay = feed.querySelector("#humanCheckOverlay");
  const humanCheckWidget = feed.querySelector("#humanCheckWidget");
  const humanCheckStatus = feed.querySelector("#humanCheckStatus");
  const humanCheckCancel = feed.querySelector("#humanCheckCancel");
  let humanCheckWidgetId = null;
  let turnstileScriptPromise = null;
  let humanCheckAttemptId = 0;
  let humanCheckApproved = false;
  let videoToResumeAfterSearch = null;
  const setHumanCheckStatus = (message, isError = false) => {
    humanCheckStatus.textContent = message;
    humanCheckStatus.classList.toggle("is-error", isError);
  };
  const loadTurnstile = () => {
    if (window.turnstile) return Promise.resolve(window.turnstile);
    if (!turnstileScriptPromise) {
      turnstileScriptPromise = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
        script.async = true;
        script.defer = true;
        script.addEventListener("load", () => {
          if (window.turnstile) resolve(window.turnstile);
          else reject(new Error("Cloudflare Turnstile gagal dimuat."));
        }, { once: true });
        script.addEventListener("error", () => reject(new Error("Cloudflare Turnstile tidak dapat dijangkau.")), { once: true });
        document.head.append(script);
      }).catch((error) => {
        turnstileScriptPromise = null;
        throw error;
      });
    }
    return turnstileScriptPromise;
  };
  const closeHumanCheck = () => {
    humanCheckAttemptId += 1;
    humanCheckOverlay.hidden = true;
    humanCheckApproved = false;
    if (searchResultsPage.hidden) videoToResumeAfterSearch = null;
    setHumanCheckStatus("");
    if (window.turnstile && humanCheckWidgetId !== null) {
      window.turnstile.reset(humanCheckWidgetId);
    }
    categorySearch.focus();
  };
  const verifyHumanCheck = async (token, attemptId) => {
    if (humanCheckOverlay.hidden || attemptId !== humanCheckAttemptId) return;
    setHumanCheckStatus("Memverifikasi dengan Cloudflare…");
    try {
      await window.userVideosApi.verifyTurnstile(token);
      if (humanCheckOverlay.hidden || attemptId !== humanCheckAttemptId) return;
      humanCheckOverlay.hidden = true;
      humanCheckApproved = true;
      searchForm.requestSubmit();
    } catch (error) {
      if (humanCheckOverlay.hidden || attemptId !== humanCheckAttemptId) return;
      const message = error instanceof Error
        ? error.message
        : "Verifikasi Cloudflare gagal. Coba lagi.";
      setHumanCheckStatus(message, true);
      if (window.turnstile && humanCheckWidgetId !== null) {
        window.turnstile.reset(humanCheckWidgetId);
      }
    }
  };
  const openHumanCheck = async () => {
    const attemptId = ++humanCheckAttemptId;
    humanCheckOverlay.hidden = false;
    setHumanCheckStatus("Memuat verifikasi Cloudflare…");
    const siteKey = typeof window.apiConfig?.turnstileSiteKey === "string"
      ? window.apiConfig.turnstileSiteKey.trim()
      : "";
    if (!siteKey) {
      setHumanCheckStatus("Site Key Cloudflare Turnstile belum diatur.", true);
      humanCheckCancel.focus();
      return;
    }
    try {
      const turnstile = await loadTurnstile();
      if (humanCheckOverlay.hidden || attemptId !== humanCheckAttemptId) return;
      if (humanCheckWidgetId !== null) {
        turnstile.reset(humanCheckWidgetId);
      } else {
        humanCheckWidgetId = turnstile.render(humanCheckWidget, {
          sitekey: siteKey,
          theme: "dark",
          size: "normal",
          appearance: "always",
          action: "open-hentai",
          callback: (token) => verifyHumanCheck(token, humanCheckAttemptId),
          "expired-callback": () => {
            setHumanCheckStatus("Verifikasi kedaluwarsa. Centang lagi untuk melanjutkan.", true);
          },
          "error-callback": () => {
            setHumanCheckStatus("Cloudflare gagal memverifikasi. Coba centang lagi.", true);
          }
        });
      }
      humanCheckCancel.focus();
    } catch (error) {
      if (humanCheckOverlay.hidden || attemptId !== humanCheckAttemptId) return;
      const message = error instanceof Error
        ? error.message
        : "Cloudflare Turnstile gagal dimuat.";
      setHumanCheckStatus(message, true);
      humanCheckCancel.focus();
    }
  };
  humanCheckCancel.addEventListener("click", closeHumanCheck);

  // ==========================================
  // PENCARIAN DAN HASIL VIDEO
  // ==========================================
  const searchSuggestions = feed.querySelector("#searchSuggestions");
  const normalizeSearchText = (text) => text.trim().toLocaleLowerCase().replace(/\s+/g, " ");
  const editDistance = (first, second) => {
    let previousRow = Array.from({ length: second.length + 1 }, (_, index) => index);
    for (let row = 1; row <= first.length; row++) {
      const currentRow = [row];
      for (let column = 1; column <= second.length; column++) {
        currentRow[column] = Math.min(
          currentRow[column - 1] + 1,
          previousRow[column] + 1,
          previousRow[column - 1] + (first[row - 1] === second[column - 1] ? 0 : 1)
        );
      }
      previousRow = currentRow;
    }
    return previousRow[second.length];
  };
  const matchesSearchWord = (queryWord, idWord) => {
    if (idWord.includes(queryWord)) return true;

    const allowedDistance = Math.max(queryWord.length, idWord.length) >= 6 ? 2 : 1;
    if (editDistance(queryWord, idWord) <= allowedDistance) return true;
    const shortestPrefixLength = Math.max(1, queryWord.length - allowedDistance);
    const longestPrefixLength = Math.min(idWord.length, queryWord.length + allowedDistance);
    for (let length = shortestPrefixLength; length <= longestPrefixLength; length++) {
      if (editDistance(queryWord, idWord.slice(0, length)) <= allowedDistance) return true;
    }
    return false;
  };
  const searchScore = (fields, query) => {
    if (!fields.length || !query) return 0;
    const [title = "", collectionId = "", creator = "", hashtags = "", key = ""] =
      fields.map(normalizeSearchText);
    const queryWords = [...new Set(query.split(/[\s/\\._:#?&=+\-]+/).filter(Boolean))];
    if (!queryWords.length) return 0;

    const titleWords = title.split(/[\s/\\._:#?&=+\-]+/).filter(Boolean);
    let score = 0;

    if (title === query) score += 100;
    else if (title.startsWith(query)) score += 70;
    else if (title.includes(query)) score += 55;

    let matchedTitleWords = 0;
    queryWords.forEach((word) => {
      if (titleWords.includes(word)) {
        matchedTitleWords += 1;
        score += 22;
      } else if (titleWords.some((titleWord) => titleWord.startsWith(word))) {
        score += 14;
      } else if (title.includes(word)) {
        score += 8;
      }
    });

    if (matchedTitleWords === 0 && !title.includes(query)) {
      const creatorWords = creator.split(/[\s/\\._:#?&=+\-]+/).filter(Boolean);
      const hashtagWords = hashtags.split(/[\s/\\._:#?&=+\-]+/).filter(Boolean);
      const idWords = collectionId.split(/[\s/\\._:#?&=+\-]+/).filter(Boolean);
      queryWords.forEach((word) => {
        if (creator === word || creatorWords.includes(word)) score += 18;
        else if (creator.includes(word)) score += 10;
        if (hashtagWords.includes(word) || hashtags.includes(word)) score += 16;
        if (collectionId === word || idWords.includes(word) || collectionId.includes(word)) score += 12;
        if (key.toLowerCase().includes(word)) score += 4;
      });
    }

    if (title && matchedTitleWords === queryWords.length) score += 25;
    return score;
  };
  const searchHistoryStorageKey = "site-search-history";
  const maxSearchHistoryEntries = 5;
  const getSearchHistory = () => {
    try {
      const history = JSON.parse(localStorage.getItem(searchHistoryStorageKey) || "[]");
      if (!Array.isArray(history)) return [];
      const entries = history
        .filter((entry) => typeof entry === "string" && entry.trim())
        .slice(0, maxSearchHistoryEntries);
      if (entries.length !== history.length) {
        try {
          localStorage.setItem(searchHistoryStorageKey, JSON.stringify(entries));
        } catch {}
      }
      return entries;
    } catch {
      return [];
    }
  };
  const saveSearchHistory = (query) => {
    const entry = query.trim().replace(/\s+/g, " ");
    const history = getSearchHistory().filter((previous) =>
      normalizeSearchText(previous) !== normalizeSearchText(entry)
    );
    try {
      localStorage.setItem(searchHistoryStorageKey, JSON.stringify([entry, ...history].slice(0, maxSearchHistoryEntries)));
    } catch {}
  };
  let activeSuggestionIndex = -1;
  const hideSearchSuggestions = () => {
    searchSuggestions.hidden = true;
    activeSuggestionIndex = -1;
    categorySearch.setAttribute("aria-expanded", "false");
    categorySearch.removeAttribute("aria-activedescendant");
  };
  const renderSearchSuggestions = () => {
    const query = normalizeSearchText(categorySearch.value);
    const history = getSearchHistory();
    const historySet = new Set(history.map(normalizeSearchText));
    const contentSuggestions = clips.flatMap((clip) =>
      [clip.collectionName, clip.credit, clip.collectionId]
        .map(normalizeSearchText)
        .filter(Boolean)
    );
    const suggestions = [...new Set(query
      ? [...history, ...contentSuggestions]
      : history
    )]
      .filter((entry) => !query || searchScore([entry], query) > 0)
      .slice(0, 8);
    searchSuggestions.replaceChildren();
    activeSuggestionIndex = -1;
    categorySearch.removeAttribute("aria-activedescendant");
    searchClearButton.hidden = !categorySearch.value;

    if (history.length) {
      const historyHeader = document.createElement("div");
      historyHeader.className = "search-history-header";

      const historyLabel = document.createElement("span");
      historyLabel.textContent = "Riwayat pencarian";
      const clearHistory = document.createElement("button");
      clearHistory.type = "button";
      clearHistory.className = "search-history-clear";
      clearHistory.dataset.clearSearchHistory = "true";
      clearHistory.textContent = "Hapus semua";

      historyHeader.append(historyLabel, clearHistory);
      searchSuggestions.append(historyHeader);
    }

    suggestions.forEach((entry, index) => {
      const isHistoryEntry = historySet.has(normalizeSearchText(entry));
      const row = document.createElement("div");
      row.className = "search-suggestion-row";
      row.setAttribute("role", "group");

      const option = document.createElement("button");
      option.className = "search-suggestion";
      option.type = "button";
      option.id = `searchSuggestion${index}`;
      option.dataset.searchQuery = entry;
      option.setAttribute("role", "option");
      option.setAttribute("aria-selected", "false");

      const previousSearch = document.createElement("span");
      previousSearch.textContent = entry;
      option.append(previousSearch);

      row.append(option);
      if (isHistoryEntry) {
        const removeButton = document.createElement("button");
        removeButton.className = "search-suggestion-remove";
        removeButton.type = "button";
        removeButton.dataset.removeSearchQuery = entry;
        removeButton.setAttribute("aria-label", `Hapus "${entry}" dari riwayat pencarian`);
        removeButton.textContent = "×";
        row.append(removeButton);
      }
      searchSuggestions.append(row);
    });

    searchSuggestions.hidden = suggestions.length === 0;
    categorySearch.setAttribute("aria-expanded", String(suggestions.length > 0));
  };
  const selectSearchSuggestion = (index) => {
    const options = [...searchSuggestions.querySelectorAll('[role="option"]')];
    const option = options[index];
    if (!option) return;
    categorySearch.value = option.dataset.searchQuery;
    hideSearchSuggestions();
    searchForm.requestSubmit();
  };
  const setActiveSuggestion = (index) => {
    const options = [...searchSuggestions.querySelectorAll('[role="option"]')];
    if (!options.length) return;
    activeSuggestionIndex = (index + options.length) % options.length;
    options.forEach((option, optionIndex) => {
      const isActive = optionIndex === activeSuggestionIndex;
      option.setAttribute("aria-selected", String(isActive));
      if (isActive) {
        categorySearch.setAttribute("aria-activedescendant", option.id);
        option.scrollIntoView({ block: "nearest" });
      }
    });
  };
  categorySearch.addEventListener("focus", renderSearchSuggestions);
  categorySearch.addEventListener("input", () => {
    searchClearButton.hidden = !categorySearch.value;
    renderSearchSuggestions();
  });
  categorySearch.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (searchSuggestions.hidden) renderSearchSuggestions();
      const options = searchSuggestions.querySelectorAll('[role="option"]');
      if (!options.length) return;
      event.preventDefault();
      const nextIndex = event.key === "ArrowDown"
        ? activeSuggestionIndex + 1
        : (activeSuggestionIndex < 0 ? options.length - 1 : activeSuggestionIndex - 1);
      setActiveSuggestion(nextIndex);
    } else if (event.key === "Enter" && activeSuggestionIndex >= 0) {
      event.preventDefault();
      selectSearchSuggestion(activeSuggestionIndex);
    } else if (event.key === "Escape" && !searchSuggestions.hidden) {
      event.preventDefault();
      hideSearchSuggestions();
    }
  });
  searchSuggestions.addEventListener("mousedown", (event) => event.preventDefault());
  searchSuggestions.addEventListener("click", (event) => {
    if (event.target.closest("[data-clear-search-history]")) {
      try {
        localStorage.removeItem(searchHistoryStorageKey);
      } catch {}
      renderSearchSuggestions();
      return;
    }

    const removeButton = event.target.closest("[data-remove-search-query]");
    if (removeButton) {
      const removedQuery = removeButton.dataset.removeSearchQuery;
      const history = getSearchHistory().filter((entry) =>
        normalizeSearchText(entry) !== normalizeSearchText(removedQuery)
      );
      try {
        localStorage.setItem(searchHistoryStorageKey, JSON.stringify(history));
      } catch {}
      renderSearchSuggestions();
      return;
    }

    const option = event.target.closest("[data-search-query]");
    if (!option) return;
    categorySearch.value = option.dataset.searchQuery;
    hideSearchSuggestions();
    searchForm.requestSubmit();
  });
  document.addEventListener("pointerdown", (event) => {
    if (!searchForm.contains(event.target)) hideSearchSuggestions();
  });
  const searchThumbnailTargets = new WeakMap();
  const createSearchThumbnailImage = (src) => {
    const image = document.createElement("img");
    image.alt = "";
    image.loading = "lazy";
    image.addEventListener("load", () => {
      if (image.naturalWidth > 0 && image.naturalHeight > 0) {
        image.style.aspectRatio = `${image.naturalWidth} / ${image.naturalHeight}`;
      }
    }, { once: true });
    image.src = src;
    return image;
  };
  const createClipThumbnailPreview = (clip) => {
    if (clip.thumbnailPreview) return clip.thumbnailPreview;
    const source = clip.video.dataset.videoSrc ||
      clip.sources.find((element) => element.dataset.src)?.dataset.src ||
      clip.video.currentSrc ||
      clip.video.src;
    if (!source) return null;

    const preview = document.createElement("video");
    preview.className = "search-result-thumbnail";
    preview.muted = true;
    preview.controls = false;
    preview.playsInline = true;
    preview.preload = "metadata";
    preview.tabIndex = -1;
    preview.setAttribute("aria-hidden", "true");
    preview.addEventListener("loadedmetadata", () => {
      if (preview.videoWidth > 0 && preview.videoHeight > 0) {
        preview.style.aspectRatio = `${preview.videoWidth} / ${preview.videoHeight}`;
      }
    }, { once: true });
    preview.src = source;
    preview.load();
    clip.thumbnailPreview = preview;
    return preview;
  };
  const searchThumbnailObserver = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      searchThumbnailObserver.unobserve(entry.target);
      const clip = searchThumbnailTargets.get(entry.target);
      const placeholder = entry.target.querySelector(".search-result-placeholder");
      if (!clip || !placeholder) return;
      const preview = createClipThumbnailPreview(clip);
      if (!preview) {
        removeFailedSearchResult(entry.target, clip);
        return;
      }
      if (preview.error) {
        removeFailedSearchResult(entry.target, clip);
        return;
      }
      preview.addEventListener("error", () => {
        removeFailedSearchResult(entry.target, clip);
      }, { once: true });
      const showPreview = () => {
        if (preview.readyState < 2 || !placeholder.isConnected) return;
        preview.pause();
        placeholder.replaceWith(preview);
      };
      if (preview.readyState >= 2) {
        showPreview();
      } else {
        preview.addEventListener("loadeddata", showPreview, { once: true });
      }
    });
  }, { rootMargin: "160px" });
  const updateSearchResultsStatus = () => {
    if (searchResultsPage.hidden) return;
    const resultCount = searchResultsGrid.querySelectorAll(".search-result-card, .search-result-embed-card").length;
    searchResultsStatus.textContent = resultCount
      ? `${resultCount} video ditemukan berdasarkan judul, hashtag, creator, atau ID.`
      : `Tidak ada video yang cocok dengan "${categorySearch.value.trim()}".`;
  };
  const removeFailedSearchResult = (card, clip) => {
    if (!card.isConnected) return;
    if (clip.key.startsWith("user-upload:")) {
      removeUploadedVideosFromPage([clip], { mediaFailed: true });
    } else {
      card.remove();
      updateSearchResultsStatus();
    }
  };
  const closeSearchResults = (resumeVideo) => {
    if (searchResultsPage.hidden) return;
    searchResultsPage.hidden = true;
    searchResultsGrid.querySelectorAll(".search-result-placeholder").forEach((placeholder) => {
      searchThumbnailObserver.unobserve(placeholder.closest(".search-result-card"));
    });
    clips.forEach((clip) => {
      if (!clip.thumbnailPreview) return;
      clip.thumbnailPreview.pause();
      clip.thumbnailPreview.removeAttribute("src");
      clip.thumbnailPreview.load();
      clip.thumbnailPreview = null;
    });
    searchResultsGrid.replaceChildren();
    const videoToResume = videoToResumeAfterSearch;
    videoToResumeAfterSearch = null;
    if (resumeVideo && videoToResume) {
      videoToResume.play().catch((error) => console.warn("Video gagal dilanjutkan:", error));
    }
  };
  let uploadedVideosLoadPromise = Promise.resolve();
  let searchRequestVersion = 0;
  const showSearchResults = async (event) => {
    event.preventDefault();
    const rawQuery = categorySearch.value.trim();
    const query = normalizeSearchText(rawQuery);
    if (!query) {
      categorySearch.focus();
      return;
    }
    const playingVideo = clips.find(({ video }) => !video.paused)?.video;
    if (playingVideo) videoToResumeAfterSearch = playingVideo;
    clips.forEach(({ video }) => video.pause());
    const requestVersion = ++searchRequestVersion;
    searchResultsTitle.textContent = `Hasil untuk "${rawQuery}"`;
    searchResultsStatus.textContent = "Mencari video...";
    searchResultsGrid.replaceChildren();
    searchResultsPage.hidden = false;
    if (mobileNavMedia.matches) searchBar.classList.remove("is-mobile-open");
    saveSearchHistory(categorySearch.value);
    hideSearchSuggestions();
    if (!uploadedVideosLoadInProgress && Date.now() - lastUploadedVideosLoadAt > 5000) {
      uploadedVideosLoadPromise = loadUploadedVideos({ silent: true });
    }
    await uploadedVideosLoadPromise;
    if (requestVersion !== searchRequestVersion) return;

    let databaseRecords = [];
    let databaseSearchError = "";
    try {
      databaseRecords = await window.userVideosApi.search(categorySearch.value.trim());
      if (requestVersion !== searchRequestVersion) return;
      if (!Array.isArray(databaseRecords)) throw new Error("Hasil pencarian dari server tidak valid.");
      databaseRecords.forEach(addUploadedVideo);
    } catch (error) {
      console.error("Gagal mencari video komunitas di database:", error);
      databaseSearchError = error instanceof Error ? error.message : "Video komunitas gagal dicari.";
    }

    let matches = clips
      .map((clip) => ({
        clip,
        score: searchScore([
          clip.collectionName,
          clip.collectionId,
          clip.credit,
          clip.hashtags,
          clip.key
        ], query)
      }))
      .filter(({ score }) => score > 0)
      .sort((first, second) => second.score - first.score)
      .map(({ clip }) => clip);
    const matchingEmbeds = embeddedVideos
      .map((embed) => {
        const isHentaiEmbed = normalizeSearchText(embed.collectionId) === "video hentai";
        const score = isHentaiEmbed && query !== "video hentai"
          ? 0
            : searchScore([embed.collectionName, embed.collectionId, embed.credit, "", embed.src], query);
        return { embed, score };
      })
      .filter(({ score }) => score > 0)
      .sort((first, second) => second.score - first.score)
      .map(({ embed }) => embed);
    const needsHumanCheck = [...matches, ...matchingEmbeds]
      .some(({ collectionId }) => collectionId === "video hentai");
    if (needsHumanCheck && !humanCheckApproved) {
      openHumanCheck();
      return;
    }
    humanCheckApproved = false;

    const resultCount = matches.length + matchingEmbeds.length;
    searchResultsTitle.textContent = `Hasil untuk "${categorySearch.value.trim()}"`;
    searchResultsStatus.textContent = databaseSearchError
      ? `Pencarian video komunitas gagal: ${databaseSearchError}. Hasil lokal tetap ditampilkan.`
      : resultCount
        ? `${resultCount} video ditemukan berdasarkan judul, hashtag, creator, atau ID.`
        : `Tidak ada video yang cocok dengan "${categorySearch.value.trim()}".`;
    searchResultsGrid.replaceChildren();

    matches.forEach((clip) => {
      const card = document.createElement("button");
      card.className = "search-result-card";
      card.dataset.searchKind = clip.credit ? "video creator" : "video";
      card.type = "button";
      card.dataset.clipKey = clip.key;
      card.setAttribute("aria-label", `Buka video ${clip.collectionName}`);
      const poster = clip.video.dataset.posterSrc;
      const preview = clip.thumbnailPreview;
      if (preview && preview.readyState >= 2) {
        preview.pause();
        card.append(preview);
      } else if (poster) {
        card.append(createSearchThumbnailImage(poster));
      } else {
        const placeholder = document.createElement("span");
        placeholder.className = "search-result-placeholder";
        placeholder.setAttribute("aria-hidden", "true");
        placeholder.textContent = "▶";
        card.append(placeholder);
        searchThumbnailTargets.set(card, clip);
      }

      const details = document.createElement("span");
      details.className = "search-result-details";
      const title = document.createElement("strong");
      title.textContent = clip.collectionName;
      const credit = document.createElement("span");
      credit.textContent = clip.item.querySelector(".shorts-credit")?.textContent.trim() || "Video";
      details.append(title, credit);
      card.append(details);
      card.addEventListener("click", () => {
        const selectedVideoWasPlaying = videoToResumeAfterSearch === clip.video;
        const matchingClipSet = new Set(matches);
        closeSearchResults(false);
        activeClipScope = matches;
        activeClipIndex = clips.indexOf(clip);
        setSearchSidebarMode(true);
        clips.forEach((searchClip) => {
          searchClip.item.hidden = !matchingClipSet.has(searchClip);
          if (!matchingClipSet.has(searchClip)) releaseClipMedia(searchClip);
        });
        setActiveNav(null);
        list.scrollTo({ top: clip.item.offsetTop, behavior: "auto" });
        if (selectedVideoWasPlaying) {
          clip.video.play().catch((error) => console.warn("Video gagal dilanjutkan:", error));
        }
      });
      searchResultsGrid.append(card);
    });

    matchingEmbeds.forEach((embed) => {
      const card = document.createElement("article");
      card.className = "search-result-embed-card";
      card.dataset.searchKind = embed.credit ? "video creator" : "video";
      const frame = document.createElement("iframe");
      frame.src = embed.src;
      frame.title = `Video ${embed.collectionName}`;
      frame.loading = "lazy";
      frame.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
      frame.allowFullscreen = true;
      card.append(frame);

      const details = document.createElement("div");
      details.className = "search-result-details";
      const title = document.createElement("strong");
      title.textContent = embed.collectionName;
      const credit = document.createElement("span");
      credit.textContent = embed.credit || "Video";
      details.append(title, credit);
      card.append(details);
      searchResultsGrid.append(card);
    });

    searchResultsPage.hidden = false;
    applySearchFilter("all");
    searchResultsGrid.querySelectorAll(".search-result-placeholder").forEach((placeholder) => {
      searchThumbnailObserver.observe(placeholder.closest(".search-result-card"));
    });
  };
  searchForm.addEventListener("submit", showSearchResults);
  searchForm.querySelector('button[type="submit"]')?.addEventListener("click", (event) => {
    event.preventDefault();
    if (categorySearch.value.trim()) searchForm.requestSubmit();
  });
  searchClearButton.addEventListener("click", () => {
    categorySearch.value = "";
    searchClearButton.hidden = true;
    hideSearchSuggestions();
    closeSearchResults(true);
    if (mobileNavMedia.matches) searchBar.classList.remove("is-mobile-open");
    categorySearch.focus();
  });
  const applySearchFilter = (filter) => {
    searchFilterTabs.forEach((tab) => {
      const isActive = tab.dataset.searchFilter === filter;
      tab.classList.toggle("is-active", isActive);
      tab.setAttribute("aria-pressed", String(isActive));
    });
    let visibleCount = 0;
    searchResultsGrid.querySelectorAll("[data-search-kind]").forEach((card) => {
      const kinds = card.dataset.searchKind?.split(/\s+/) || [];
      const isVisible = filter === "all" || kinds.includes(filter);
      card.hidden = !isVisible;
      if (isVisible) visibleCount += 1;
    });
    if (!searchResultsPage.hidden) {
      searchResultsStatus.textContent = visibleCount
        ? `${visibleCount} hasil pada filter "${searchFilterTabs.find((tab) => tab.dataset.searchFilter === filter)?.textContent.trim()}".`
        : `Tidak ada hasil pada filter ini untuk "${categorySearch.value.trim()}".`;
    }
  };
  searchFilterTabs.forEach((tab) => {
    tab.addEventListener("click", () => applySearchFilter(tab.dataset.searchFilter));
  });
  searchResultsBack.addEventListener("click", () => {
    closeSearchResults(true);
    categorySearch.focus();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (!humanCheckOverlay.hidden) closeHumanCheck();
    else closeSearchResults(true);
  });
  sidebar.querySelector("[data-feed-home]").addEventListener("click", (event) => {
    categorySearch.value = "";
    searchResultsPage.hidden = true;
    setSearchSidebarMode(false);
    setActiveNav(event.currentTarget);
    setMobileSidebarOpen(false);
    activeClipScope = clips;
    clips.forEach(({ item }) => { item.hidden = false; });
    updateClipPreloadWindow(activeClipIndex);
    list.scrollTo({ top: 0, behavior: "smooth" });
  });

  // ==========================================
  // PEMUATAN MEDIA CERDAS
  // ==========================================
  let preloadTimer = null;
  const attachClipMedia = (clip, preloadMode = "auto") => {
    const { video, sources = [] } = clip;
    let sourceChanged = false;
    video.preload = preloadMode;
    if (video.readyState < 2) {
      clip.item.classList.add("is-loading");
      clip.item.setAttribute("aria-busy", "true");
    }
    if (video.dataset.videoSrc && !video.hasAttribute("src")) {
      video.setAttribute("src", video.dataset.videoSrc);
      sourceChanged = true;
    }
    sources.forEach((source) => {
      if (source.dataset.src && !source.hasAttribute("src")) {
        source.setAttribute("src", source.dataset.src);
        sourceChanged = true;
      }
    });
    if (video.dataset.posterSrc && !video.poster) video.poster = video.dataset.posterSrc;
    if (sourceChanged) video.load();
  };
  const attachClipPoster = (clip) => {
    const { video } = clip;
    if (video.dataset.posterSrc && !video.poster) {
      video.poster = video.dataset.posterSrc;
    }
  };
  const releaseClipMedia = (clip) => {
    const { video, sources = [] } = clip;
    const hasAttachedMedia = video.hasAttribute("src") || sources.some((source) => source.hasAttribute("src"));
    if (video.dataset.posterSrc && !video.hasAttribute("poster")) {
      video.setAttribute("poster", video.dataset.posterSrc);
    }
    if (!hasAttachedMedia) return;
    video.pause();
    video.removeAttribute("src");
    sources.forEach((source) => source.removeAttribute("src"));
    video.preload = "none";
    video.load();
  };
  const updateClipPreloadWindow = (currentIndex) => {
    if (preloadTimer) clearTimeout(preloadTimer);
    const currentClip = clips[currentIndex];
    const scope = activeClipScope;
    const scopeIndex = scope.indexOf(currentClip);
    if (scopeIndex < 0) return;
    // Maksimal 10 poster: 4 sebelumnya, video aktif, dan 5 berikutnya.
    // Poster yang sudah lebih dari 5 posisi di belakang dilepas dari buffer.
    const preloadWindow = new Set(scope.slice(Math.max(0, scopeIndex - 4), scopeIndex + 6));
    clips.forEach((clip, index) => {
      if (!preloadWindow.has(clip)) releaseClipMedia(clip);
    });
    attachClipMedia(currentClip, "auto");
    const upcoming = [1, 2, 3, 4, 5]
      .map((distance) => ({ clip: scope[scopeIndex + distance], distance }))
      .filter(({ clip }) => Boolean(clip));
    let nextIndex = 0;
    const preloadUpcoming = () => {
      if (activeClipIndex !== currentIndex || activeClipScope !== scope || nextIndex >= upcoming.length) return;
      const { clip, distance } = upcoming[nextIndex++];
      if (distance <= 2) attachClipMedia(clip, "metadata");
      else attachClipPoster(clip);
      if (nextIndex < upcoming.length) preloadTimer = setTimeout(preloadUpcoming, distance <= 2 ? 350 : 900);
    };
    if (upcoming.length) preloadTimer = setTimeout(preloadUpcoming, 800);
  };
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      const clip = clips.find((candidate) => candidate.item === entry.target);
      if (!clip) return;
      if (entry.isIntersecting) attachClipMedia(clip, "auto");
      if (entry.isIntersecting && entry.intersectionRatio >= .7) {
        const previousClip = clips[activeClipIndex];
        if (previousClip && previousClip !== clip) {
          previousClip.video.pause();
          try { previousClip.video.currentTime = 0; } catch {}
        }
        activeClipIndex = clips.indexOf(clip);
        updateClipPreloadWindow(activeClipIndex);
        updateVideoActions();
        clips.forEach(({ video }) => { if (video !== clip.video) video.pause(); });
        clip.video.play().catch(() => {});
      } else {
        clip.video.pause();
      }
    });
  }, { root: list, threshold: [.2, .7] });
  clips.forEach(({ item }) => observer.observe(item));
  updateClipPreloadWindow(activeClipIndex);
  list.addEventListener("scroll", () => {
    if (actionPositionFrame) cancelAnimationFrame(actionPositionFrame);
    actionPositionFrame = requestAnimationFrame(positionVideoActions);
  }, { passive: true });
  window.addEventListener("resize", positionVideoActions);

  const uploadButton = feed.querySelector("[data-upload-open]");
  const uploadOverlay = document.getElementById("uploadOverlay");
  const uploadForm = document.getElementById("videoUploadForm");
  const uploadTitle = document.getElementById("uploadVideoTitle");
  const uploadCreator = document.getElementById("uploadVideoCreator");
  const uploadHashtags = document.getElementById("uploadVideoHashtags");
  const uploadFileInput = document.getElementById("uploadVideoFile");
  const uploadStatus = document.getElementById("uploadStatus");
  const uploadRetry = document.getElementById("uploadRetry");
  const uploadSubmit = document.getElementById("uploadSubmit");
  const uploadSubmitLabel = document.getElementById("uploadSubmitLabel");
  const uploadProgress = document.getElementById("uploadProgress");
  const uploadCancel = document.getElementById("uploadCancel");
  const uploadBackgroundTask = document.getElementById("uploadBackgroundTask");
  const uploadBackgroundOpen = document.getElementById("uploadBackgroundOpen");
  const uploadBackgroundStatus = document.getElementById("uploadBackgroundStatus");
  const uploadBackgroundProgress = document.getElementById("uploadBackgroundProgress");
  const uploadBackgroundCancel = document.getElementById("uploadBackgroundCancel");
  const uploadDropzone = document.getElementById("uploadDropzone");
  const uploadSelectedFile = document.getElementById("uploadSelectedFile");
  const uploadFileName = document.getElementById("uploadFileName");
  const uploadFileSize = document.getElementById("uploadFileSize");
  const uploadLoginPrompt = document.getElementById("uploadLoginPrompt");
  const uploadCompressionThreshold = 10 * 1024 * 1024;
  let uploadedVideosLoadError = "";
  let uploadResumeVideo = null;
  let uploadShouldResumeVideo = false;
  let uploadOperationController = null;
  let uploadInProgress = false;

  const createVideoThumbnail = (file) => new Promise((resolve) => {
    const video = document.createElement("video");
    const objectUrl = URL.createObjectURL(file);
    let settled = false;
    const finish = (blob = null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      cleanup();
      resolve(blob);
    };
    const timeoutId = window.setTimeout(() => finish(null), 8000);
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;
    video.src = objectUrl;
    const cleanup = () => URL.revokeObjectURL(objectUrl);
    video.addEventListener("loadeddata", () => {
      try {
        video.currentTime = Math.min(0.1, Math.max(0, (video.duration || 1) * 0.001));
      } catch {
        finish(null);
      }
    }, { once: true });
    video.addEventListener("seeked", () => {
      try {
        const width = 640;
        const height = Math.max(1, Math.round(width * video.videoHeight / video.videoWidth));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        canvas.getContext("2d")?.drawImage(video, 0, 0, width, height);
        canvas.toBlob((blob) => {
          finish(blob);
        }, "image/jpeg", 0.78);
      } catch {
        finish(null);
      }
    }, { once: true });
    video.addEventListener("error", () => {
      finish(null);
    }, { once: true });
  });

  const updateUploadAccess = () => {
    const signedIn = Boolean(window.siteCurrentUser);
    uploadForm.hidden = !signedIn;
    uploadLoginPrompt.hidden = signedIn;
  };
  const isValidUploadFile = (file) => Boolean(
    file &&
    file.size > 0 &&
    file.name.toLowerCase().endsWith(".mp4") &&
    (!file.type || file.type === "video/mp4")
  );
  const updateUploadSubmitState = () => {
    uploadSubmit.disabled = uploadInProgress ||
      !isValidUploadFile(uploadFileInput.files?.[0]) ||
      !uploadTitle.value.trim() ||
      uploadTitle.value.trim().length > 120 ||
      uploadCreator.value.trim().length > 600 ||
      uploadHashtags.value.trim().length > 300;
  };
  const getUploadFileError = (file) => {
    if (!file) return "";
    if (file.size === 0) return "File ini kosong. Pilih video lain.";
    if (!file.name.toLowerCase().endsWith(".mp4")) return "Pilih file dengan format MP4.";
    if (file.type && file.type !== "video/mp4") return "Jenis file tidak dikenali sebagai video MP4.";
    return "";
  };
  const formatUploadFileSize = (size) => size < 1000 * 1000
    ? `${Math.max(1, Math.round(size / 1000))} KB`
    : `${(size / (1000 * 1000)).toFixed(1)} MB`;
  const updateUploadFile = (file) => {
    uploadSelectedFile.hidden = !file;
    uploadDropzone.hidden = Boolean(file);
    if (file) {
      uploadFileName.textContent = file.name;
      uploadFileSize.textContent = formatUploadFileSize(file.size);
    }
    const error = getUploadFileError(file);
    uploadStatus.textContent = error || uploadedVideosLoadError;
    uploadStatus.classList.toggle("is-error", Boolean(error || uploadedVideosLoadError));
    updateUploadSubmitState();
  };
  const setUploadFile = (file) => {
    if (!file) return;
    const transfer = new DataTransfer();
    transfer.items.add(file);
    uploadFileInput.files = transfer.files;
    uploadFileInput.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const unavailableUploadedVideoKeys = new Set();
  const addUploadedVideo = (record) => {
    if (
      !record ||
      typeof record.id !== "string" ||
      typeof record.title !== "string" ||
      typeof record.video_url !== "string" ||
      (record.user_id != null && typeof record.user_id !== "string") ||
      (record.creator_name != null && typeof record.creator_name !== "string")
    ) {
      throw new Error("Data video unggahan dari server tidak valid.");
    }
    const key = `user-upload:${record.id}`;
    if (unavailableUploadedVideoKeys.has(key)) return null;
    const existing = clips.find((clip) => clip.key === key);
    if (existing) return existing;

    let videoUrl;
    try {
      videoUrl = new URL(record.video_url);
    } catch {
      throw new Error("URL video unggahan tidak valid.");
    }
    const isLocalHttp = videoUrl.protocol === "http:" &&
      ["localhost", "127.0.0.1"].includes(videoUrl.hostname);
    if (videoUrl.protocol !== "https:" && !isLocalHttp) {
      throw new Error("URL video unggahan harus menggunakan HTTPS kecuali untuk localhost.");
    }

    const video = document.createElement("video");
    video.src = videoUrl.href;
    if (typeof record.poster_url === "string" && record.poster_url) {
      video.setAttribute("poster", record.poster_url);
      video.dataset.posterSrc = record.poster_url;
    }
    const title = record.title.trim();
    const clip = buildVideoClip({
      video,
      collectionName: title || "Video komunitas",
      collectionId: record.id,
      credit: record.creator_name?.trim() || "Unggahan komunitas",
      hashtags: typeof record.hashtags === "string" ? record.hashtags : "",
      uploader: record.account_name || record.creator_name
        ? {
          name: (record.account_name || record.creator_name).trim(),
          photoUrl: record.account_photo_url || record.creator_photo_url || "",
          userId: typeof record.user_id === "string" ? record.user_id : ""
        }
        : null,
      key
    });
    clip.video.loop = !autoScrollEnabled;
    list.append(clip.item);
    observer.observe(clip.item);
    clip.video.addEventListener("error", () => {
      removeUploadedVideosFromPage([clip], { mediaFailed: true });
    }, { once: true });
    videoCatalog[key] = {
      src: videoUrl.href,
      poster: record.poster_url || "",
      collectionName: clip.collectionName,
      credit: record.creator_name?.trim() || "Unggahan komunitas"
    };
    try { localStorage.setItem("site-video-catalog", JSON.stringify(videoCatalog)); } catch {}
    return clip;
  };
  const removeUploadedVideosFromPage = (removedClips, { mediaFailed = false } = {}) => {
    if (!removedClips.length) return;
    if (mediaFailed) removedClips.forEach((clip) => unavailableUploadedVideoKeys.add(clip.key));

    const removedSet = new Set(removedClips);
    const previousActiveVideo = clips[activeClipIndex]?.video;
    const activeVideoWasRemoved = removedClips.some((clip) => clip.video === previousActiveVideo);
    const removedKeys = new Set(removedClips.map((clip) => clip.key));
    removedClips.forEach((clip) => {
      observer.unobserve(clip.item);
      releaseClipMedia(clip);
      clip.thumbnailPreview?.pause();
      clip.thumbnailPreview?.removeAttribute("src");
      clip.thumbnailPreview?.load();
      clip.item.remove();
      delete videoCatalog[clip.key];
    });
    clips.splice(0, clips.length, ...clips.filter((clip) => !removedSet.has(clip)));
    activeClipScope = activeClipScope.filter((clip) => !removedSet.has(clip));
    if (activeClipScope.length === 0) activeClipScope = clips;
    if (previousActiveVideo && !activeVideoWasRemoved) {
      activeClipIndex = clips.findIndex((clip) => clip.video === previousActiveVideo);
    } else {
      activeClipIndex = activeVideoWasRemoved ? -1 : Math.min(activeClipIndex, clips.length - 1);
    }

    searchResultsGrid.querySelectorAll(".search-result-card").forEach((card) => {
      if (removedKeys.has(card.dataset.clipKey)) card.remove();
    });
    updateSearchResultsStatus();
    try { localStorage.setItem("site-video-catalog", JSON.stringify(videoCatalog)); } catch {}
    updateVideoActions();
  };
  const removeMissingUploadedVideos = (records) => {
    const currentKeys = new Set(records.map((record) => `user-upload:${record.id}`));
    const removedClips = clips.filter((clip) =>
      clip.key.startsWith("user-upload:") && !currentKeys.has(clip.key)
    );
    removeUploadedVideosFromPage(removedClips);
  };
  let uploadedVideosLoadInProgress = false;
  let lastUploadedVideosLoadAt = 0;
  const loadUploadedVideos = async ({ silent = false } = {}) => {
    if (uploadedVideosLoadInProgress) return uploadedVideosLoadPromise;
    uploadedVideosLoadInProgress = true;
    lastUploadedVideosLoadAt = Date.now();
    const hadLoadError = Boolean(uploadedVideosLoadError);
    if (!silent) {
      uploadRetry.hidden = true;
      uploadStatus.textContent = "Memuat video komunitas...";
    }
    try {
      const records = await window.userVideosApi.list();
      if (!Array.isArray(records)) throw new Error("Daftar video dari server tidak valid.");
      records.forEach(addUploadedVideo);
      removeMissingUploadedVideos(records);
      uploadedVideosLoadError = "";
      uploadRetry.hidden = true;
      if (!silent || hadLoadError) uploadStatus.textContent = "";
    } catch (error) {
      console.error("Gagal memuat video unggahan:", error);
      uploadedVideosLoadError = error instanceof Error ? error.message : "Video komunitas gagal dimuat.";
      uploadStatus.textContent = uploadedVideosLoadError;
      uploadRetry.hidden = false;
    } finally {
      uploadedVideosLoadInProgress = false;
    }
  };
  const refreshUploadedVideos = () => {
    if (document.hidden || !uploadOverlay.hidden || uploadedVideosLoadInProgress) return;
    if (Date.now() - lastUploadedVideosLoadAt < 5000) return;
    uploadedVideosLoadPromise = loadUploadedVideos({ silent: true });
  };
  const updateUploadBackground = (status, progress = 0) => {
    if (!uploadOperationController || uploadOperationController.signal.aborted) return;
    uploadBackgroundTask.hidden = false;
    uploadBackgroundStatus.textContent = status;
    uploadBackgroundProgress.value = progress;
  };
  const confirmUploadCancel = () => {
    if (!uploadOperationController || uploadOperationController.signal.aborted) return;
    const confirmed = window.confirm("Batalkan proses unggahan yang sedang berjalan?");
    if (confirmed) uploadOperationController.abort();
  };
  let resumeAfterVisibility = null;
  document.addEventListener("visibilitychange", () => {
    refreshUploadedVideos();
    if (document.hidden) {
      resumeAfterVisibility = clips[activeClipIndex]?.video && !clips[activeClipIndex].video.paused
        ? clips[activeClipIndex].video
        : null;
      clips.forEach(({ video }) => video.pause());
    } else if (resumeAfterVisibility) {
      resumeAfterVisibility.play().catch(() => {});
      resumeAfterVisibility = null;
    }
  });
  window.addEventListener("focus", refreshUploadedVideos);
  window.setInterval(refreshUploadedVideos, 30000);
  window.addEventListener("pagehide", () => {
    if (uploadOperationController && !uploadOperationController.signal.aborted) {
      uploadOperationController.abort();
    }
  }, { once: true });
  const closeUpload = (resumeVideo = true) => {
    uploadOverlay.hidden = true;
    if (resumeVideo && uploadShouldResumeVideo && uploadResumeVideo) {
      uploadResumeVideo.play().catch(() => {});
    }
    uploadResumeVideo = null;
    uploadShouldResumeVideo = false;
    uploadButton.focus({ preventScroll: true });
  };
  uploadCancel.addEventListener("click", confirmUploadCancel);
  uploadBackgroundCancel.addEventListener("click", confirmUploadCancel);
  uploadBackgroundOpen.addEventListener("click", () => {
    if (uploadOverlay.hidden) openUpload();
  });
  const openUpload = () => {
    uploadResumeVideo = clips[activeClipIndex]?.video || null;
    uploadShouldResumeVideo = Boolean(uploadResumeVideo && !uploadResumeVideo.paused);
    uploadResumeVideo?.pause();
    uploadOverlay.hidden = false;
    updateUploadAccess();
    uploadStatus.textContent = uploadedVideosLoadError;
    uploadRetry.hidden = !uploadedVideosLoadError;
    if (!uploadedVideosLoadInProgress && !uploadedVideosLoadError &&
      Date.now() - lastUploadedVideosLoadAt > 5000) {
      uploadedVideosLoadPromise = loadUploadedVideos({ silent: true });
    }
    if (window.siteCurrentUser) {
      updateUploadSubmitState();
      uploadTitle.focus();
    }
    else document.getElementById("uploadLoginButton").focus();
    if (!window.siteCurrentUser) {
      setMobileSidebarOpen(false);
    }
  };
  uploadButton.addEventListener("click", () => {
    setMobileSidebarOpen(false);
    openUpload();
  });
  document.getElementById("uploadClose").addEventListener("click", () => closeUpload());
  uploadOverlay.addEventListener("click", (event) => {
    if (event.target === uploadOverlay) closeUpload();
  });
  document.getElementById("uploadLoginButton").addEventListener("click", () => {
    window.loginGoogle?.();
  });
  uploadFileInput.addEventListener("change", () => {
    if (uploadInProgress) return;
    const file = uploadFileInput.files?.[0];
    if (file && !uploadTitle.value.trim()) {
      uploadTitle.value = file.name.replace(/\.mp4$/i, "").slice(0, 120);
    }
    updateUploadFile(file);
  });
  document.getElementById("uploadFileRemove").addEventListener("click", () => {
    if (uploadInProgress) return;
    uploadFileInput.value = "";
    updateUploadFile(null);
    uploadFileInput.focus();
  });
  uploadDropzone.addEventListener("dragover", (event) => {
    event.preventDefault();
    if (uploadInProgress) return;
    uploadDropzone.classList.add("is-dragging");
  });
  uploadDropzone.addEventListener("dragleave", (event) => {
    if (!uploadDropzone.contains(event.relatedTarget)) uploadDropzone.classList.remove("is-dragging");
  });
  uploadDropzone.addEventListener("drop", (event) => {
    event.preventDefault();
    if (uploadInProgress) return;
    uploadDropzone.classList.remove("is-dragging");
    const [file] = event.dataTransfer?.files || [];
    setUploadFile(file);
  });
  uploadTitle.addEventListener("input", () => {
    updateUploadSubmitState();
  });
  uploadCreator.addEventListener("input", updateUploadSubmitState);
  uploadHashtags.addEventListener("input", updateUploadSubmitState);
  uploadRetry.addEventListener("click", loadUploadedVideos);
  uploadForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (uploadInProgress) return;
    const file = uploadFileInput.files?.[0];
    const user = window.siteCurrentUser;
    const title = uploadTitle.value.trim();
    const creatorName = uploadCreator.value.trim().replace(/\s+/g, " ").slice(0, 600) ||
      (typeof user?.displayName === "string" && user.displayName.trim()
        ? user.displayName.trim().replace(/\s+/g, " ").slice(0, 600)
        : "Pengunjung");
    const hashtags = [...new Set(uploadHashtags.value.match(/#[\p{L}\p{N}_-]+/gu) || [])]
      .slice(0, 20)
      .join(" ");
    if (!file || !user || uploadSubmit.disabled || title.length > 120) return;

    uploadInProgress = true;
    uploadSubmit.disabled = true;
    uploadFileInput.disabled = true;
    uploadTitle.disabled = true;
    uploadCreator.disabled = true;
    uploadHashtags.disabled = true;
    uploadForm.setAttribute("aria-busy", "true");
    uploadForm.classList.add("is-uploading");
    uploadSubmitLabel.textContent = "Menyiapkan video…";
    uploadProgress.value = 0;
    uploadProgress.hidden = false;
    uploadCancel.hidden = false;
    uploadOperationController = new AbortController();
    updateUploadBackground("Menyiapkan proses...");
    uploadStatus.textContent = file.size <= uploadCompressionThreshold
      ? "Video 10 MB atau kurang akan diunggah tanpa kompresi."
      : "Video dikompres di perangkat ini. Bisa dibatalkan.";
    uploadStatus.classList.remove("is-error");
    try {
      let fileToUpload = file;
      if (file.size > uploadCompressionThreshold) {
        const { compressVideo } = await import("./video-compressor.mjs");
        const compressedFile = await compressVideo(file, {
          onProgress: (progress) => {
            uploadProgress.value = progress;
            uploadStatus.textContent = `Mengompres video… ${progress}%`;
            updateUploadBackground(`Mengompres video… ${progress}%`, progress);
          },
          onStatus: (message) => {
            uploadStatus.textContent = message;
            updateUploadBackground(message);
          },
          signal: uploadOperationController.signal
        });
        if (compressedFile.size < file.size) {
          fileToUpload = compressedFile;
        } else {
          uploadStatus.textContent = "Video sumber sudah lebih kecil dari hasil kompresi; file asli dipakai agar tidak membesar.";
        }
      }
      if (fileToUpload.size > 10 * 1024 * 1024) {
        throw new Error("Hasil video melebihi batas 10 MB. Coba video yang lebih pendek atau kualitas sumber yang lebih rendah.");
      }
      if (fileToUpload === file && file.size <= uploadCompressionThreshold) {
        uploadStatus.textContent = "Mengunggah video...";
        updateUploadBackground("Mengunggah video...", 0);
      } else if (fileToUpload !== file) {
        const reduction = Math.round((1 - fileToUpload.size / file.size) * 100);
        uploadStatus.textContent = `Kompresi selesai (${reduction}% lebih kecil). Mengunggah hasil...`;
        updateUploadBackground("Mengunggah hasil...", 0);
      }
      uploadSubmitLabel.textContent = fileToUpload === file ? "Mengunggah video…" : "Mengunggah hasil…";
      uploadProgress.value = 0;
      const posterBlob = await createVideoThumbnail(fileToUpload);
      updateUploadBackground("Mengunggah video...", 0);
      const record = await window.userVideosApi.upload(fileToUpload, title, creatorName, user, (progress) => {
        uploadProgress.value = progress;
        uploadStatus.textContent = `Mengunggah video… ${progress}%`;
        updateUploadBackground(`Mengunggah video… ${progress}%`, progress);
      }, uploadOperationController.signal, posterBlob, hashtags);
      if (posterBlob && !record.poster_url) {
        record.poster_url = URL.createObjectURL(posterBlob);
      }
      addUploadedVideo(record);
      uploadedVideosLoadError = "";
      uploadForm.reset();
      updateUploadFile(null);
      uploadBackgroundStatus.textContent = "Video berhasil diunggah";
      uploadBackgroundProgress.value = 100;
      window.setTimeout(() => { uploadBackgroundTask.hidden = true; }, 4000);
      closeUpload(true, false);
    } catch (error) {
      console.error("Gagal mengunggah video:", error);
      const canceled = error instanceof Error && (
        error.message.includes("dibatalkan") ||
        uploadOperationController?.signal.aborted
      );
      uploadStatus.textContent = canceled
        ? "Proses unggahan dibatalkan."
        : error instanceof Error ? error.message : "Video gagal diunggah.";
      uploadStatus.classList.add("is-error");
      if (uploadBackgroundTask && !uploadBackgroundTask.hidden) {
        uploadBackgroundStatus.textContent = canceled ? "Unggahan dibatalkan" : "Unggahan gagal";
        window.setTimeout(() => { uploadBackgroundTask.hidden = true; }, 4000);
      }
    } finally {
      uploadInProgress = false;
      uploadFileInput.disabled = false;
      uploadTitle.disabled = false;
      uploadCreator.disabled = false;
      uploadHashtags.disabled = false;
      uploadForm.removeAttribute("aria-busy");
      uploadForm.classList.remove("is-uploading");
      uploadProgress.hidden = true;
      uploadCancel.hidden = true;
      uploadOperationController = null;
      uploadSubmitLabel.textContent = "Unggah video";
      updateUploadSubmitState();
    }
  });
  window.addEventListener("site-auth-state-change", updateUploadAccess);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !uploadOverlay.hidden) closeUpload();
  });
  updateUploadAccess();
  const scheduleCommunityVideoLoad = () => {
    uploadedVideosLoadPromise = loadUploadedVideos({ silent: true });
  };
  if ("requestIdleCallback" in window) {
    window.requestIdleCallback(scheduleCommunityVideoLoad, { timeout: 2500 });
  } else {
    window.setTimeout(scheduleCommunityVideoLoad, 1800);
  }

  // Tugas: Bersihkan struktur details asli setelah data dipindahkan
  document.querySelectorAll("details").forEach((details) => {
    const summary = details.querySelector(":scope > summary");
    if (summary) summary.remove();
    details.replaceWith(...details.childNodes);
  });
})();

}

