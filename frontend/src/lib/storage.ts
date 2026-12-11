import type { SpeakerProfile } from '@/types/transcript';

const SPEAKER_PROFILES_KEY = 'voice_transcriber_speaker_profiles_v1';
const THEME_STORAGE_KEY = 'voice_transcriber_theme_v1';

export function loadRecordingSpeakerProfiles(): Record<
  string,
  Record<string, SpeakerProfile>
> {
  if (typeof window === 'undefined') return {};

  try {
    const raw = window.localStorage.getItem(SPEAKER_PROFILES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, Record<string, SpeakerProfile>>;
  } catch {
    return {};
  }
}

export function saveRecordingSpeakerProfiles(
  map: Record<string, Record<string, SpeakerProfile>>
): void {
  if (typeof window === 'undefined') return;

  try {
    window.localStorage.setItem(SPEAKER_PROFILES_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadThemePreference(): 'light' | 'dark' {
  if (typeof window === 'undefined') return 'light';

  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') {
      return saved;
    }
    if (window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
  } catch {
    // Default to light
  }

  return 'light';
}

export function saveThemePreference(theme: 'light' | 'dark'): void {
  if (typeof window === 'undefined') return;

  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage errors
  }
}
