import { authenticate } from "../_utils/firebase-auth.js";

const videoBucket = "user-videos";
const maxVideoBytes = 10 * 1024 * 1024;
const jsonHeaders = {
  "Cache-Control": "no-store",
  "Content-Type": "application/json; charset=utf-8"
};

function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: jsonHeaders });
}

function getSupabaseRoot(env) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) {
    throw new Error("Supabase environment variables are not configured.");
  }
  const projectUrl = new URL(env.SUPABASE_URL);
  if (projectUrl.protocol !== "https:") throw new Error("Supabase URL must use HTTPS.");
  return projectUrl.origin;
}

function supabaseHeaders(env, extraHeaders = {}) {
  return {
    apikey: env.SUPABASE_SECRET_KEY,
    Authorization: `Bearer ${env.SUPABASE_SECRET_KEY}`,
    ...extraHeaders
  };
}

function encodedStoragePath(path) {
  return path.split("/").map(encodeURIComponent).join("/");
}

async function reportSupabaseError(response, action) {
  const details = await response.text();
  console.error(`${action} failed in Supabase:`, details);
  return jsonResponse({ error: `${action} failed in Supabase (${response.status}).` }, 502);
}

async function listStorageFolder(root, env, prefix, search) {
  const response = await fetch(`${root}/storage/v1/object/list/${videoBucket}`, {
    method: "POST",
    headers: supabaseHeaders(env, { "Content-Type": "application/json" }),
    body: JSON.stringify({
      prefix,
      limit: search ? 10 : 1000,
      offset: 0,
      sortBy: { column: "name", order: "asc" },
      ...(search ? { search } : {})
    })
  });
  if (!response.ok) {
    console.error("Could not verify uploaded video in Storage:", await response.text());
    throw new Error(`Supabase Storage returned ${response.status}.`);
  }

  const files = await response.json();
  if (!Array.isArray(files)) throw new Error("Supabase Storage returned an invalid file list.");
  return files;
}

async function findStoredVideoPaths(root, env, records) {
  const folders = new Map();
  for (const record of records) {
    const storagePath = record.storage_path;
    if (typeof storagePath !== "string") continue;
    const separator = storagePath.lastIndexOf("/");
    if (separator <= 0 || separator === storagePath.length - 1) continue;

    const folder = storagePath.slice(0, separator);
    const fileName = storagePath.slice(separator + 1);
    if (!folders.has(folder)) folders.set(folder, new Set());
    folders.get(folder).add(fileName);
  }

  const existingPaths = new Set();
  const missingFiles = [];
  const folderEntries = [...folders.entries()];
  for (let offset = 0; offset < folderEntries.length; offset += 10) {
    const batch = folderEntries.slice(offset, offset + 10);
    const results = await Promise.all(batch.map(async ([folder, fileNames]) => ({
      folder,
      fileNames,
      files: await listStorageFolder(root, env, folder)
    })));

    for (const { folder, fileNames, files } of results) {
      const storedNames = new Set(files.filter((file) => file.id !== null).map((file) => file.name));
      for (const fileName of fileNames) {
        const path = `${folder}/${fileName}`;
        if (storedNames.has(fileName)) existingPaths.add(path);
        else missingFiles.push({ folder, fileName, path });
      }
    }
  }

  for (let offset = 0; offset < missingFiles.length; offset += 10) {
    const batch = missingFiles.slice(offset, offset + 10);
    const results = await Promise.all(batch.map(async ({ folder, fileName, path }) => ({
      path,
      files: await listStorageFolder(root, env, folder, fileName)
    })));
    for (const { path, files } of results) {
      if (files.some((file) => file.id !== null && file.name === path.slice(path.lastIndexOf("/") + 1))) {
        existingPaths.add(path);
      }
    }
  }

  return existingPaths;
}

async function fetchVideoRecords(root, env, query) {
  const response = await fetch(`${root}/rest/v1/user_videos?${query}`, {
    headers: supabaseHeaders(env)
  });
  if (!response.ok) {
    throw new Error(`Supabase returned ${response.status}: ${await response.text()}`);
  }

  const records = await response.json();
  if (!Array.isArray(records)) throw new Error("Supabase returned an invalid video list.");
  return records;
}

