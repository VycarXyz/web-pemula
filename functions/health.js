const jsonHeaders = {
  "Cache-Control": "no-store",
  "Content-Type": "application/json; charset=utf-8"
};

export async function onRequestGet({ env }) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) {
    return new Response(JSON.stringify({ status: "error", error: "Supabase is not configured." }), {
      status: 500,
      headers: jsonHeaders
    });
  }

  try {
    const projectUrl = new URL(env.SUPABASE_URL);
    if (projectUrl.protocol !== "https:") throw new Error("Supabase URL must use HTTPS.");
    const headers = {
      apikey: env.SUPABASE_SECRET_KEY,
      Authorization: `Bearer ${env.SUPABASE_SECRET_KEY}`
    };
    const response = await fetch(`${projectUrl.origin}/rest/v1/video_likes?select=video_key&limit=1`, {
      headers
    });
    if (!response.ok) {
      console.error("Supabase health check failed:", await response.text());
      return new Response(JSON.stringify({ status: "error", error: "Supabase connection failed." }), {
        status: 503,
        headers: jsonHeaders
      });
    }
    const commentsResponse = await fetch(`${projectUrl.origin}/rest/v1/video_comments?select=id&limit=1`, {
      headers
    });
    if (!commentsResponse.ok) {
      console.error("Supabase comments health check failed:", await commentsResponse.text());
      return new Response(JSON.stringify({ status: "error", error: "Supabase comments table is not ready." }), {
        status: 503,
        headers: jsonHeaders
      });
    }
    const videosResponse = await fetch(`${projectUrl.origin}/rest/v1/user_videos?select=id&limit=1`, {
      headers
    });
    if (!videosResponse.ok) {
      console.error("Supabase uploaded videos health check failed:", await videosResponse.text());
      return new Response(JSON.stringify({ status: "error", error: "Supabase uploaded videos table is not ready." }), {
        status: 503,
        headers: jsonHeaders
      });
    }
    return new Response(JSON.stringify({ status: "ok" }), { headers: jsonHeaders });
  } catch (error) {
    console.error("Supabase health check failed:", error.message);
    return new Response(JSON.stringify({ status: "error", error: "Supabase connection failed." }), {
      status: 503,
      headers: jsonHeaders
    });
  }
}
