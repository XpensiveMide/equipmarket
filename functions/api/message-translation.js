const SUPABASE_URL = "https://ceddpmvwujfjsfxmakis.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_LoBKOyhhOIPxw834ZpqQSA_D8ffod6m";
const SUPPORTED_LANGUAGES = new Set(["en","es","fr","pt","de","it","ar","zh","ja","ko","ha","sw","yo"]);
const NO_STORE = { "Cache-Control": "no-store", "Content-Type": "application/json; charset=utf-8" };

function fail(status, message) {
  return new Response(JSON.stringify({ error: message }), { status, headers: NO_STORE });
}

async function supabaseRows(path, authorization, method = "GET", body) {
  const response = await fetch(SUPABASE_URL + path, {
    method,
    headers: {
      "Authorization": authorization,
      "apikey": SUPABASE_ANON_KEY,
      "Content-Type": "application/json",
      "Accept": "application/json",
      "Prefer": method === "POST" ? "return=minimal" : "return=representation"
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  if (!response.ok) throw new Error("Supabase request failed");
  return response.status === 204 ? null : response.json();
}

function audioToBase64(bytes) {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

async function detectLanguage(AI, text) {
  const result = await AI.run("@cf/google/gemma-4-26b-a4b-it", {
    messages: [
      {
        role: "system",
        content: "Identify the main language of the supplied text. Reply with exactly one lowercase language code from this list only: en, es, fr, pt, de, it, ar, zh, ja, ko, ha, sw, yo. If the language is not in the list or cannot be identified, reply unsupported. Do not explain."
      },
      { role: "user", content: text.slice(0, 1800) }
    ],
    max_tokens: 16,
    temperature: 0,
    chat_template_kwargs: { enable_thinking: false }
  });
  const code = String(result?.response || result?.choices?.[0]?.message?.content || "").trim().toLowerCase();
  if (!SUPPORTED_LANGUAGES.has(code)) throw new Error("This message language is not supported for automatic translation yet.");
  return code;
}

async function translateText(AI, text, sourceLanguage, targetLanguage) {
  if (sourceLanguage === targetLanguage) return text;
  const result = await AI.run("@cf/meta/m2m100-1.2b", {
    text,
    source_lang: sourceLanguage,
    target_lang: targetLanguage
  });
  const translated = String(result?.translated_text || "").trim();
  if (!translated) throw new Error("The translation service returned an empty result.");
  return translated;
}

export async function onRequestPost({ request, env }) {
  if (request.headers.get("Origin")) {
    try {
      if (new URL(request.headers.get("Origin")).origin !== new URL(request.url).origin) {
        return fail(403, "Cross-origin requests are not allowed.");
      }
    } catch {
      return fail(403, "Invalid request origin.");
    }
  }

  const authorization = request.headers.get("Authorization") || "";
  if (!authorization.startsWith("Bearer ")) return fail(401, "Sign in to translate messages.");

  if (!env.AI) return fail(503, "Message translation is not configured yet.");

  let failureStage = "request validation";
  try {
    failureStage = "session validation";
    const authResponse = await fetch(SUPABASE_URL + "/auth/v1/user", {
      headers: { "Authorization": authorization, "apikey": SUPABASE_ANON_KEY }
    });
    if (!authResponse.ok) return fail(401, "Your session is invalid or expired.");
    const authUser = await authResponse.json();
    if (!authUser?.id) return fail(401, "Your session is invalid or expired.");

    const isForm = (request.headers.get("Content-Type") || "").toLowerCase().includes("multipart/form-data");
    let messageId = "";
    let attachmentId = "";
    let requestedTargetLanguage = "";
    let audioFile = null;
    let mode = "text";

    if (isForm) {
      const form = await request.formData();
      messageId = String(form.get("messageId") || "");
      attachmentId = String(form.get("attachmentId") || "");
      requestedTargetLanguage = String(form.get("targetLanguage") || "").trim().toLowerCase();
      audioFile = form.get("audio");
      mode = "voice";
      if (!(audioFile instanceof File)) return fail(400, "The voice-note audio is missing.");
      if (audioFile.size < 1 || audioFile.size > 8 * 1024 * 1024) {
        return fail(413, "For transcription, voice-note audio must be 8 MB or smaller. The original recording is unchanged.");
      }
      if (!/^audio\/(webm|ogg|mp4|mpeg|wav|aac|x-m4a)/i.test(audioFile.type)) {
        return fail(415, "This voice-note audio format is not supported for transcription.");
      }
    } else {
      const body = await request.json().catch(() => null);
      messageId = String(body?.messageId || "");
      requestedTargetLanguage = String(body?.targetLanguage || "").trim().toLowerCase();
    }

    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(messageId)) {
      return fail(400, "A valid message was not supplied.");
    }

    failureStage = "message access check";
    const messages = await supabaseRows(
      "/rest/v1/messages?id=eq." + encodeURIComponent(messageId) + "&select=id,message,sender_id,recipient_id,listing_id",
      authorization
    );
    const message = Array.isArray(messages) ? messages[0] : null;
    if (!message || (message.sender_id !== authUser.id && message.recipient_id !== authUser.id)) {
      return fail(404, "This message is unavailable to your account.");
    }

    failureStage = "translation usage check";
    const limitResponse = await fetch(SUPABASE_URL + "/rest/v1/rpc/consume_message_ai_request", {
      method: "POST",
      headers: {
        "Authorization": authorization,
        "apikey": SUPABASE_ANON_KEY,
        "Content-Type": "application/json"
      },
      body: "{}"
    });
    if (!limitResponse.ok) return fail(503, "The translation usage limit could not be checked. Please try again.");
    if (await limitResponse.json() !== true) {
      return new Response(JSON.stringify({ error: "You've reached the translation limit of 30 requests per 10 minutes. Please try again shortly." }), {
        status: 429,
        headers: { ...NO_STORE, "Retry-After": "600" }
      });
    }

    let sourceText = String(message.message || "");
    if (mode === "voice") {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(attachmentId)) {
        return fail(400, "A valid voice-note attachment was not supplied.");
      }
      failureStage = "voice-note access check";
      const attachments = await supabaseRows(
        "/rest/v1/message_attachments?id=eq." + encodeURIComponent(attachmentId) +
          "&message_id=eq." + encodeURIComponent(messageId) +
          "&select=id,message_id,sender_id,recipient_id,mime_type",
        authorization
      );
      const attachment = Array.isArray(attachments) ? attachments[0] : null;
      if (!attachment || attachment.sender_id !== message.sender_id || attachment.recipient_id !== message.recipient_id) {
        return fail(404, "This voice note is unavailable to your account.");
      }
      failureStage = "voice-note transcription";
      const bytes = new Uint8Array(await audioFile.arrayBuffer());
      const transcription = await env.AI.run("@cf/openai/whisper-large-v3-turbo", {
        audio: audioToBase64(bytes),
        task: "transcribe"
      });
      sourceText = String(transcription?.text || "").trim();
      if (!sourceText) return fail(422, "No clear speech could be transcribed from this voice note.");
    } else {
      if (!sourceText || sourceText.length > 3000 || sourceText === "🎙 Voice note") {
        return fail(422, "This message does not contain text that can be translated.");
      }
    }

    failureStage = "translation language preference";
    const preferences = await supabaseRows(
      "/rest/v1/user_preferences?user_id=eq." + encodeURIComponent(authUser.id) + "&select=preferred_language",
      authorization
    );
    const preferredLanguage = String(preferences?.[0]?.preferred_language || "en");
    const targetLanguage = requestedTargetLanguage || preferredLanguage;
    if (!SUPPORTED_LANGUAGES.has(targetLanguage)) return fail(400, "Choose a supported translation language.");

    failureStage = "source-language detection";
    const sourceLanguage = await detectLanguage(env.AI, sourceText);
    failureStage = "text translation";
    const translatedText = await translateText(env.AI, sourceText, sourceLanguage, targetLanguage);
    return new Response(JSON.stringify({
      mode,
      originalText: sourceText,
      translatedText,
      sourceLanguage,
      targetLanguage
    }), { status: 200, headers: NO_STORE });
  } catch (error) {
    const message = String(error?.message || "");
    if (message.includes("not supported for automatic translation")) return fail(422, message);
    console.error("Message translation request failed:", {
      stage: failureStage,
      message: message || "Unknown error"
    });
    return fail(502, "Translation is temporarily unavailable. Your original message and voice note are safe.");
  }
}