async function streamUploadedVideo(root, env, request, videoId) {
  const noStoreHeaders = {
    ...jsonHeaders,
    "Cache-Control": "no-store, private, max-age=0",
    Expires: "0",
    Pragma: "no-cache"
  };
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(videoId)) {
    return new Response(JSON.stringify({ error: "Video tidak ditemukan." }), { status: 404, headers: noStoreHeaders });
  }

  const query = new URLSearchParams({
    select: "storage_path",
    id: `eq.${videoId}`,
    limit: "1"
  });
  const records = await fetchVideoRecords(root, env, query);
  if (records.length === 0) {
    return new Response(JSON.stringify({ error: "Video tidak ditemukan." }), { status: 404, headers: noStoreHeaders });
  }

  const sourceUrl = `${root}/storage/v1/object/${videoBucket}/${encodedStoragePath(records[0].storage_path)}`;
  const sourceHeaders = supabaseHeaders(env, { "Cache-Control": "no-cache" });
  const range = request.headers.get("Range");
  const ifRange = request.headers.get("If-Range");
  if (range) sourceHeaders.Range = range;
  if (ifRange) sourceHeaders["If-Range"] = ifRange;

  const sourceResponse = await fetch(sourceUrl, { method: request.method, headers: sourceHeaders });
  if (!sourceResponse.ok) {
    const details = await sourceResponse.text();
    const objectMissing = sourceResponse.status === 404 ||
      (sourceResponse.status === 400 && /object not found/i.test(details));
    if (objectMissing) {
      return new Response(JSON.stringify({ error: "Video tidak ditemukan." }), { status: 404, headers: noStoreHeaders });
    }
    console.error("Could not stream uploaded video from Supabase:", details);
    return new Response(JSON.stringify({ error: "Video tidak dapat dimuat saat ini." }), { status: 502, headers: noStoreHeaders });
  }

  const responseHeaders = new Headers(noStoreHeaders);
  for (const headerName of ["Accept-Ranges", "Content-Length", "Content-Range", "Content-Type", "ETag", "Last-Modified"]) {
    const value = sourceResponse.headers.get(headerName);
    if (value) responseHeaders.set(headerName, value);
  }
  if (!responseHeaders.has("Accept-Ranges")) responseHeaders.set("Accept-Ranges", "bytes");
  return new Response(sourceResponse.body, { status: sourceResponse.status, headers: responseHeaders });
}

async function searchUploadedVideos(root, env, searchTerm) {
  const baseQuery = () => new URLSearchParams({
    select: "id,user_id,title,creator_name,creator_photo_url,account_name,account_photo_url,hashtags,video_url,poster_url,storage_path,created_at",
    order: "created_at.desc"
  });
  const matches = new Map();
  const normalizedQuery = searchTerm.toLocaleLowerCase();
  const queryWords = normalizedQuery.split(/\s+/).filter(Boolean);
  const pageSize = 1000;
  for (let offset = 0; ; offset += pageSize) {
    const pageQuery = baseQuery();
    pageQuery.set("limit", String(pageSize));
    pageQuery.set("offset", String(offset));
    const page = await fetchVideoRecords(root, env, pageQuery);
    page.forEach((record) => {
      const searchableText = [
        record.title,
        record.creator_name,
        record.hashtags
      ].filter((value) => typeof value === "string").join(" ").toLocaleLowerCase();
      if (queryWords.every((word) => searchableText.includes(word))) {
        matches.set(record.id, record);
      }
    });
    if (page.length < pageSize) break;
  }

  const fullUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(searchTerm);
  if (fullUuid) {
    const idQuery = baseQuery();
    idQuery.set("id", `eq.${searchTerm}`);
    idQuery.set("limit", "1");
    (await fetchVideoRecords(root, env, idQuery)).forEach((record) => matches.set(record.id, record));
  } else if (/^[0-9a-f-]{4,36}$/i.test(searchTerm)) {
    const pageSize = 1000;
    for (let offset = 0; ; offset += pageSize) {
      const pageQuery = baseQuery();
      pageQuery.set("limit", String(pageSize));
      pageQuery.set("offset", String(offset));
      const page = await fetchVideoRecords(root, env, pageQuery);
      page.forEach((record) => {
        if (typeof record.id === "string" && record.id.toLowerCase().includes(searchTerm.toLowerCase())) {
          matches.set(record.id, record);
        }
      });
      if (page.length < pageSize) break;
    }
  }

  return [...matches.values()]
    .sort((first, second) => new Date(second.created_at).getTime() - new Date(first.created_at).getTime())
    .slice(0, 100);
}

