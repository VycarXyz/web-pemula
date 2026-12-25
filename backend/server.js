import { createClient } from "@supabase/supabase-js";
import cors from "cors";
import dotenv from "dotenv";
import express from "express";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";

dotenv.config({ path: fileURLToPath(new URL("../.env", import.meta.url)) });

const requiredEnvironment = ["SUPABASE_URL", "SUPABASE_SECRET_KEY", "FIREBASE_PROJECT_ID"];
const missingEnvironment = requiredEnvironment.filter((name) => !process.env[name]);
if (missingEnvironment.length > 0) {
  throw new Error(`Missing required environment variables: ${missingEnvironment.join(", ")}`);
}

const port = Number(process.env.PORT || 3001);
const maxVideoBytes = 10 * 1024 * 1024;
const videoBucket = "user-videos";
const noStoreMediaHeaders = {
  "Cache-Control": "no-store, private, max-age=0",
  Expires: "0",
  Pragma: "no-cache"
};
const firebaseProjectId = process.env.FIREBASE_PROJECT_ID;
const allowedOrigins = new Set(
  (process.env.FRONTEND_ORIGINS || "http://localhost:5500,http://127.0.0.1:5500,http://localhost:5501,http://127.0.0.1:5501")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean)
);
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, {
  auth: { autoRefreshToken: false, persistSession: false }
});
const firebaseKeys = createRemoteJWKSet(
  new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com")
);
const app = express();

app.use(cors({
  credentials: true,
  origin(origin, callback) {
    if (!origin || allowedOrigins.has(origin)) return callback(null, true);
    return callback(new Error("Origin is not allowed by the backend CORS configuration."));
  },
  methods: ["GET", "HEAD", "POST", "DELETE", "OPTIONS"],
  allowedHeaders: ["Authorization", "Content-Type", "Range", "If-Range"],
  exposedHeaders: ["Accept-Ranges", "Content-Length", "Content-Range"]
}));
app.use(express.json({ limit: "32kb" }));

const humanCheckCookieName = "vyshort_human_check";
const humanCheckCookieLifetimeMs = 10 * 60 * 1000;

function createHumanCheckCookie() {
  const secret = process.env.TURNSTILE_ACCESS_SECRET || process.env.CLOUDFLARE_TURNSTILE_SECRET_KEY;
  if (!secret) return null;
  const expires = Date.now() + humanCheckCookieLifetimeMs;
  const payload = `${expires}.${randomUUID()}`;
  const signature = createHmac("sha256", secret).update(payload).digest("base64url");
  return { value: `${payload}.${signature}`, expires };
}

function hasValidHumanCheckCookie(req) {
  const secret = process.env.TURNSTILE_ACCESS_SECRET || process.env.CLOUDFLARE_TURNSTILE_SECRET_KEY;
  if (!secret) return false;
  const cookieHeader = req.headers.cookie || "";
  const cookie = cookieHeader.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${humanCheckCookieName}=`));
  if (!cookie) return false;
  const value = cookie.slice(humanCheckCookieName.length + 1);
  const separator = value.lastIndexOf(".");
  if (separator < 0) return false;
  const payload = value.slice(0, separator);
  const signature = value.slice(separator + 1);
  const expiresText = payload.split(".")[0];
  const expires = Number(expiresText);
  if (!Number.isSafeInteger(expires) || expires < Date.now()) return false;
  const expected = createHmac("sha256", secret).update(payload).digest("base64url");
  const supplied = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  return supplied.length === expectedBuffer.length && timingSafeEqual(supplied, expectedBuffer);
}

async function requireFirebaseUser(req, res, next) {
  const authorization = req.get("authorization") || "";
  const tokenMatch = authorization.match(/^Bearer\s+(.+)$/i);
  if (!tokenMatch) return res.status(401).json({ error: "Firebase ID token is required." });

  try {
    const { payload } = await jwtVerify(tokenMatch[1], firebaseKeys, {
      issuer: `https://securetoken.google.com/${firebaseProjectId}`,
      audience: firebaseProjectId
    });
    if (typeof payload.sub !== "string" || payload.sub.length === 0) {
      return res.status(401).json({ error: "Firebase ID token has no user ID." });
    }

    req.firebaseUser = {
      uid: payload.sub,
      displayName: typeof payload.name === "string" ? payload.name.trim().slice(0, 600) : "",
      photoURL: typeof payload.picture === "string" ? payload.picture.slice(0, 2048) : ""
    };
    return next();
  } catch (error) {
    console.warn("Firebase ID token rejected:", error.code || error.message);
    return res.status(401).json({ error: "Firebase ID token is invalid or expired." });
  }
}

