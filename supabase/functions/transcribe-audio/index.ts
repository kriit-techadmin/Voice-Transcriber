import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const MAX_BYTES = 25 * 1024 * 1024; // 25 MB OpenAI hard limit
const MODEL_NAME = "gpt-4o-transcribe-diarize";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function formatSpeakerLabel(rawSpeaker: string | undefined, speakerMap: Map<string, string>): string {
  const key = (rawSpeaker || "0").trim();
  if (!key) return "Speaker 1";

  if (/^Speaker\s+\d+$/i.test(key)) {
    return key.replace(/^speaker/i, "Speaker");
  }

  let mapped = speakerMap.get(key);
  if (!mapped) {
    mapped = `Speaker ${speakerMap.size + 1}`;
    speakerMap.set(key, mapped);
  }
  return mapped;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const openAiKey = Deno.env.get("OPENAI_API_KEY");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");

    if (!openAiKey) {
      return jsonResponse({ error: "OPENAI_API_KEY is not configured in Supabase Secrets." }, 500);
    }

    const body = await req.json();
    const storagePath = (body.storage_path || "").trim();

    if (!storagePath) {
      return jsonResponse({ error: "Missing storage_path in request body." }, 400);
    }

    // 1. Download staged audio file from Supabase Storage temp/
    const encodedPath = storagePath
      .split("/")
      .map((part: string) => encodeURIComponent(part))
      .join("/");
    const publicUrl = `${supabaseUrl}/storage/v1/object/public/audio-recordings/${encodedPath}`;

    const storageRes = await fetch(publicUrl);
    if (!storageRes.ok) {
      return jsonResponse(
        { error: `Could not read staged audio file (${storageRes.status}).` },
        400
      );
    }

    const audioBlob = await storageRes.blob();
    if (audioBlob.size === 0) {
      return jsonResponse({ error: "Uploaded audio file is empty." }, 400);
    }
    if (audioBlob.size > MAX_BYTES) {
      return jsonResponse({ error: "Audio file exceeds the 25 MB OpenAI limit." }, 413);
    }

    // Extract clean filename (strip leading UUID prefix if present)
    const rawSegment = storagePath.split("/").pop() || "recording.mp3";
    const fileName = rawSegment.replace(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-/i,
      ""
    ) || "recording.mp3";

    // 2. Call OpenAI Diarization API with exponential backoff + jitter on 429 / 5xx
    let openAiRes: Response | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      const formData = new FormData();
      formData.append("file", audioBlob, fileName);
      formData.append("model", MODEL_NAME);
      formData.append("response_format", "diarized_json");
      formData.append("chunking_strategy", "auto");

      openAiRes = await fetch("https://api.openai.com/v1/audio/transcriptions", {
        method: "POST",
        headers: { Authorization: `Bearer ${openAiKey}` },
        body: formData,
      });

      if (openAiRes.ok) break;

      if ((openAiRes.status === 429 || openAiRes.status >= 500) && attempt < 2) {
        const backoffMs = Math.pow(2, attempt) * 1000 + Math.floor(Math.random() * 1000);
        await sleep(backoffMs);
        continue;
      }
      break;
    }

    if (!openAiRes || !openAiRes.ok) {
      const errText = openAiRes ? await openAiRes.text() : "No response from OpenAI";
      return jsonResponse(
        { error: "OpenAI transcription failed.", details: errText },
        openAiRes?.status || 502
      );
    }

    // 3. Normalize diarized segments into speaker chat messages
    const result = await openAiRes.json();
    const speakerMap = new Map<string, string>();
    const rawSegments = Array.isArray(result.segments) ? result.segments : [];

    const messages = rawSegments
      .filter((seg: { text?: string }) => typeof seg.text === "string" && seg.text.trim().length > 0)
      .map((seg: { speaker?: string; text: string }) => ({
        id: crypto.randomUUID(),
        speaker: formatSpeakerLabel(seg.speaker, speakerMap),
        text: seg.text.trim(),
      }));

    if (messages.length === 0 && typeof result.text === "string" && result.text.trim().length > 0) {
      messages.push({
        id: crypto.randomUUID(),
        speaker: "Speaker 1",
        text: result.text.trim(),
      });
    }

    return jsonResponse({
      messages,
      model_used: MODEL_NAME,
    });
  } catch (err) {
    return jsonResponse({ error: "Internal server error.", details: String(err) }, 500);
  }
});