async function removeVideosWithoutStorageFiles(root, env, records) {
  const existingPaths = await findStoredVideoPaths(root, env, records);
  return records
    .filter((record) =>
      typeof record.storage_path !== "string" ||
      !record.storage_path.includes("/") ||
      existingPaths.has(record.storage_path)
    )
    .map(({ storage_path, ...record }) => record);
}

export async function onRequestGet({ env, request }) {
  try {
    const root = getSupabaseRoot(env);
    const requestUrl = new URL(request.url);
    if (requestUrl.searchParams.has("media")) {
      return await streamUploadedVideo(root, env, request, requestUrl.searchParams.get("media"));
    }

    let records;
    if (requestUrl.searchParams.has("search")) {
      const searchTerm = requestUrl.searchParams.get("search").trim().replace(/\s+/g, " ").slice(0, 120);
      if (!searchTerm) return jsonResponse({ error: "Search text cannot be empty." }, 400);
      if (searchTerm.toLowerCase() === "video hentai") {
        const secret = env.TURNSTILE_ACCESS_SECRET || env.CLOUDFLARE_TURNSTILE_SECRET_KEY;
        const cookieHeader = request.headers.get("Cookie") || "";
        const cookiePart = cookieHeader.split(";").map((part) => part.trim()).find((part) => part.startsWith("vyshort_human_check="));
        const cookieValue = cookiePart?.slice("vyshort_human_check=".length) || "";
        const separator = cookieValue.lastIndexOf(".");
        let valid = false;
        if (secret && separator >= 0) {
          const payload = cookieValue.slice(0, separator);
          const signatureText = cookieValue.slice(separator + 1);
          const expires = Number(payload.split(".")[0]);
          if (Number.isSafeInteger(expires) && expires >= Date.now()) {
            const encoder = new TextEncoder();
            const key = await crypto.subtle.importKey(
              "raw",
              encoder.encode(secret),
              { name: "HMAC", hash: "SHA-256" },
              false,
              ["sign"]
            );
            const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));
            const expected = btoa(String.fromCharCode(...new Uint8Array(signature)))
              .replace(/\+/g, "-")
              .replace(/\//g, "_")
              .replace(/=+$/, "");
            valid = signatureText === expected;
          }
        }
        if (!valid) {
          return jsonResponse({ error: "Verifikasi Cloudflare diperlukan untuk pencarian ini." }, 403);
        }
      }
      records = await searchUploadedVideos(root, env, searchTerm);
    } else {
      const query = new URLSearchParams({
        select: "id,user_id,title,creator_name,creator_photo_url,account_name,account_photo_url,hashtags,video_url,poster_url,storage_path,created_at",
        order: "created_at.desc",
        limit: "100"
      });
      records = await fetchVideoRecords(root, env, query);
    }
    return jsonResponse(await removeVideosWithoutStorageFiles(root, env, records));
  } catch (error) {
    console.error("Could not load uploaded videos:", error.message);
    return jsonResponse({ error: "Could not search uploaded videos in Supabase." }, 502);
  }
}

