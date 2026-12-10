import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

interface ChatMessage {
  id: string;
  speaker: string;
  text: string;
}

const MAX_BYTES = 25 * 1024 * 1024; // 25 MB OpenAI limit

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function normalizeSpeakerLabels(rawSegments: { speaker?: string; text?: string }[]): ChatMessage[] {
  const speakerMap = new Map<string, string>();
  let nextSpeakerNum = 1;
  const merged: ChatMessage[] = [];

  for (const seg of rawSegments) {
    const cleanText = (seg.text || "").trim();
    if (!cleanText) continue;

    const rawKey = (seg.speaker || "speaker_0").trim();
    if (!speakerMap.has(rawKey)) {
      speakerMap.set(rawKey, `Speaker ${nextSpeakerNum++}`);
    }
    const label = speakerMap.get(rawKey)!;

    const prev = merged[merged.length - 1];
    if (prev && prev.speaker === label) {
      prev.text = `${prev.text} ${cleanText}`.trim();
    } else {
      merged.push({
        id: crypto.randomUUID(),
        speaker: label,
        text: cleanText,
      });
    }
  }

  return merged;
}

async function segmentTextWithGPT(rawText: string, apiKey: string): Promise<ChatMessage[]> {
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      temperature: 0.1,
      response_format: {
        type: "json_schema",
        json_schema: {
          name: "chat_transcript",
          strict: true,
          schema: {
            type: "object",
            properties: {
              messages: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    speaker: { type: "string" },
                    text: { type: "string" },
                  },
                  required: ["speaker", "text"],
                  additionalProperties: false,
                },
              },
            },
            required: ["messages"],
            additionalProperties: false,
          },
        },
      },
      messages: [
        {
          role: "system",
          content:
            "Split this audio transcript into natural conversational turns between speakers labeled 'Speaker 1', 'Speaker 2', etc. If only one person is speaking, use 'Speaker 1'. Preserve exact spoken words.",
        },
        { role: "user", content: rawText },
      ],
    }),
  });

  if (!res.ok) {
    return [{ id: crypto.randomUUID(), speaker: "Speaker 1", text: rawText.trim() }];
  }

  const data = await res.json();
  const parsed = JSON.parse(data.choices?.[0]?.message?.content || '{"messages":[]}');
  return (parsed.messages || [])
    .filter((m: { text?: string }) => m.text && m.text.trim())
    .map((m: { speaker: string; text: string }) => ({
      id: crypto.randomUUID(),
      speaker: m.speaker || "Speaker 1",
      text: m.text.trim(),
    }));
}

function buildStreamingMultipartBody(
  audioStream: ReadableStream<Uint8Array>,
  fileName: string,
  mimeType: string,
  fields: Record<string, string>,
  boundary: string
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();

  let preamble = "";
  for (const [key, value] of Object.entries(fields)) {
    preamble += `--${boundary}\r\n`;
    preamble += `Content-Disposition: form-data; name="${key}"\r\n\r\n`;
    preamble += `${value}\r\n`;
  }
  const safeFileName = fileName.replace(/["\r\n]/g, "_");
  preamble += `--${boundary}\r\n`;
  preamble += `Content-Disposition: form-data; name="file"; filename="${safeFileName}"\r\n`;
  preamble += `Content-Type: ${mimeType}\r\n\r\n`;

  const epilogue = `\r\n--${boundary}--\r\n`;

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        controller.enqueue(encoder.encode(preamble));
        const reader = audioStream.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) controller.enqueue(value);
        }
        controller.enqueue(encoder.encode(epilogue));
        controller.close();
      } catch (err) {
        controller.error(err);
      }
    },
  });
}