function isOptionalText(value, maxLength) {
  return value == null || (typeof value === "string" && value.length <= maxLength);
}

function toLikeRow(record, userId) {
  if (
    !record ||
    typeof record !== "object" ||
    typeof record.video_key !== "string" ||
    record.video_key.length === 0 ||
    record.video_key.length > 1024 ||
    typeof record.video_src !== "string" ||
    record.video_src.length === 0 ||
    record.video_src.length > 2048 ||
    !isOptionalText(record.poster_src, 2048) ||
    !isOptionalText(record.collection_name, 512) ||
    !isOptionalText(record.credit, 1000)
  ) {
    return null;
  }

  return {
    user_id: userId,
    video_key: record.video_key,
    video_src: record.video_src,
    poster_src: record.poster_src || null,
    collection_name: record.collection_name || "",
    credit: record.credit || ""
  };
}

async function findStoredVideoPaths(records) {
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
    const results = await Promise.all(batch.map(async ([folder, fileNames]) => {
      const { data, error } = await supabase.storage.from(videoBucket).list(folder, {
        limit: 1000,
        sortBy: { column: "name", order: "asc" }
      });
      if (error) throw error;
      return { folder, fileNames, files: data || [] };
    }));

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
    const results = await Promise.all(batch.map(async ({ folder, fileName, path }) => {
      const { data, error } = await supabase.storage.from(videoBucket).list(folder, {
        limit: 10,
        search: fileName
      });
      if (error) throw error;
      return { path, files: data || [] };
    }));
    for (const { path, files } of results) {
      if (files.some((file) => file.id !== null && `${file.name}` === path.slice(path.lastIndexOf("/") + 1))) {
        existingPaths.add(path);
      }
    }
  }

  return existingPaths;
}

async function searchUploadedVideos(searchTerm) {
  const pageSize = 1000;
  const matches = new Map();
  const normalizedQuery = searchTerm.toLocaleLowerCase();
  const queryWords = normalizedQuery.split(/\s+/).filter(Boolean);

  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase
      .from("user_videos")
      .select("id,user_id,title,creator_name,creator_photo_url,account_name,account_photo_url,hashtags,poster_url,video_url,storage_path,created_at")
      .order("created_at", { ascending: false })
      .range(offset, offset + pageSize - 1);
    if (error) throw error;

    (data || []).forEach((record) => {
      const searchableText = [
        record.title,
        record.creator_name,
        record.hashtags
      ].filter((value) => typeof value === "string").join(" ").toLocaleLowerCase();
      if (queryWords.every((word) => searchableText.includes(word))) {
        matches.set(record.id, record);
      }
    });
    if (!data || data.length < pageSize) break;
  }
  const fullUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(searchTerm);
  if (fullUuid) {
    const { data, error } = await supabase
      .from("user_videos")
      .select("id,user_id,title,creator_name,creator_photo_url,account_name,account_photo_url,hashtags,poster_url,video_url,storage_path,created_at")
      .eq("id", searchTerm)
      .limit(1);
    if (error) throw error;
    (data || []).forEach((record) => matches.set(record.id, record));
  } else if (/^[0-9a-f-]{4,36}$/i.test(searchTerm)) {
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await supabase
        .from("user_videos")
        .select("id,user_id,title,creator_name,creator_photo_url,account_name,account_photo_url,hashtags,poster_url,video_url,storage_path,created_at")
        .order("created_at", { ascending: false })
        .range(offset, offset + pageSize - 1);
      if (error) throw error;

      (data || []).forEach((record) => {
        if (record.id.toLowerCase().includes(searchTerm.toLowerCase())) {
          matches.set(record.id, record);
        }
      });
      if (!data || data.length < pageSize) break;
    }
  }

  return [...matches.values()]
    .sort((first, second) => new Date(second.created_at).getTime() - new Date(first.created_at).getTime())
    .slice(0, 100);
}