export async function onRequestPost({ request, env }) {
  const auth = await authenticate(request, env);
  if (auth.response) return auth.response;

  const title = new URL(request.url).searchParams.get("title")?.trim() || "";
  const hashtags = new URL(request.url).searchParams.get("hashtags")?.trim().replace(/\s+/g, " ").slice(0, 300) || "";
  const creatorName = (() => {
    const name = new URL(request.url).searchParams.get("creator_name")?.trim().replace(/\s+/g, " ") || "";
    if (name) return name.slice(0, 600);
    if (typeof auth.displayName === "string" && auth.displayName.trim()) {
      return auth.displayName.trim().replace(/\s+/g, " ").slice(0, 600);
    }
    return "Pengunjung";
  })();
  const creatorPhotoUrl = new URL(request.url).searchParams.get("creator_photo_url")?.trim().slice(0, 2048)
    || auth.photoURL
    || "";
  const accountName = new URL(request.url).searchParams.get("account_name")?.trim().replace(/\s+/g, " ").slice(0, 600)
    || auth.displayName
    || "";
  const accountPhotoUrl = new URL(request.url).searchParams.get("account_photo_url")?.trim().slice(0, 2048)
    || auth.photoURL
    || "";
  const contentType = (request.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
  const contentLength = Number(request.headers.get("Content-Length"));
  if (contentType !== "video/mp4") {
    return jsonResponse({ error: "Format video yang didukung hanya MP4." }, 400);
  }
  if (Number.isFinite(contentLength) && contentLength > maxVideoBytes) {
    return jsonResponse({ error: "Ukuran video hasil kompresi melebihi batas 10 MB." }, 413);
  }
  if (title.length === 0 || title.length > 120) {
    return jsonResponse({ error: "Judul video wajib diisi (maksimal 120 karakter)." }, 400);
  }

  let file;
  try {
    file = await request.arrayBuffer();
  } catch {
    return jsonResponse({ error: "File video tidak dapat dibaca." }, 400);
  }
  if (file.byteLength === 0 || file.byteLength > maxVideoBytes) {
    return jsonResponse({ error: "Pilih file MP4 hasil kompresi dengan ukuran maksimal 10 MB." }, 400);
  }

  const storagePath = `${auth.uid}/${crypto.randomUUID()}.mp4`;
  try {
    const root = getSupabaseRoot(env);
    const objectUrl = `${root}/storage/v1/object/${videoBucket}/${encodedStoragePath(storagePath)}`;
    const uploadResponse = await fetch(objectUrl, {
      method: "POST",
      headers: supabaseHeaders(env, {
        "Content-Type": "video/mp4",
        "Cache-Control": "max-age=0",
        "x-upsert": "false"
      }),
      body: file
    });
    if (!uploadResponse.ok) return reportSupabaseError(uploadResponse, "Uploading video");

    const publicUrl = `${root}/storage/v1/object/public/${videoBucket}/${encodedStoragePath(storagePath)}`;
    const query = new URLSearchParams({ select: "id,user_id,title,creator_name,creator_photo_url,account_name,account_photo_url,hashtags,video_url,poster_url,created_at" });
    const metadataResponse = await fetch(`${root}/rest/v1/user_videos?${query}`, {
      method: "POST",
      headers: supabaseHeaders(env, {
        "Content-Type": "application/json",
        Prefer: "return=representation"
      }),
      body: JSON.stringify({
        user_id: auth.uid,
        title,
        creator_name: creatorName,
        hashtags,
        storage_path: storagePath,
        video_url: publicUrl
      })
    });
    if (!metadataResponse.ok) {
      const failure = await reportSupabaseError(metadataResponse, "Saving uploaded video metadata");
      const cleanupResponse = await fetch(`${root}/storage/v1/object/${videoBucket}`, {
        method: "DELETE",
        headers: supabaseHeaders(env, { "Content-Type": "application/json" }),
        body: JSON.stringify({ prefixes: [storagePath] })
      });
      if (!cleanupResponse.ok) {
        console.error("Could not remove uploaded file after metadata save failed:", await cleanupResponse.text());
      }
      return failure;
    }

    const rows = await metadataResponse.json();
    if (!Array.isArray(rows) || !rows[0]) {
      return jsonResponse({ error: "Supabase did not return the saved video record." }, 502);
    }
    if (creatorPhotoUrl) {
      const photoResponse = await fetch(
        `${root}/rest/v1/user_videos?id=eq.${encodeURIComponent(rows[0].id)}`,
        {
          method: "PATCH",
          headers: supabaseHeaders(env, {
            "Content-Type": "application/json",
            Prefer: "return=minimal"
          }),
          body: JSON.stringify({
            creator_photo_url: creatorPhotoUrl || null,
            account_name: accountName,
            account_photo_url: accountPhotoUrl || null
          })
        }
      );
      if (!photoResponse.ok) {
        console.warn("Could not save uploader photo:", await photoResponse.text());
      }
    }
    return jsonResponse(rows[0], 201);
  } catch (error) {
    console.error("Could not upload video:", error.message);
    return jsonResponse({ error: "Could not upload video to Supabase." }, 502);
  }
}
