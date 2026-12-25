const firebaseKeysUrl = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const textEncoder = new TextEncoder();
const privateJsonHeaders = {
  "Cache-Control": "no-store",
  "Content-Type": "application/json; charset=utf-8"
};

function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: privateJsonHeaders });
}

function decodeBase64Url(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function decodeJsonPart(value) {
  return JSON.parse(new TextDecoder().decode(decodeBase64Url(value)));
}

async function authenticate(request, env) {
  const projectId = env.FIREBASE_PROJECT_ID;
  if (!projectId) return { response: jsonResponse({ error: "Firebase project is not configured." }, 500) };

  const tokenMatch = (request.headers.get("Authorization") || "").match(/^Bearer\s+(.+)$/i);
  if (!tokenMatch) return { response: jsonResponse({ error: "Firebase ID token is required." }, 401) };

  const tokenParts = tokenMatch[1].split(".");
  if (tokenParts.length !== 3) {
    return { response: jsonResponse({ error: "Firebase ID token is invalid." }, 401) };
  }

  let header;
  let payload;
  let signature;
  try {
    header = decodeJsonPart(tokenParts[0]);
    payload = decodeJsonPart(tokenParts[1]);
    signature = decodeBase64Url(tokenParts[2]);
  } catch {
    return { response: jsonResponse({ error: "Firebase ID token is invalid." }, 401) };
  }

  if (
    !header ||
    typeof header !== "object" ||
    header.alg !== "RS256" ||
    typeof header.kid !== "string" ||
    !payload ||
    typeof payload !== "object" ||
    Array.isArray(payload)
  ) {
    return { response: jsonResponse({ error: "Firebase ID token is invalid." }, 401) };
  }

  let keySetResponse;
  try {
    keySetResponse = await fetch(firebaseKeysUrl, { cf: { cacheTtl: 300 } });
  } catch (error) {
    console.error("Could not retrieve Firebase verification keys:", error.message);
    return { response: jsonResponse({ error: "Could not verify Firebase login right now." }, 503) };
  }
  if (!keySetResponse.ok) {
    console.error("Firebase key service returned:", keySetResponse.status);
    return { response: jsonResponse({ error: "Could not verify Firebase login right now." }, 503) };
  }

  let keySet;
  try {
    keySet = await keySetResponse.json();
  } catch (error) {
    console.error("Firebase key response was invalid:", error.message);
    return { response: jsonResponse({ error: "Could not verify Firebase login right now." }, 503) };
  }
  const jwk = keySet && Array.isArray(keySet.keys)
    ? keySet.keys.find((key) => key.kid === header.kid && key.kty === "RSA")
    : null;
  if (!jwk) return { response: jsonResponse({ error: "Firebase ID token signing key was not found." }, 401) };

  let signatureIsValid = false;
  try {
    const publicKey = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"]
    );
    signatureIsValid = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      publicKey,
      signature,
      textEncoder.encode(`${tokenParts[0]}.${tokenParts[1]}`)
    );
  } catch (error) {
    console.error("Firebase token signature verification failed:", error.message);
    return { response: jsonResponse({ error: "Could not verify Firebase login right now." }, 503) };
  }

  const now = Math.floor(Date.now() / 1000);
  if (
    !signatureIsValid ||
    payload.iss !== `https://securetoken.google.com/${projectId}` ||
    payload.aud !== projectId ||
    typeof payload.sub !== "string" ||
    payload.sub.length === 0 ||
    payload.sub.length > 128 ||
    !Number.isFinite(payload.exp) ||
    payload.exp <= now ||
    !Number.isFinite(payload.iat) ||
    payload.iat > now + 60
  ) {
    return { response: jsonResponse({ error: "Firebase ID token is invalid or expired." }, 401) };
  }

  return {
    uid: payload.sub,
    displayName: typeof payload.name === "string" ? payload.name.trim().slice(0, 600) : "",
    photoURL: typeof payload.picture === "string" ? payload.picture.slice(0, 2048) : ""
  };
}

export { authenticate };
