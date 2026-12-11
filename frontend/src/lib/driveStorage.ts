import { getSupabaseClient, getSupabaseConfig } from '@/lib/supabase';
import type { ChatMessage, Recording } from '@/types/transcript';

export interface DriveUploadResponse {
  drive_file_id: string;
  drive_file_url: string;
}

function mapDriveEdgeError(
  status: number,
  parsed: Record<string, unknown>,
  fallbackPrefix: string
): Error {
  const code = typeof parsed.code === 'string' ? parsed.code : '';
  const errStr = typeof parsed.error === 'string' ? parsed.error : '';
  const detailsStr = typeof parsed.details === 'string' ? parsed.details : '';

  if (
    status === 507 ||
    code === 'DRIVE_QUOTA_EXCEEDED' ||
    errStr.includes('DRIVE_QUOTA_EXCEEDED') ||
    detailsStr.includes('DRIVE_QUOTA_EXCEEDED')
  ) {
    return new Error(
      'Google Drive archive storage is full. Please notify the admin to free up Drive space before saving.'
    );
  }

  if (status === 429 || status === 503) {
    return new Error(
      'Server is currently busy handling multiple uploads. Please wait a few seconds and try again.'
    );
  }

  const message = errStr || `${fallbackPrefix} with status ${status}.`;
  const details = detailsStr ? ` (${detailsStr})` : '';
  return new Error(`${message}${details}`);
}

export async function uploadRecordingToDrive(
  storagePath: string,
  fileName: string
): Promise<DriveUploadResponse> {
  const { url, anonKey } = getSupabaseConfig();

  const response = await fetch(`${url}/functions/v1/drive-storage`, {
    method: 'POST',
    headers: {
      apikey: anonKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      action: 'upload',
      storage_path: storagePath,
      file_name: fileName,
    }),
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
    throw mapDriveEdgeError(response.status, parsed, 'Google Drive archive failed');
  }

  const driveFileId =
    typeof parsed.drive_file_id === 'string' ? parsed.drive_file_id : '';
  const driveFileUrl =
    typeof parsed.drive_file_url === 'string' ? parsed.drive_file_url : '';

  if (!driveFileId) {
    throw new Error('Google Drive upload did not return a drive_file_id.');
  }

  return {
    drive_file_id: driveFileId,
    drive_file_url:
      driveFileUrl || `https://drive.google.com/file/d/${driveFileId}/view`,
  };
}

export async function deleteRecordingFromDrive(driveFileId: string): Promise<void> {
  const { url, anonKey } = getSupabaseConfig();

  const response = await fetch(`${url}/functions/v1/drive-storage`, {
    method: 'POST',
    headers: {
      apikey: anonKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      action: 'delete',
      drive_file_id: driveFileId,
    }),
  });

  if (!response.ok) {
    const rawBody = await response.text();
    let parsed: Record<string, unknown> = {};
    if (rawBody) {
      try {
        parsed = JSON.parse(rawBody) as Record<string, unknown>;
      } catch {
        parsed = { error: rawBody };
      }
    }
    throw mapDriveEdgeError(response.status, parsed, 'Google Drive delete failed');
  }
}

export async function fetchRecordings(): Promise<Recording[]> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('recordings')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(`Failed to load saved recordings: ${error.message}`);
  }

  return (data || []) as Recording[];
}

export async function insertRecording(input: {
  file_name: string;
  file_size_bytes: number;
  messages: ChatMessage[];
  drive_file_id: string | null;
  drive_file_url: string | null;
}): Promise<Recording> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('recordings')
    .insert({
      file_name: input.file_name,
      file_size_bytes: input.file_size_bytes,
      messages: input.messages,
      drive_file_id: input.drive_file_id,
      drive_file_url: input.drive_file_url,
    })
    .select('*')
    .single();

  if (error || !data) {
    throw new Error(
      `Failed to save recording to database: ${error?.message || 'No data returned'}`
    );
  }

  return data as Recording;
}

export async function updateRecordingInDb(
  id: string,
  patch: {
    file_name?: string;
    messages?: ChatMessage[];
  }
): Promise<Recording> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('recordings')
    .update({
      ...patch,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .select('*')
    .single();

  if (error || !data) {
    throw new Error(
      `Failed to update recording: ${error?.message || 'No data returned'}`
    );
  }

  return data as Recording;
}

export async function deleteRecordingInDb(id: string): Promise<void> {
  const supabase = getSupabaseClient();
  const { error } = await supabase.from('recordings').delete().eq('id', id);

  if (error) {
    throw new Error(`Failed to delete recording from database: ${error.message}`);
  }
}
