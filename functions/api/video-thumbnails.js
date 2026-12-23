import { authenticate } from "../_utils/firebase-auth.js";

const jsonHeaders = {
  "Cache-Control": "no-store",
  "Content-Type": "application/json; charset=utf-8"
};

function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: jsonHeaders });
}

function getSupabase(env) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) {
    throw new Error("Supabase environment variables are not configured.");
  }
  return {
    root: new URL(env.SUPABASE_URL).origin,
    headers: {
      apikey: env.SUPABASE_SECRET_KEY,
      Authorization: `Bearer ${env.SUPABASE_SECRET_KEY}`
    }
  };
}

export async function onRequestPost({ request, env }) {
  const auth = await authenticate(request, env);
  if (auth.response) return auth.response;

  const mediaId = new URL(request.url).searchParams.get("media");
  const contentType = (request.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
  if (!mediaId || mediaId.length > 64) return jsonResponse({ error: "ID video tidak valid." }, 400);
  if (contentType !== "image/jpeg") return jsonResponse({ error: "Thumbnail harus berupa JPEG." }, 400);

  let image;
  try {
    image = await request.arrayBuffer();
  } catch {
    return jsonResponse({ error: "Thumbnail tidak dapat dibaca." }, 400);
  }
  if (image.byteLength === 0 || image.byteLength > 2 * 1024 * 1024) {
    return jsonResponse({ error: "Thumbnail JPEG tidak valid." }, 400);
  }

  try {
    const { root, headers } = getSupabase(env);
    const lookupQuery = new URLSearchParams({
      select: "id,user_id",
      id: `eq.${mediaId}`,
      user_id: `eq.${auth.uid}`
    });
    const lookup = await fetch(`${root}/rest/v1/user_videos?${lookupQuery}`, { headers });
    if (!lookup.ok) return jsonResponse({ error: "Video tidak ditemukan." }, 404);
    const records = await lookup.json();
    if (!Array.isArray(records) || records.length !== 1) return jsonResponse({ error: "Video tidak ditemukan." }, 404);

    const posterPath = `${auth.uid}/${crypto.randomUUID()}.jpg`;
    const objectUrl = `${root}/storage/v1/object/user-videos/${posterPath.split("/").map(encodeURIComponent).join("/")}`;
    const upload = await fetch(objectUrl, {
      method: "POST",
      headers: {
        ...headers,
        "Content-Type": "image/jpeg",
        "Cache-Control": "max-age=0",
        "x-upsert": "false"
      },
      body: image
    });
    if (!upload.ok) return jsonResponse({ error: "Could not upload video thumbnail to Supabase Storage." }, 502);

    const posterUrl = `${root}/storage/v1/object/public/user-videos/${posterPath.split("/").map(encodeURIComponent).join("/")}`;
    const updateQuery = new URLSearchParams({
      select: "poster_url",
      id: `eq.${mediaId}`
    });
    const update = await fetch(`${root}/rest/v1/user_videos?${updateQuery}`, {
      method: "PATCH",
      headers: {
        ...headers,
        "Content-Type": "application/json",
        Prefer: "return=representation"
      },
      body: JSON.stringify({ poster_url: posterUrl })
    });
    if (!update.ok) return jsonResponse({ error: "Could not save video thumbnail metadata." }, 502);
    const updated = await update.json();
    return jsonResponse(updated[0] || { poster_url: posterUrl });
  } catch (error) {
    console.error("Could not save video thumbnail:", error.message);
    return jsonResponse({ error: "Could not connect to Supabase." }, 502);
  }
}
