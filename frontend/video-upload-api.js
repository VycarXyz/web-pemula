(function () {
  const maxUploadedVideoBytes = 10 * 1024 * 1024;

  const apiUrl = () => {
    const baseUrl = window.apiConfig?.baseUrl;
    if (!baseUrl) throw new Error("Isi URL backend di frontend/api-config.js.");

    const backendUrl = new URL(baseUrl);
    const isLocalHttp = backendUrl.protocol === "http:" &&
      ["localhost", "127.0.0.1"].includes(backendUrl.hostname);
    if (backendUrl.protocol !== "https:" && !isLocalHttp) {
      throw new Error("URL backend harus menggunakan HTTPS kecuali untuk localhost.");
    }
    return backendUrl.href.replace(/\/+$/, "");
  };

  const useUncachedMediaUrl = (record) => {
    if (!record || typeof record.id !== "string") {
      throw new Error("Data video unggahan dari server tidak valid.");
    }
    const url = new URL(`${apiUrl()}/api/videos`);
    url.searchParams.set("media", record.id);
    return { ...record, video_url: url.href };
  };

  const requestVideos = async (url) => {
    const response = await fetch(url, { cache: "no-store", credentials: "include" });
    const body = await response.text();
    if (!response.ok) {
      let message = body;
      try { message = JSON.parse(body).error || body; } catch {}
      throw new Error(`Backend request failed (${response.status}): ${message}`);
    }
    const records = body ? JSON.parse(body) : [];
    if (!Array.isArray(records)) throw new Error("Daftar video dari server tidak valid.");
    return records.map(useUncachedMediaUrl);
  };
  const list = () => requestVideos(`${apiUrl()}/api/videos`);
  const search = (query) => {
    const params = new URLSearchParams({ search: query });
    return requestVideos(`${apiUrl()}/api/videos?${params}`);
  };

  const verifyTurnstile = async (token) => {
    if (typeof token !== "string" || !token.trim()) {
      throw new Error("Token verifikasi Cloudflare tidak valid.");
    }
    const response = await fetch(`${apiUrl()}/api/turnstile/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
      credentials: "include"
    });
    const body = await response.text();
    if (!response.ok) {
      let message = body;
      try { message = JSON.parse(body).error || body; } catch {}
      throw new Error(`Verifikasi Cloudflare gagal (${response.status}): ${message}`);
    }
    const result = body ? JSON.parse(body) : null;
    if (!result || result.success !== true) {
      throw new Error("Cloudflare belum mengonfirmasi verifikasi.");
    }
    return true;
  };

  const upload = async (file, title, creatorName, user = window.siteCurrentUser, onProgress = () => {}, signal, posterBlob, hashtags = "") => {
    if (!user) throw new Error("Login diperlukan untuk mengunggah video.");
    const isMp4 = file instanceof File &&
      (file.type === "video/mp4" || (!file.type && file.name.toLowerCase().endsWith(".mp4")));
    if (!isMp4 || file.size === 0 || file.size > maxUploadedVideoBytes) {
      throw new Error("Hasil kompresi harus berupa MP4 maksimal 10 MB.");
    }
    const query = new URLSearchParams({
      title,
      creator_name: creatorName,
      creator_photo_url: typeof user?.photoURL === "string" ? user.photoURL : "",
      account_name: typeof user?.displayName === "string" ? user.displayName : "",
      account_photo_url: typeof user?.photoURL === "string" ? user.photoURL : "",
      hashtags
    });
    const token = await user.getIdToken();
    return new Promise((resolve, reject) => {
      const request = new XMLHttpRequest();
      request.open("POST", `${apiUrl()}/api/videos?${query}`);
      request.setRequestHeader("Authorization", `Bearer ${token}`);
      request.setRequestHeader("Content-Type", "video/mp4");
      request.upload.addEventListener("progress", (event) => {
        if (event.lengthComputable) {
          onProgress(Math.round((event.loaded / event.total) * 100));
        }
      });
      request.addEventListener("error", () => reject(new Error("Koneksi terputus saat mengunggah video.")));
      request.addEventListener("abort", () => reject(new Error("Upload video dibatalkan.")));
      request.addEventListener("load", () => {
        const body = request.responseText;
        if (request.status < 200 || request.status >= 300) {
          let message = body;
          try { message = JSON.parse(body).error || body; } catch {}
          reject(new Error(`Backend request failed (${request.status}): ${message}`));
          return;
        }
        try {
          const record = useUncachedMediaUrl(JSON.parse(body));
          if (!posterBlob) {
            resolve(record);
            return;
          }
          const posterRequest = new XMLHttpRequest();
          posterRequest.open("POST", `${apiUrl()}/api/video-thumbnails?media=${encodeURIComponent(record.id)}`);
          posterRequest.setRequestHeader("Authorization", `Bearer ${token}`);
          posterRequest.setRequestHeader("Content-Type", "image/jpeg");
          posterRequest.addEventListener("load", () => {
            if (posterRequest.status >= 200 && posterRequest.status < 300) {
              try {
                const posterRecord = JSON.parse(posterRequest.responseText);
                resolve({ ...record, poster_url: posterRecord.poster_url || record.poster_url });
              } catch {
                resolve(record);
              }
            } else {
              resolve(record);
            }
          });
          posterRequest.addEventListener("error", () => resolve(record));
          if (signal) {
            if (signal.aborted) {
              posterRequest.abort();
              return;
            }
            signal.addEventListener("abort", () => posterRequest.abort(), { once: true });
          }
          posterRequest.send(posterBlob);
        } catch (error) {
          reject(error);
        }
      });
      if (signal) {
        if (signal.aborted) {
          request.abort();
          return;
        }
        signal.addEventListener("abort", () => request.abort(), { once: true });
      }
      request.send(file);
    });
  };

  window.userVideosApi = Object.freeze({ list, search, upload, verifyTurnstile });
})();