async function removeVideosWithoutStorageFiles(records) {
  const existingPaths = await findStoredVideoPaths(records);
  return records
    .filter((record) =>
      typeof record.storage_path !== "string" ||
      !record.storage_path.includes("/") ||
      existingPaths.has(record.storage_path)
    )
    .map(({ storage_path, ...record }) => record);
}

function sendMediaError(res, status, message) {
  return res.status(status).set(noStoreMediaHeaders).json({ error: message });
}

async function streamUploadedVideo(req, res) {
  const videoId = typeof req.query.media === "string" ? req.query.media : "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(videoId)) {
    return sendMediaError(res, 404, "Video tidak ditemukan.");
  }

  try {
    const { data: record, error } = await supabase
      .from("user_videos")
      .select("storage_path")
      .eq("id", videoId)
      .maybeSingle();
    if (error) {
      console.error("Could not verify uploaded video before streaming:", error.message);
      return sendMediaError(res, 502, "Video tidak dapat dimuat saat ini.");
    }
    if (!record) return sendMediaError(res, 404, "Video tidak ditemukan.");

    const storagePath = record.storage_path.split("/").map(encodeURIComponent).join("/");
    const sourceUrl = new URL(
      `/storage/v1/object/${videoBucket}/${storagePath}`,
      process.env.SUPABASE_URL
    );
    const sourceHeaders = {
      apikey: process.env.SUPABASE_SECRET_KEY,
      Authorization: `Bearer ${process.env.SUPABASE_SECRET_KEY}`,
      "Cache-Control": "no-cache"
    };
    const range = req.get("range");
    const ifRange = req.get("if-range");
    if (range) sourceHeaders.Range = range;
    if (ifRange) sourceHeaders["If-Range"] = ifRange;

    const sourceResponse = await fetch(sourceUrl, { method: req.method, headers: sourceHeaders });
    if (!sourceResponse.ok) {
      const details = await sourceResponse.text();
      const objectMissing = sourceResponse.status === 404 ||
        (sourceResponse.status === 400 && /object not found/i.test(details));
      if (objectMissing) return sendMediaError(res, 404, "Video tidak ditemukan.");
      console.error("Could not stream uploaded video from Supabase:", details);
      return sendMediaError(res, 502, "Video tidak dapat dimuat saat ini.");
    }

    const responseHeaders = { ...noStoreMediaHeaders };
    for (const headerName of ["accept-ranges", "content-length", "content-range", "content-type", "etag", "last-modified"]) {
      const value = sourceResponse.headers.get(headerName);
      if (value) responseHeaders[headerName] = value;
    }
    if (!responseHeaders["accept-ranges"]) responseHeaders["accept-ranges"] = "bytes";
    res.status(sourceResponse.status).set(responseHeaders);
    if (req.method === "HEAD" || !sourceResponse.body) return res.end();

    const mediaStream = Readable.fromWeb(sourceResponse.body);
    mediaStream.once("error", (streamError) => {
      console.error("Uploaded video stream failed:", streamError.message);
      if (res.headersSent) res.destroy();
      else sendMediaError(res, 502, "Video tidak dapat dimuat saat ini.");
    });
    return mediaStream.pipe(res);
  } catch (error) {
    console.error("Could not stream uploaded video:", error.message);
    return sendMediaError(res, 502, "Video tidak dapat dimuat saat ini.");
  }
}

app.get("/health", async (_req, res) => {
  const { error } = await supabase.from("video_likes").select("video_key").limit(1);
  if (error) {
    console.error("Supabase health check failed:", error.message);
    return res.status(503).json({ status: "error", error: "Supabase is not reachable or configured." });
  }
  const { error: commentsError } = await supabase.from("video_comments").select("id").limit(1);
  if (commentsError) {
    console.error("Supabase comments health check failed:", commentsError.message);
    return res.status(503).json({ status: "error", error: "Supabase comments table is not ready." });
  }
  const { error: videosError } = await supabase.from("user_videos").select("id").limit(1);
  if (videosError) {
    console.error("Supabase uploaded videos health check failed:", videosError.message);
    return res.status(503).json({ status: "error", error: "Supabase uploaded videos table is not ready." });
  }
  return res.json({ status: "ok" });
});

