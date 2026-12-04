export async function onRequestPost({ request, env }) {
  const noStore = { "Cache-Control": "no-store", "Content-Type": "application/json" };
  const fail = (status, message, extraHeaders = {}) =>
    new Response(JSON.stringify({ error: message }), {
      status,
      headers: { ...noStore, ...extraHeaders }
    });

  const authorization = request.headers.get("Authorization") || "";
  if (!authorization.startsWith("Bearer ")) {
    return fail(401, "Sign in is required.");
  }

  try {
    const authCheck = await fetch("https://ceddpmvwujfjsfxmakis.supabase.co/auth/v1/user", {
      headers: {
        "Authorization": authorization,
        "apikey": "sb_publishable_LoBKOyhhOIPxw834ZpqQSA_D8ffod6m"
      }
    });
    if (!authCheck.ok) return fail(401, "Your session is invalid or expired.");

    if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) {
      return fail(503, "TURN service is not configured.");
    }

    const limitCheck = await fetch(
      "https://ceddpmvwujfjsfxmakis.supabase.co/rest/v1/rpc/consume_turn_credential_request",
      {
        method: "POST",
        headers: {
          "Authorization": authorization,
          "apikey": "sb_publishable_LoBKOyhhOIPxw834ZpqQSA_D8ffod6m",
          "Content-Type": "application/json"
        },
        body: "{}"
      }
    );
    if (!limitCheck.ok) {
      return fail(503, "Calling connection service is temporarily unavailable.");
    }

    const allowed = await limitCheck.json();
    if (allowed !== true) {
      return fail(429, "Too many calling connection requests. Please try again in 10 minutes.", {
        "Retry-After": "600"
      });
    }

    const turnResponse = await fetch(
      `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(env.TURN_KEY_ID)}/credentials/generate-ice-servers`,
      {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${env.TURN_KEY_API_TOKEN}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ ttl: 3600 })
      }
    );
    if (!turnResponse.ok) return fail(502, "Could not obtain temporary calling credentials.");

    const turnData = await turnResponse.json();
    if (!Array.isArray(turnData.iceServers) || turnData.iceServers.length === 0) {
      return fail(502, "TURN provider returned no ICE servers.");
    }

    return new Response(JSON.stringify({
      iceServers: turnData.iceServers,
      expiresIn: 3600
    }), { status: 200, headers: noStore });
  } catch {
    return fail(502, "Calling connection service is temporarily unavailable.");
  }
}