async function streamToOpenAI(
  publicUrl: string,
  fileName: string,
  fields: Record<string, string>,
  apiKey: string
): Promise<{ response?: Response; errorResponse?: Response }> {
  const storageRes = await fetch(publicUrl);
  if (!storageRes.ok || !storageRes.body) {
    return {
      errorResponse: jsonResponse(
        { error: `Could not fetch audio from storage (${storageRes.status}).` },
        400
      ),
    };
  }

  const contentLength = Number(storageRes.headers.get("content-length") || "0");
  if (contentLength === 0) {
    await storageRes.body.cancel();
    return { errorResponse: jsonResponse({ error: "Audio file is empty." }, 400) };
  }
  if (contentLength > MAX_BYTES) {
    await storageRes.body.cancel();
    return { errorResponse: jsonResponse({ error: "Audio file exceeds the 25 MB limit." }, 413) };
  }

  const mimeType = storageRes.headers.get("content-type") || "audio/mp4";
  const boundary = "----SupabaseBoundary" + crypto.randomUUID().replace(/-/g, "");
  const streamBody = buildStreamingMultipartBody(
    storageRes.body,
    fileName,
    mimeType,
    fields,
    boundary
  );

  const response = await fetch("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": `multipart/form-data; boundary=${boundary}`,
    },
    body: streamBody,
  });

  return { response };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const apiKey = Deno.env.get("OPENAI_API_KEY");
    if (!apiKey) {
      return jsonResponse({ error: "OPENAI_API_KEY is not configured in Supabase Secrets." }, 500);
    }

    const body = await req.json();
    const storagePath = (body.storage_path || "").trim();
    if (!storagePath) {
      return jsonResponse({ error: "Missing 'storage_path' in JSON body." }, 400);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const encodedPath = storagePath
      .split("/")
      .map((part: string) => encodeURIComponent(part))
      .join("/");
    const publicUrl = `${supabaseUrl}/storage/v1/object/public/audio-recordings/${encodedPath}`;
    const fileName = storagePath.split("/").pop() || "audio.m4a";

    // 1. Primary: Speaker diarization model (streamed directly)
    const primary = await streamToOpenAI(
      publicUrl,
      fileName,
      {
        model: "gpt-4o-transcribe-diarize",
        response_format: "diarized_json",
        chunking_strategy: "auto",
      },
      apiKey
    );

    if (primary.errorResponse) return primary.errorResponse;

    if (primary.response && primary.response.ok) {
      const diarizeData = await primary.response.json();
      const segments = Array.isArray(diarizeData.segments) ? diarizeData.segments : [];
      const messages = normalizeSpeakerLabels(segments);

      if (messages.length > 0) {
        return jsonResponse({ messages, model_used: "gpt-4o-transcribe-diarize" });
      }
      if (typeof diarizeData.text === "string" && diarizeData.text.trim()) {
        const messages = await segmentTextWithGPT(diarizeData.text, apiKey);
        return jsonResponse({ messages, model_used: "gpt-4o-transcribe-diarize+gpt-4o-mini" });
      }
    } else if (primary.response) {
      await primary.response.text(); // Drain body before fallback
    }

    // 2. Fallback: gpt-4o-transcribe + speaker segmentation (streamed directly)
    const fallback = await streamToOpenAI(
      publicUrl,
      fileName,
      {
        model: "gpt-4o-transcribe",
        response_format: "json",
      },
      apiKey
    );

    if (fallback.errorResponse) return fallback.errorResponse;

    if (!fallback.response || !fallback.response.ok) {
      const errText = fallback.response ? await fallback.response.text() : "Unknown error";
      return jsonResponse(
        { error: "OpenAI transcription failed.", details: errText },
        fallback.response?.status || 502
      );
    }

    const fallbackData = await fallback.response.json();
    const rawText = (fallbackData.text || "").trim();

    if (!rawText) {
      return jsonResponse({ error: "No speech detected in the audio recording." }, 422);
    }

    const messages = await segmentTextWithGPT(rawText, apiKey);
    return jsonResponse({ messages, model_used: "gpt-4o-transcribe+gpt-4o-mini" });
  } catch (err) {
    return jsonResponse({ error: "Internal server error.", details: String(err) }, 500);
  }
});