app.get("/api/liked-videos", requireFirebaseUser, async (req, res) => {
  const { data, error } = await supabase
    .from("video_likes")
    .select("video_key,video_src,poster_src,collection_name,credit,created_at")
    .eq("user_id", req.firebaseUser.uid)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("Could not load liked videos:", error.message);
    return res.status(502).json({ error: "Could not load liked videos from Supabase." });
  }
  return res.json(data);
});

app.post("/api/liked-videos", requireFirebaseUser, async (req, res) => {
  const records = Array.isArray(req.body) ? req.body : [req.body];
  if (records.length === 0 || records.length > 100) {
    return res.status(400).json({ error: "Send between 1 and 100 liked videos." });
  }

  const rows = records.map((record) => toLikeRow(record, req.firebaseUser.uid));
  if (rows.some((row) => row === null)) {
    return res.status(400).json({ error: "A video record is invalid or exceeds the allowed field lengths." });
  }

  const { error } = await supabase
    .from("video_likes")
    .upsert(rows, { onConflict: "user_id,video_key" });
  if (error) {
    console.error("Could not save liked videos:", error.message);
    return res.status(502).json({ error: "Could not save liked videos to Supabase." });
  }
  return res.status(204).end();
});

app.delete("/api/liked-videos", requireFirebaseUser, async (req, res) => {
  const videoKey = req.query.video_key;
  if (typeof videoKey !== "string" || videoKey.length === 0 || videoKey.length > 1024) {
    return res.status(400).json({ error: "A valid video_key query parameter is required." });
  }

  const { error } = await supabase
    .from("video_likes")
    .delete()
    .eq("user_id", req.firebaseUser.uid)
    .eq("video_key", videoKey);
  if (error) {
    console.error("Could not remove liked video:", error.message);
    return res.status(502).json({ error: "Could not remove liked video from Supabase." });
  }
  return res.status(204).end();
});

app.get("/api/videos", async (req, res) => {
  res.set("Cache-Control", "no-store");
  if (typeof req.query.media === "string") return streamUploadedVideo(req, res);

  const searchTerm = typeof req.query.search === "string"
    ? req.query.search.trim().replace(/\s+/g, " ").slice(0, 120)
    : "";
  if (typeof req.query.search === "string" && !searchTerm) {
    return res.status(400).json({ error: "Search text cannot be empty." });
  }
  if (searchTerm.toLowerCase() === "video hentai" && !hasValidHumanCheckCookie(req)) {
    return res.status(403).json({ error: "Verifikasi Cloudflare diperlukan untuk pencarian ini." });
  }

  try {
    let records;
    if (searchTerm) {
      records = await searchUploadedVideos(searchTerm);
    } else {
      const { data, error } = await supabase
        .from("user_videos")
        .select("id,user_id,title,creator_name,creator_photo_url,account_name,account_photo_url,hashtags,poster_url,video_url,storage_path,created_at")
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) {
        console.error("Could not load uploaded videos:", error.message);
        return res.status(502).json({ error: "Could not load uploaded videos from Supabase." });
      }
      records = data || [];
    }
    const videos = await removeVideosWithoutStorageFiles(records);
    return res.json(videos);
  } catch (storageError) {
    console.error("Could not search uploaded videos:", storageError.message);
    return res.status(502).json({ error: "Could not search uploaded videos in Supabase." });
  }
});

app.post("/api/turnstile/verify", async (req, res) => {
  const secret = process.env.CLOUDFLARE_TURNSTILE_SECRET_KEY;
  if (!secret) {
    return res.status(503).json({ error: "Cloudflare Turnstile belum dikonfigurasi di backend." });
  }
  const token = typeof req.body?.token === "string" ? req.body.token.trim() : "";
  if (!token || token.length > 2048) {
    return res.status(400).json({ error: "Token verifikasi Cloudflare tidak valid." });
  }

  try {
    const verificationResponse = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ secret, response: token })
    });
    if (!verificationResponse.ok) {
      console.error("Cloudflare Turnstile returned:", verificationResponse.status);
      return res.status(502).json({ error: "Cloudflare tidak dapat memverifikasi saat ini." });
    }

    const verification = await verificationResponse.json();
    if (verification?.success !== true || verification.action !== "open-hentai") {
      return res.status(403).json({ error: "Verifikasi Cloudflare gagal. Centang ulang untuk mencoba lagi." });
    }
    const humanCheck = createHumanCheckCookie();
    if (!humanCheck) {
      return res.status(503).json({ error: "Secret sesi verifikasi belum dikonfigurasi di backend." });
    }
    res.setHeader(
      "Set-Cookie",
      `${humanCheckCookieName}=${humanCheck.value}; Max-Age=600; Path=/; HttpOnly; SameSite=Lax${process.env.NODE_ENV === "production" ? "; Secure" : ""}`
    );
    return res.json({ success: true });
  } catch (error) {
    console.error("Could not verify Cloudflare Turnstile:", error.message);
    return res.status(502).json({ error: "Cloudflare tidak dapat memverifikasi saat ini." });
  }
});

