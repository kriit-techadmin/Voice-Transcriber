// Configurable upload cap (25 MB limit)
export const MAX_UPLOAD_SIZE_MB = 25;
export const MAX_AUDIO_DURATION_SECONDS = 1500; // 25 minutes

export interface ChatMessage {
  id: string;
  speaker: string;
  text: string;
}

export interface TranscribeEdgeResponse {
  messages: ChatMessage[];
  model_used: string;
  tempPath?: string;
}

export interface Recording {
  id: string;
  file_name: string;
  file_size_bytes: number;
  messages: ChatMessage[];
  drive_file_id: string | null;
  drive_file_url: string | null;
  created_at: string;
  updated_at: string;
}

export type SpeakerColorId =
  | 'indigo'
  | 'emerald'
  | 'amber'
  | 'rose'
  | 'cyan'
  | 'violet'
  | 'teal'
  | 'orange';

export interface SpeakerProfile {
  displayName: string;
  colorId: SpeakerColorId;
  side: 'left' | 'right';
}

export interface UnsavedDraft {
  id: string;
  file: File;
  fileName: string;
  fileSize: number;
  tempPath: string;
  audioPreviewUrl: string | null;
  modelUsed: string;
  messages: ChatMessage[];
  speakerProfiles: Record<string, SpeakerProfile>;
  createdAt: string;
}

export type TranscriptionStage =
  | 'idle'
  | 'uploading'
  | 'transcribing'
  | 'done'
  | 'error'
  | 'cancelled';

export type SaveStage =
  | 'idle'
  | 'archiving'
  | 'saving'
  | 'cleaning'
  | 'error';
