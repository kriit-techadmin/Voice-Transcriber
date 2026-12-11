import { getSupabaseClient, getSupabaseConfig } from '@/lib/supabase';
import {
  MAX_UPLOAD_SIZE_MB,
  type ChatMessage,
  type TranscribeEdgeResponse,
  type TranscriptionStage,
} from '@/types/transcript';

export const AUDIO_BUCKET = 'audio-recordings';
export const MAX_AUDIO_BYTES = MAX_UPLOAD_SIZE_MB * 1024 * 1024;

export function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }

  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function sanitizeFileName(rawName: string): string {
  const baseName = rawName.split(/[/\\]/).pop() || 'recording.mp3';
  const cleaned = baseName
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._-]+/, '');

  return cleaned || 'recording.mp3';
}

export const ALLOWED_AUDIO_EXTENSIONS = [
  '.mp3',
  '.m4a',
  '.wav',
  '.webm',
  '.ogg',
  '.flac',
  '.mp4',
] as const;

export const UNSUPPORTED_FORMAT_ERROR =
  'Unsupported file format. Please upload an MP3, M4A, WAV, WEBM, OGG, FLAC, or MP4 file.';

function isSupportedAudioFormat(file: File): boolean {
  const lowerName = (file.name || '').trim().toLowerCase();
  const hasAllowedExtension = ALLOWED_AUDIO_EXTENSIONS.some((ext) =>
    lowerName.endsWith(ext)
  );

  if (!hasAllowedExtension) {
    return false;
  }

  const rawMime = (file.type || '').trim().toLowerCase().split(';')[0];
  if (!rawMime) {
    // Windows sometimes leaves file.type blank for .m4a or .flac
    return true;
  }

  return (
    rawMime.startsWith('audio/') ||
    rawMime === 'video/mp4' ||
    rawMime === 'video/webm' ||
    rawMime === 'application/ogg'
  );
}

export function validateAudioFile(file: File): string | null {
  if (!file) {
    return UNSUPPORTED_FORMAT_ERROR;
  }

  if (!isSupportedAudioFormat(file)) {
    return UNSUPPORTED_FORMAT_ERROR;
  }

  if (file.size === 0) {
    return 'The selected audio file is empty.';
  }

  if (file.size > MAX_AUDIO_BYTES) {
    const actualMB = (file.size / (1024 * 1024)).toFixed(2);
    return `File size (${actualMB} MB) exceeds the ${MAX_UPLOAD_SIZE_MB} MB upload limit. Please compress or trim the audio and try again.`;
  }

  return null;
}

function mapStorageUploadError(uploadError: {
  message: string;
  statusCode?: string | number;
  status?: number;
}): string {
  const rawStatus = Number(uploadError.statusCode ?? uploadError.status ?? 0);
  const msg = uploadError.message || '';

  if (rawStatus === 429 || rawStatus === 503) {
    return 'Server is currently busy handling multiple uploads. Please wait a few seconds and try again.';
  }

  if (
    rawStatus === 413 ||
    /\b413\b|quota|capacity|storage.*full|insufficient|payload too large|maximum allowed size|exceeded/i.test(
      msg
    )
  ) {
    return 'Temporary upload storage is temporarily full due to high traffic. Please retry in a moment.';
  }

  return `Storage upload failed: ${msg}`;
}

export async function removeTempAudio(tempPath: string | null | undefined): Promise<void> {
  if (!tempPath) return;
  try {
    const supabase = getSupabaseClient();
    await supabase.storage.from(AUDIO_BUCKET).remove([tempPath]);
  } catch {
    // Best-effort cleanup; avoid blocking UI on storage delete failure
  }
}

export function deleteTempAudioKeepalive(tempPath: string): void {
  if (!tempPath) return;
  try {
    const { url, anonKey } = getSupabaseConfig();
    fetch(`${url}/storage/v1/object/${AUDIO_BUCKET}/${tempPath}`, {
      method: 'DELETE',
      headers: {
        apikey: anonKey,
      },
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Ignore errors during page unload
  }
}

export async function transcribeAudioFile(
  file: File,
  options?: {
    onStageChange?: (stage: TranscriptionStage) => void;
    signal?: AbortSignal;
  }
): Promise<TranscribeEdgeResponse & { tempPath: string }> {
  const { onStageChange, signal } = options || {};
  const validationError = validateAudioFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  if (signal?.aborted) {
    throw new DOMException('Transcription cancelled.', 'AbortError');
  }

  const supabase = getSupabaseClient();
  const { url, anonKey } = getSupabaseConfig();
  const sanitizedFileName = sanitizeFileName(file.name);
  const tempPath = `temp/${generateUuid()}-${sanitizedFileName}`;

  onStageChange?.('uploading');

  const { error: uploadError } = await supabase.storage
    .from(AUDIO_BUCKET)
    .upload(tempPath, file, {
      cacheControl: '60',
      contentType: file.type || 'audio/mpeg',
      upsert: false,
    });

  if (uploadError) {
    throw new Error(
      mapStorageUploadError(
        uploadError as { message: string; statusCode?: string | number; status?: number }
      )
    );
  }

  try {
    if (signal?.aborted) {
      throw new DOMException('Transcription cancelled.', 'AbortError');
    }

    onStageChange?.('transcribing');

    const response = await fetch(`${url}/functions/v1/transcribe-audio`, {
      method: 'POST',
      headers: {
        apikey: anonKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ storage_path: tempPath }),
      signal,
    });

    const rawBody = await response.text();
    let parsed: Record<string, unknown> = {};

    if (rawBody) {
      try {
        parsed = JSON.parse(rawBody) as Record<string, unknown>;
      } catch {
        parsed = { error: rawBody };
      }
    }

    if (!response.ok) {
      if (response.status === 429 || response.status === 503) {
        throw new Error(
          'Server is currently busy handling multiple uploads. Please wait a few seconds and try again.'
        );
      }

      const errMsg =
        (typeof parsed.error === 'string' && parsed.error) ||
        `Transcription request failed with status ${response.status}.`;
      const details =
        typeof parsed.details === 'string' && parsed.details ? ` (${parsed.details})` : '';
      throw new Error(`${errMsg}${details}`);
    }

    const rawMessages = Array.isArray(parsed.messages) ? parsed.messages : [];
    const messages: ChatMessage[] = rawMessages
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item) => ({
        id: typeof item.id === 'string' && item.id ? item.id : generateUuid(),
        speaker:
          typeof item.speaker === 'string' && item.speaker.trim()
            ? item.speaker.trim()
            : 'Speaker 1',
        text: typeof item.text === 'string' ? item.text.trim() : '',
      }))
      .filter((msg) => msg.text.length > 0);

    if (messages.length === 0) {
      throw new Error('No speech messages were returned by the transcription service.');
    }

    const modelUsed =
      typeof parsed.model_used === 'string' && parsed.model_used.trim()
        ? parsed.model_used.trim()
        : 'gpt-4o-transcribe-diarize';

    // Keep tempPath staged in audio-recordings so drive-storage can archive it on Save Transcript
    return {
      messages,
      model_used: modelUsed,
      tempPath,
    };
  } catch (err) {
    // Only delete tempPath immediately if transcribe-audio fails or is cancelled
    await removeTempAudio(tempPath);
    throw err;
  }
}