app.post(
  "/api/videos",
  requireFirebaseUser,
  express.raw({ type: "video/mp4", limit: maxVideoBytes }),
  async (req, res) => {
    const title = typeof req.query.title === "string" ? req.query.title.trim() : "";
    const hashtags = typeof req.query.hashtags === "string"
      ? req.query.hashtags.trim().replace(/\s+/g, " ").slice(0, 300)
      : "";
    const creatorName = typeof req.query.creator_name === "string" &&
      req.query.creator_name.trim()
      ? req.query.creator_name.trim().replace(/\s+/g, " ").slice(0, 600)
      : typeof req.firebaseUser.displayName === "string" && req.firebaseUser.displayName.trim()
        ? req.firebaseUser.displayName.trim().replace(/\s+/g, " ").slice(0, 600)
        : "Pengunjung";
    const creatorPhotoUrl = typeof req.query.creator_photo_url === "string"
      ? req.query.creator_photo_url.trim().slice(0, 2048)
      : req.firebaseUser.photoURL || "";
    const accountName = typeof req.query.account_name === "string"
      ? req.query.account_name.trim().replace(/\s+/g, " ").slice(0, 600)
      : req.firebaseUser.displayName || "";
    const accountPhotoUrl = typeof req.query.account_photo_url === "string"
      ? req.query.account_photo_url.trim().slice(0, 2048)
      : req.firebaseUser.photoURL || "";
    if (!Buffer.isBuffer(req.body) || req.body.length === 0 || req.body.length > maxVideoBytes) {
      return res.status(400).json({ error: "Pilih file MP4 hasil kompresi dengan ukuran maksimal 10 MB." });
    }
    if (title.length === 0 || title.length > 120) {
      return res.status(400).json({ error: "Judul video wajib diisi (maksimal 120 karakter)." });
    }
    if (creatorName.length === 0 || creatorName.length > 600) {
      return res.status(400).json({ error: "Nama Creator wajib diisi (maksimal 600 karakter)." });
    }

    const storagePath = `${req.firebaseUser.uid}/${randomUUID()}.mp4`;
    const { error: uploadError } = await supabase.storage
      .from(videoBucket)
      .upload(storagePath, req.body, { cacheControl: "0", contentType: "video/mp4", upsert: false });
    if (uploadError) {
      console.error("Could not upload video to Supabase Storage:", uploadError.message);
      return res.status(502).json({ error: "Could not upload video to Supabase Storage." });
    }

    const videoUrl = supabase.storage.from(videoBucket).getPublicUrl(storagePath).data.publicUrl;
    const { data, error } = await supabase
      .from("user_videos")
      .insert({
        user_id: req.firebaseUser.uid,
        title,
        creator_name: creatorName,
        hashtags,
        storage_path: storagePath,
        video_url: videoUrl
      })
      .select("id,user_id,title,creator_name,creator_photo_url,account_name,account_photo_url,hashtags,poster_url,video_url,created_at")
      .single();

    if (error) {
      const { error: cleanupError } = await supabase.storage.from(videoBucket).remove([storagePath]);
      if (cleanupError) {
        console.error("Could not remove video after metadata save failed:", cleanupError.message);
      }
      console.error("Could not save uploaded video metadata:", error.message);
      return res.status(502).json({ error: "Could not save uploaded video metadata to Supabase." });
    }
    if (creatorPhotoUrl) {
      const { error: photoError } = await supabase
        .from("user_videos")
        .update({
          creator_photo_url: creatorPhotoUrl || null,
          account_name: accountName,
          account_photo_url: accountPhotoUrl || null
        })
        .eq("id", data.id);
      if (photoError) console.warn("Could not save uploader photo:", photoError.message);
    }
    return res.status(201).json(data);
  }
);

