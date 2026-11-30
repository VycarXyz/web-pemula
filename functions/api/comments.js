import { authenticate } from "../_utils/firebase-auth.js";

const jsonHeaders = {
  "Cache-Control": "no-store",
  "Content-Type": "application/json; charset=utf-8"
};

function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: jsonHeaders });
}

function getTableUrl(env) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) {
    throw new Error("Supabase environment variables are not configured.");
  }
  const projectUrl = new URL(env.SUPABASE_URL);
  if (projectUrl.protocol !== "https:") throw new Error("Supabase URL must use HTTPS.");
  return `${projectUrl.origin}/rest/v1/video_comments`;
}

function supabaseHeaders(env, extraHeaders = {}) {
  return {
    apikey: env.SUPABASE_SECRET_KEY,
    Authorization: `Bearer ${env.SUPABASE_SECRET_KEY}`,
    ...extraHeaders
  };
}

async function reportSupabaseError(response, action) {
  const details = await response.text();
  console.error(`${action} failed in Supabase:`, details);
  return jsonResponse({ error: `${action} failed in Supabase (${response.status}).` }, 502);
}

export async function onRequestGet({ request, env }) {
  const videoKey = new URL(request.url).searchParams.get("video_key");
  if (!videoKey || videoKey.length > 1024) {
    return jsonResponse({ error: "A valid video_key query parameter is required." }, 400);
  }

  try {
    const query = new URLSearchParams({
      select: "author_name,content,created_at",
      video_key: `eq.${videoKey}`,
      order: "created_at.desc",
      limit: "100"
    });
    const response = await fetch(`${getTableUrl(env)}?${query}`, {
      headers: supabaseHeaders(env)
    });
    if (!response.ok) return reportSupabaseError(response, "Loading comments");
    return new Response(await response.text(), { headers: jsonHeaders });
  } catch (error) {
    console.error("Could not load comments:", error.message);
    return jsonResponse({ error: "Could not connect to Supabase." }, 502);
  }
}

export async function onRequestPost({ request, env }) {
  const auth = await authenticate(request, env);
  if (auth.response) return auth.response;

  let record;
  try {
    record = await request.json();
  } catch {
    return jsonResponse({ error: "Request body must be valid JSON." }, 400);
  }
  const videoKey = record?.video_key;
  const content = record?.content;
  if (
    typeof videoKey !== "string" ||
    videoKey.length === 0 ||
    videoKey.length > 1024 ||
    typeof content !== "string" ||
    content.trim().length === 0 ||
    content.length > 1000
  ) {
    return jsonResponse({ error: "Komentar harus berisi 1–1000 karakter dan memiliki video_key yang valid." }, 400);
  }

  try {
    const response = await fetch(getTableUrl(env), {
      method: "POST",
      headers: supabaseHeaders(env, {
        "Content-Type": "application/json",
        Prefer: "return=minimal"
      }),
      body: JSON.stringify({
        user_id: auth.uid,
        video_key: videoKey,
        author_name: auth.displayName || "Pengunjung",
        content: content.trim()
      })
    });
    if (!response.ok) return reportSupabaseError(response, "Saving comment");
    return new Response(null, { status: 204 });
  } catch (error) {
    console.error("Could not save comment:", error.message);
    return jsonResponse({ error: "Could not connect to Supabase." }, 502);
  }
}
