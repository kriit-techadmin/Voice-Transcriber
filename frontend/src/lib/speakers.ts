import type {
  ChatMessage,
  SpeakerColorId,
  SpeakerProfile,
} from '@/types/transcript';

export interface SpeakerColorTheme {
  id: SpeakerColorId;
  label: string;
  avatarBg: string;
  bubbleBg: string;
  bubbleBorder: string;
  badgeBg: string;
  badgeText: string;
  dot: string;
}

export interface ExportableTranscript {
  title: string;
  fileName: string;
  fileSize: number;
  modelUsed?: string;
  driveFileUrl?: string | null;
  createdAt: string;
  messages: ChatMessage[];
  speakerProfiles: Record<string, SpeakerProfile>;
}

export const SPEAKER_COLOR_ORDER: SpeakerColorId[] = [
  'indigo',
  'emerald',
  'amber',
  'rose',
  'cyan',
  'violet',
  'teal',
  'orange',
];

export const SPEAKER_COLORS: Record<SpeakerColorId, SpeakerColorTheme> = {
  indigo: {
    id: 'indigo',
    label: 'Indigo',
    avatarBg: 'bg-indigo-600 text-white',
    bubbleBg: 'bg-indigo-50/90 dark:bg-indigo-950/50',
    bubbleBorder: 'border-indigo-200/80 dark:border-indigo-800/60',
    badgeBg: 'bg-indigo-100 dark:bg-indigo-900/60',
    badgeText: 'text-indigo-700 dark:text-indigo-300',
    dot: 'bg-indigo-500',
  },
  emerald: {
    id: 'emerald',
    label: 'Emerald',
    avatarBg: 'bg-emerald-600 text-white',
    bubbleBg: 'bg-emerald-50/90 dark:bg-emerald-950/50',
    bubbleBorder: 'border-emerald-200/80 dark:border-emerald-800/60',
    badgeBg: 'bg-emerald-100 dark:bg-emerald-900/60',
    badgeText: 'text-emerald-700 dark:text-emerald-300',
    dot: 'bg-emerald-500',
  },
  amber: {
    id: 'amber',
    label: 'Amber',
    avatarBg: 'bg-amber-600 text-white',
    bubbleBg: 'bg-amber-50/90 dark:bg-amber-950/40',
    bubbleBorder: 'border-amber-200/80 dark:border-amber-800/60',
    badgeBg: 'bg-amber-100 dark:bg-amber-900/60',
    badgeText: 'text-amber-700 dark:text-amber-300',
    dot: 'bg-amber-500',
  },
  rose: {
    id: 'rose',
    label: 'Rose',
    avatarBg: 'bg-rose-600 text-white',
    bubbleBg: 'bg-rose-50/90 dark:bg-rose-950/45',
    bubbleBorder: 'border-rose-200/80 dark:border-rose-800/60',
    badgeBg: 'bg-rose-100 dark:bg-rose-900/60',
    badgeText: 'text-rose-700 dark:text-rose-300',
    dot: 'bg-rose-500',
  },
  cyan: {
    id: 'cyan',
    label: 'Cyan',
    avatarBg: 'bg-cyan-600 text-white',
    bubbleBg: 'bg-cyan-50/90 dark:bg-cyan-950/45',
    bubbleBorder: 'border-cyan-200/80 dark:border-cyan-800/60',
    badgeBg: 'bg-cyan-100 dark:bg-cyan-900/60',
    badgeText: 'text-cyan-700 dark:text-cyan-300',
    dot: 'bg-cyan-500',
  },
  violet: {
    id: 'violet',
    label: 'Violet',
    avatarBg: 'bg-violet-600 text-white',
    bubbleBg: 'bg-violet-50/90 dark:bg-violet-950/45',
    bubbleBorder: 'border-violet-200/80 dark:border-violet-800/60',
    badgeBg: 'bg-violet-100 dark:bg-violet-900/60',
    badgeText: 'text-violet-700 dark:text-violet-300',
    dot: 'bg-violet-500',
  },
  teal: {
    id: 'teal',
    label: 'Teal',
    avatarBg: 'bg-teal-600 text-white',
    bubbleBg: 'bg-teal-50/90 dark:bg-teal-950/45',
    bubbleBorder: 'border-teal-200/80 dark:border-teal-800/60',
    badgeBg: 'bg-teal-100 dark:bg-teal-900/60',
    badgeText: 'text-teal-700 dark:text-teal-300',
    dot: 'bg-teal-500',
  },
  orange: {
    id: 'orange',
    label: 'Orange',
    avatarBg: 'bg-orange-600 text-white',
    bubbleBg: 'bg-orange-50/90 dark:bg-orange-950/45',
    bubbleBorder: 'border-orange-200/80 dark:border-orange-800/60',
    badgeBg: 'bg-orange-100 dark:bg-orange-900/60',
    badgeText: 'text-orange-700 dark:text-orange-300',
    dot: 'bg-orange-500',
  },
};