app.post(
  "/api/video-thumbnails",
  requireFirebaseUser,
  express.raw({ type: "image/jpeg", limit: 2 * 1024 * 1024 }),
  async (req, res) => {
    const mediaId = typeof req.query.media === "string" ? req.query.media : "";
    if (!mediaId || mediaId.length > 64) {
      return res.status(400).json({ error: "ID video tidak valid." });
    }
    if (!Buffer.isBuffer(req.body) || req.body.length === 0 || req.body.length > 2 * 1024 * 1024) {
      return res.status(400).json({ error: "Thumbnail JPEG tidak valid." });
    }

    const { data: record, error: lookupError } = await supabase
      .from("user_videos")
      .select("id,user_id")
      .eq("id", mediaId)
      .eq("user_id", req.firebaseUser.uid)
      .single();
    if (lookupError || !record) {
      return res.status(404).json({ error: "Video tidak ditemukan." });
    }

    const posterPath = `${req.firebaseUser.uid}/${randomUUID()}.jpg`;
    const { error: uploadError } = await supabase.storage
      .from(videoBucket)
      .upload(posterPath, req.body, { cacheControl: "0", contentType: "image/jpeg", upsert: false });
    if (uploadError) {
      return res.status(502).json({ error: "Could not upload video thumbnail to Supabase Storage." });
    }

    const posterUrl = supabase.storage.from(videoBucket).getPublicUrl(posterPath).data.publicUrl;
    const metadataUpdate = await supabase
      .from("user_videos")
      .update({ poster_url: posterUrl })
      .eq("id", record.id);
    if (metadataUpdate.error && metadataUpdate.error.code === "42703") {
      return res.status(200).json({ poster_url: posterUrl });
    }
    if (metadataUpdate.error) {
      await supabase.storage.from(videoBucket).remove([posterPath]);
      return res.status(502).json({ error: "Could not save video thumbnail metadata." });
    }
    return res.status(200).json({ poster_url: posterUrl });
  }
);

app.get("/api/comments", async (req, res) => {
  const videoKey = req.query.video_key;
  if (typeof videoKey !== "string" || videoKey.length === 0 || videoKey.length > 1024) {
    return res.status(400).json({ error: "A valid video_key query parameter is required." });
  }

  const { data, error } = await supabase
    .from("video_comments")
    .select("author_name,content,created_at")
    .eq("video_key", videoKey)
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) {
    console.error("Could not load comments:", error.message);
    return res.status(502).json({ error: "Could not load comments from Supabase." });
  }
  return res.json(data);
});

app.post("/api/comments", requireFirebaseUser, async (req, res) => {
  const { video_key: videoKey, content } = req.body || {};
  if (
    typeof videoKey !== "string" ||
    videoKey.length === 0 ||
    videoKey.length > 1024 ||
    typeof content !== "string" ||
    content.trim().length === 0 ||
    content.length > 1000
  ) {
    return res.status(400).json({ error: "Komentar harus berisi 1–1000 karakter dan memiliki video_key yang valid." });
  }

  const { error } = await supabase.from("video_comments").insert({
    user_id: req.firebaseUser.uid,
    video_key: videoKey,
    author_name: req.firebaseUser.displayName || "Pengunjung",
    content: content.trim()
  });
  if (error) {
    console.error("Could not save comment:", error.message);
    return res.status(502).json({ error: "Could not save comment to Supabase." });
  }
  return res.status(204).end();
});

app.use((error, _req, res, _next) => {
  console.error("Backend request failed:", error.message);
  if (res.headersSent) return;
  if (error.type === "entity.too.large") {
    return res.status(413).json({ error: "Ukuran video hasil kompresi melebihi batas 10 MB." });
  }
  const status = error.message.includes("CORS configuration") ? 403 : 500;
  return res.status(status).json({ error: status === 403 ? error.message : "Internal backend error." });
});

app.listen(port, "0.0.0.0", () => {
  console.log(`Video backend listening on port ${port}.`);
});
