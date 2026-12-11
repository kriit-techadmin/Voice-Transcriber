const DEFAULT_ERROR_MESSAGE = 'Something went wrong. Please try again.';
const NON_2XX_FALLBACK = 'The server could not process this request. Please try again.';
const NETWORK_ERROR_MESSAGE =
  'Network connection error. Please check your internet and try again.';

const WRAPPER_PREFIX_PATTERNS: RegExp[] = [
  /^functionshttperror\s*:\s*/i,
  /^functionsrelayerror\s*:\s*/i,
  /^functionsfetcherror\s*:\s*/i,
  /^error\s*:\s*/i,
  /^edge function returned a non-2xx status code\s*[:.\-\s]*/i,
  /^openai transcription failed\s*[:.\-\s]*/i,
  /^google drive upload failed\s*[:.\-\s]*/i,
  /^google drive delete failed\s*[:.\-\s]*/i,
  /^storage upload failed\s*[:.\-\s]*/i,
];

function stripOuterParentheses(text: string): string {
  let result = text.trim();
  while (result.startsWith('(') && result.endsWith(')') && result.length > 2) {
    result = result.slice(1, -1).trim();
  }
  return result;
}

function stripWrapperPrefixes(text: string): string {
  let current = stripOuterParentheses(text);
  let changed = true;

  while (changed) {
    changed = false;
    for (const pattern of WRAPPER_PREFIX_PATTERNS) {
      const next = current.replace(pattern, '').trim();
      if (next !== current) {
        current = stripOuterParentheses(next);
        changed = true;
      }
    }
  }

  return current;
}

function tryParseJson(candidate: string): unknown | null {
  try {
    return JSON.parse(candidate);
  } catch {
    return null;
  }
}

function findBalancedJsonSlice(text: string): string | null {
  const start = text.indexOf('{');
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\' && inString) {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (!inString) {
      if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          return text.slice(start, i + 1);
        }
      }
    }
  }

  const end = text.lastIndexOf('}');
  if (end > start) {
    return text.slice(start, end + 1);
  }
  return null;
}

function extractMessageFromParsedObject(obj: unknown, depth = 0): string {
  if (depth > 5 || obj == null) return '';

  if (typeof obj === 'string') {
    return cleanRawErrorText(obj, depth + 1);
  }

  if (typeof obj !== 'object' || Array.isArray(obj)) {
    return '';
  }

  const record = obj as Record<string, unknown>;

  // Prefer structured details if it contains a deeper message (e.g. Edge Function { error, details })
  if (typeof record.details === 'string' && record.details.trim()) {
    const fromDetails = cleanRawErrorText(record.details, depth + 1);
    if (fromDetails) return fromDetails;
  } else if (record.details && typeof record.details === 'object') {
    const fromDetails = extractMessageFromParsedObject(record.details, depth + 1);
    if (fromDetails) return fromDetails;
  }

  // Handle nested error object: { error: { message: "..." } }
  if (record.error && typeof record.error === 'object') {
    const fromNestedError = extractMessageFromParsedObject(record.error, depth + 1);
    if (fromNestedError) return fromNestedError;
  }

  if (typeof record.message === 'string' && record.message.trim()) {
    return cleanRawErrorText(record.message, depth + 1);
  }

  if (typeof record.error === 'string' && record.error.trim()) {
    return cleanRawErrorText(record.error, depth + 1);
  }

  if (typeof record.error_description === 'string' && record.error_description.trim()) {
    return cleanRawErrorText(record.error_description, depth + 1);
  }

  if (typeof record.msg === 'string' && record.msg.trim()) {
    return cleanRawErrorText(record.msg, depth + 1);
  }

  return '';
}

function sanitizeRemainingJsonTokens(text: string): string {
  return text
    .replace(/\{[\s\S]*\}/g, '')
    .replace(/"(?:code|param|type|status|error|message|details)"\s*:\s*[^,}\]]*/gi, '')
    .replace(/[{}]/g, '')
    .replace(/\(\s*\)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanRawErrorText(rawText: string, depth = 0): string {
  if (depth > 5) return '';

  const trimmed = rawText.trim();
  if (!trimmed) return '';

  // Check network errors early
  if (/\b(failed to fetch|networkerror|load failed|network request failed)\b/i.test(trimmed)) {
    return NETWORK_ERROR_MESSAGE;
  }

  if (/drive_quota_exceeded/i.test(trimmed)) {
    return 'Google Drive archive storage is full. Please notify the admin to free up Drive space before saving.';
  }

  const stripped = stripWrapperPrefixes(trimmed);
  if (!stripped) {
    if (/edge function returned a non-2xx status code/i.test(trimmed)) {
      return NON_2XX_FALLBACK;
    }
    return '';
  }

  // Attempt to parse if the string itself is JSON or embeds a JSON payload
  const directParsed =
    stripped.startsWith('{') && stripped.endsWith('}') ? tryParseJson(stripped) : null;
  if (directParsed !== null) {
    const extracted = extractMessageFromParsedObject(directParsed, depth + 1);
    if (extracted) return extracted;
  }

  const jsonSlice = findBalancedJsonSlice(stripped);
  if (jsonSlice) {
    const parsedSlice = tryParseJson(jsonSlice);
    if (parsedSlice !== null) {
      const extracted = extractMessageFromParsedObject(parsedSlice, depth + 1);
      if (extracted) return extracted;
    }

    // Remove the unparsed JSON slice and keep any readable prefix
    const withoutSlice = stripWrapperPrefixes(stripped.replace(jsonSlice, '').trim());
    if (withoutSlice) {
      return sanitizeRemainingJsonTokens(withoutSlice);
    }
  }

  if (/edge function returned a non-2xx status code/i.test(stripped)) {
    return NON_2XX_FALLBACK;
  }

  return sanitizeRemainingJsonTokens(stripped);
}

export function formatErrorMessage(err: unknown): string {
  if (!err) return DEFAULT_ERROR_MESSAGE;

  if (typeof err === 'string') {
    const cleaned = cleanRawErrorText(err);
    return cleaned || DEFAULT_ERROR_MESSAGE;
  }

  if (typeof err === 'object') {
    const record = err as Record<string, unknown>;

    // Check details first if present on Supabase / custom error objects
    if (typeof record.details === 'string' && record.details.trim()) {
      const fromDetails = cleanRawErrorText(record.details);
      if (fromDetails && !/^internal server error\.?$/i.test(fromDetails)) {
        return fromDetails;
      }
    }

    if (typeof record.message === 'string' && record.message.trim()) {
      const fromMessage = cleanRawErrorText(record.message);
      if (fromMessage) return fromMessage;
    }

    const fromObj = extractMessageFromParsedObject(record);
    if (fromObj) return fromObj;
  }

  if (err instanceof Error && err.message) {
    const fromErr = cleanRawErrorText(err.message);
    if (fromErr) return fromErr;
  }

  return DEFAULT_ERROR_MESSAGE;
}