export function buildInitialSpeakerProfiles(
  messages: ChatMessage[],
  existing: Record<string, SpeakerProfile> = {}
): Record<string, SpeakerProfile> {
  const profiles: Record<string, SpeakerProfile> = { ...existing };
  let index = Object.keys(profiles).length;

  for (const msg of messages) {
    if (!profiles[msg.speaker]) {
      const colorId = SPEAKER_COLOR_ORDER[index % SPEAKER_COLOR_ORDER.length];
      profiles[msg.speaker] = {
        displayName: msg.speaker,
        colorId,
        side: index % 2 === 0 ? 'left' : 'right',
      };
      index += 1;
    }
  }

  return profiles;
}

export function getSpeakerProfile(
  speakerKey: string,
  profiles: Record<string, SpeakerProfile>,
  fallbackIndex = 0
): SpeakerProfile {
  if (profiles[speakerKey]) {
    return profiles[speakerKey];
  }

  return {
    displayName: speakerKey,
    colorId: SPEAKER_COLOR_ORDER[fallbackIndex % SPEAKER_COLOR_ORDER.length],
    side: fallbackIndex % 2 === 0 ? 'left' : 'right',
  };
}

export function getSpeakerInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'S';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function formatRelativeDate(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '';

  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatTranscriptAsText(session: ExportableTranscript): string {
  const headerLines = [
    `Title: ${session.title}`,
    `File: ${session.fileName}`,
  ];
  if (session.modelUsed) headerLines.push(`Model: ${session.modelUsed}`);
  if (session.driveFileUrl) headerLines.push(`Google Drive: ${session.driveFileUrl}`);
  headerLines.push(`Date: ${new Date(session.createdAt).toLocaleString()}`, '', '---', '');

  const body = session.messages
    .map((msg) => {
      const name = getSpeakerProfile(msg.speaker, session.speakerProfiles).displayName;
      return `${name}: ${msg.text}`;
    })
    .join('\n\n');

  return `${headerLines.join('\n')}${body}\n`;
}

export function formatTranscriptAsMarkdown(session: ExportableTranscript): string {
  const headerLines = [
    `# ${session.title}`,
    '',
    `- **Source File:** \`${session.fileName}\` (${formatFileSize(session.fileSize)})`,
  ];
  if (session.modelUsed) headerLines.push(`- **Model:** \`${session.modelUsed}\``);
  if (session.driveFileUrl) {
    headerLines.push(`- **Google Drive Audio:** [Open Recording](${session.driveFileUrl})`);
  }
  headerLines.push(
    `- **Created:** ${new Date(session.createdAt).toLocaleString()}`,
    '',
    '---',
    ''
  );

  const body = session.messages
    .map((msg) => {
      const name = getSpeakerProfile(msg.speaker, session.speakerProfiles).displayName;
      return `**${name}:** ${msg.text}`;
    })
    .join('\n\n');

  return `${headerLines.join('\n')}${body}\n`;
}

export function formatTranscriptAsJson(session: ExportableTranscript): string {
  const resolvedMessages = session.messages.map((msg) => ({
    id: msg.id,
    speaker_key: msg.speaker,
    speaker: getSpeakerProfile(msg.speaker, session.speakerProfiles).displayName,
    text: msg.text,
  }));

  return JSON.stringify(
    {
      title: session.title,
      file_name: session.fileName,
      file_size_bytes: session.fileSize,
      model_used: session.modelUsed || null,
      drive_file_url: session.driveFileUrl || null,
      created_at: session.createdAt,
      messages: resolvedMessages,
    },
    null,
    2
  );
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
