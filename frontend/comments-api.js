(function () {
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

  const request = async (path, { method = "GET", body, user } = {}) => {
    const headers = {};
    if (user) headers.Authorization = `Bearer ${await user.getIdToken()}`;
    if (body) headers["Content-Type"] = "application/json";

    const response = await fetch(`${apiUrl()}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      cache: method === "GET" ? "no-store" : "default"
    });
    const responseBody = await response.text();
    if (!response.ok) {
      let message = responseBody;
      try { message = JSON.parse(responseBody).error || responseBody; } catch {}
      throw new Error(`Backend request failed (${response.status}): ${message}`);
    }
    return responseBody ? JSON.parse(responseBody) : null;
  };

  const list = (videoKey) => {
    if (!videoKey) throw new TypeError("Kunci video wajib diisi.");
    const query = new URLSearchParams({ video_key: videoKey });
    return request(`/api/comments?${query}`);
  };

  const create = (videoKey, content, user = window.siteCurrentUser) => {
    if (!user) throw new Error("Login diperlukan untuk mengirim komentar.");
    return request("/api/comments", {
      method: "POST",
      body: { video_key: videoKey, content },
      user
    });
  };

  window.videoCommentsApi = Object.freeze({ list, create });
})();
