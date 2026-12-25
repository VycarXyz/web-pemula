const jsonHeaders = {
  "Cache-Control": "no-store",
  "Content-Type": "application/json; charset=utf-8"
};

function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: jsonHeaders });
}

export async function onRequestPost({ request, env }) {
  const secret = env.CLOUDFLARE_TURNSTILE_SECRET_KEY;
  if (!secret) {
    return jsonResponse({ error: "Cloudflare Turnstile belum dikonfigurasi di backend." }, 503);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Request verifikasi Cloudflare tidak valid." }, 400);
  }
  const token = typeof body?.token === "string" ? body.token.trim() : "";
  if (!token || token.length > 2048) {
    return jsonResponse({ error: "Token verifikasi Cloudflare tidak valid." }, 400);
  }

  try {
    const verificationResponse = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ secret, response: token })
    });
    if (!verificationResponse.ok) {
      console.error("Cloudflare Turnstile returned:", verificationResponse.status);
      return jsonResponse({ error: "Cloudflare tidak dapat memverifikasi saat ini." }, 502);
    }

    const verification = await verificationResponse.json();
    if (verification?.success !== true || verification.action !== "open-hentai") {
      return jsonResponse({ error: "Verifikasi Cloudflare gagal. Centang ulang untuk mencoba lagi." }, 403);
    }
    const secret = env.TURNSTILE_ACCESS_SECRET || env.CLOUDFLARE_TURNSTILE_SECRET_KEY;
    if (!secret) {
      return jsonResponse({ error: "Secret sesi verifikasi belum dikonfigurasi." }, 503);
    }
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw",
      encoder.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );
    const expires = Date.now() + 10 * 60 * 1000;
    const payload = `${expires}.${crypto.randomUUID()}`;
    const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));
    const signatureText = btoa(String.fromCharCode(...new Uint8Array(signature)))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    const headers = new Headers(jsonHeaders);
    headers.append(
      "Set-Cookie",
      `vyshort_human_check=${payload}.${signatureText}; Max-Age=600; Path=/; HttpOnly; Secure; SameSite=Lax`
    );
    return new Response(JSON.stringify({ success: true }), { status: 200, headers });
  } catch (error) {
    console.error("Could not verify Cloudflare Turnstile:", error.message);
    return jsonResponse({ error: "Cloudflare tidak dapat memverifikasi saat ini." }, 502);
  }
}
