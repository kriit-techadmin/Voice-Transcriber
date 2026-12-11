import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function getGoogleAccessToken(): Promise<string> {
  const clientId = Deno.env.get("GOOGLE_CLIENT_ID");
  const clientSecret = Deno.env.get("GOOGLE_CLIENT_SECRET");
  const refreshToken = Deno.env.get("GOOGLE_REFRESH_TOKEN");

  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error("Google OAuth credentials are missing in Supabase Secrets.");
  }

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Failed to refresh Google access token: ${err}`);
  }

  const data = await res.json();
  return data.access_token;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const body = await req.json();
    const action = body.action;
    const accessToken = await getGoogleAccessToken();

    // ACTION 1: Stream staged file from Supabase Storage temp/ into Google Drive (with retry backoff)
    if (action === "upload") {
      const storagePath = (body.storage_path || "").trim();
      const fileName = (body.file_name || "recording.mp3").trim();
      const folderId = Deno.env.get("GOOGLE_DRIVE_FOLDER_ID");

      if (!storagePath || !folderId) {
        return jsonResponse({ error: "Missing storage_path or GOOGLE_DRIVE_FOLDER_ID." }, 400);
      }

      const supabaseUrl = Deno.env.get("SUPABASE_URL");
      const encodedPath = storagePath
        .split("/")
        .map((part: string) => encodeURIComponent(part))
        .join("/");
      const publicUrl = `${supabaseUrl}/storage/v1/object/public/audio-recordings/${encodedPath}`;

      const maxAttempts = 3;
      let lastStatus = 500;
      let lastErrText = "";

      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        const storageRes = await fetch(publicUrl);
        if (!storageRes.ok || !storageRes.body) {
          return jsonResponse({ error: `Could not read staged file (${storageRes.status}).` }, 400);
        }

        const contentLength = Number(storageRes.headers.get("content-length") || "0");
        const mimeType = storageRes.headers.get("content-type") || "audio/mpeg";
        const boundary = "----DriveBoundary" + crypto.randomUUID().replace(/-/g, "");
        const encoder = new TextEncoder();

        const metadata = JSON.stringify({ name: fileName, parents: [folderId] });
        const preamble =
          `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n` +
          `--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`;
        const epilogue = `\r\n--${boundary}--\r\n`;

        const preambleBytes = encoder.encode(preamble);
        const epilogueBytes = encoder.encode(epilogue);
        const audioStream = storageRes.body;

        const streamBody = new ReadableStream<Uint8Array>({
          async start(controller) {
            try {
              controller.enqueue(preambleBytes);
              const reader = audioStream.getReader();
              while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                if (value) controller.enqueue(value);
              }
              controller.enqueue(epilogueBytes);
              controller.close();
            } catch (err) {
              controller.error(err);
            }
          },
        });

        const headers: Record<string, string> = {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": `multipart/related; boundary=${boundary}`,
        };
        if (contentLength > 0) {
          headers["Content-Length"] = String(
            preambleBytes.byteLength + contentLength + epilogueBytes.byteLength
          );
        }

        const driveRes = await fetch(
          "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink",
          { method: "POST", headers, body: streamBody }
        );

        if (driveRes.ok) {
          const driveFile = await driveRes.json();
          // Folder-level sharing grants Viewer access automatically—no second /permissions call needed
          return jsonResponse({
            drive_file_id: driveFile.id,
            drive_file_url: driveFile.webViewLink || `https://drive.google.com/file/d/${driveFile.id}/view`,
          });
        }

        lastStatus = driveRes.status;
        lastErrText = await driveRes.text();

        // Do not retry if Google Drive storage is completely full
        if (lastErrText.includes("storageQuotaExceeded")) {
          return jsonResponse(
            {
              error: "DRIVE_QUOTA_EXCEEDED",
              message: "Google Drive storage is full. Please free up space or upgrade Drive storage.",
            },
            507
          );
        }

        // Retry on 403 rate limits or 429 Too Many Requests with exponential backoff + jitter
        if ((lastStatus === 403 || lastStatus === 429) && attempt < maxAttempts - 1) {
          const backoffMs = Math.pow(2, attempt) * 1000 + Math.floor(Math.random() * 1000);
          await sleep(backoffMs);
          continue;
        }

        break;
      }

      return jsonResponse(
        { error: "Google Drive upload failed.", details: lastErrText },
        lastStatus
      );
    }

    // ACTION 2: Delete file from Google Drive when a saved record is deleted
    if (action === "delete") {
      const fileId = (body.drive_file_id || "").trim();
      if (!fileId) {
        return jsonResponse({ error: "Missing drive_file_id." }, 400);
      }

      const delRes = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${accessToken}` },
      });

      if (!delRes.ok && delRes.status !== 404) {
        const errText = await delRes.text();
        return jsonResponse({ error: "Google Drive delete failed.", details: errText }, delRes.status);
      }

      return jsonResponse({ deleted: true });
    }

    return jsonResponse({ error: "Invalid action. Use 'upload' or 'delete'." }, 400);
  } catch (err) {
    return jsonResponse({ error: "Internal server error.", details: String(err) }, 500);
  }
});