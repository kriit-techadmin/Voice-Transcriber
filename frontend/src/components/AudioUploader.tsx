'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileAudio,
  Loader2,
  Sparkles,
  Trash2,
  UploadCloud,
  XCircle,
} from 'lucide-react';
import { formatErrorMessage } from '@/lib/formatError';
import {
  transcribeAudioFile,
  validateAudioFile,
} from '@/lib/transcription';
import { formatDuration, formatFileSize } from '@/lib/speakers';
import {
  MAX_AUDIO_DURATION_SECONDS,
  MAX_UPLOAD_SIZE_MB,
  type TranscribeEdgeResponse,
  type TranscriptionStage,
} from '@/types/transcript';

interface AudioUploaderProps {
  activeTempPath: string | null;
  onDiscardTempPath: () => Promise<void>;
  onTranscriptionComplete: (
    file: File,
    previewUrl: string | null,
    result: TranscribeEdgeResponse & { tempPath: string }
  ) => void;
}

export function AudioUploader({
  activeTempPath,
  onDiscardTempPath,
  onTranscriptionComplete,
}: AudioUploaderProps) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [audioDurationSeconds, setAudioDurationSeconds] = useState<number | null>(null);
  const [isCheckingMetadata, setIsCheckingMetadata] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const [stage, setStage] = useState<TranscriptionStage>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const selectionTokenRef = useRef(0);
  const previewUrlRef = useRef<string | null>(null);
  previewUrlRef.current = previewUrl;
  const isBusy = stage === 'uploading' || stage === 'transcribing';

  useEffect(() => {
    return () => {
      selectionTokenRef.current += 1;
      abortControllerRef.current?.abort();
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
    };
  }, []);

  const clearLoadedFileState = () => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      setPreviewUrl(null);
    }
    setSelectedFile(null);
    setAudioDurationSeconds(null);
    setIsCheckingMetadata(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const replaceSelectedFile = async (file: File | null) => {
    const token = ++selectionTokenRef.current;
    setErrorMessage(null);
    setStage('idle');
    clearLoadedFileState();

    // Case 3: User clicks Clear / Replace or selects a new audio file while an unsaved tempPath exists
    if (activeTempPath) {
      await onDiscardTempPath();
    }

    if (token !== selectionTokenRef.current) return;

    if (!file) {
      return;
    }

    const validationError = validateAudioFile(file);
    if (validationError) {
      clearLoadedFileState();
      setErrorMessage(formatErrorMessage(validationError));
      return;
    }

    const nextUrl = URL.createObjectURL(file);
    setIsCheckingMetadata(true);

    // Validate audio duration locally via an off-screen HTML5 <audio> element before allowing transcription
    const probeAudio = document.createElement('audio');
    probeAudio.preload = 'metadata';

    probeAudio.onloadedmetadata = () => {
      const duration = probeAudio.duration;
      probeAudio.onloadedmetadata = null;
      probeAudio.onerror = null;
      probeAudio.src = '';

      if (token !== selectionTokenRef.current) {
        URL.revokeObjectURL(nextUrl);
        return;
      }

      setIsCheckingMetadata(false);

      if (Number.isFinite(duration) && duration > MAX_AUDIO_DURATION_SECONDS) {
        URL.revokeObjectURL(nextUrl);
        clearLoadedFileState();
        const formattedMinutes = (duration / 60).toFixed(1);
        setErrorMessage(
          formatErrorMessage(
            `Audio duration (${formattedMinutes} min) exceeds the 25-minute (1,500s) transcription limit. Please split the recording into shorter parts.`
          )
        );
        return;
      }

      setErrorMessage(null);
      setSelectedFile(file);
      setPreviewUrl(nextUrl);
      setAudioDurationSeconds(Number.isFinite(duration) ? duration : null);
    };

    probeAudio.onerror = () => {
      probeAudio.onloadedmetadata = null;
      probeAudio.onerror = null;
      probeAudio.src = '';

      if (token !== selectionTokenRef.current) {
        URL.revokeObjectURL(nextUrl);
        return;
      }

      setIsCheckingMetadata(false);
      setErrorMessage(null);
      setSelectedFile(file);
      setPreviewUrl(nextUrl);
      setAudioDurationSeconds(null);
    };

    probeAudio.src = nextUrl;
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] || null;
    event.target.value = '';
    if (!file) return;

    const immediateError = validateAudioFile(file);
    if (immediateError) {
      selectionTokenRef.current += 1;
      clearLoadedFileState();
      setStage('idle');
      setErrorMessage(formatErrorMessage(immediateError));
      return;
    }

    void replaceSelectedFile(file);
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    if (isBusy) return;
    const file = event.dataTransfer.files?.[0] || null;
    if (!file) return;

    const immediateError = validateAudioFile(file);
    if (immediateError) {
      selectionTokenRef.current += 1;
      clearLoadedFileState();
      setStage('idle');
      setErrorMessage(formatErrorMessage(immediateError));
      return;
    }

    void replaceSelectedFile(file);
  };

  const handleCancelTranscription = () => {
    abortControllerRef.current?.abort();
  };

  const handleTranscribe = async () => {
    if (!selectedFile || isBusy || isCheckingMetadata) return;
    setErrorMessage(null);

    if (activeTempPath) {
      await onDiscardTempPath();
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const result = await transcribeAudioFile(selectedFile, {
        onStageChange: (nextStage) => setStage(nextStage),
        signal: controller.signal,
      });

      setStage('done');
      const urlToTransfer = previewUrl;
      previewUrlRef.current = null;
      setPreviewUrl(null);
      setSelectedFile(null);
      setAudioDurationSeconds(null);
      onTranscriptionComplete(selectedFile, urlToTransfer, result);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setStage('cancelled');
        setErrorMessage('Transcription cancelled and temporary audio was removed.');
      } else {
        setStage('error');
        setErrorMessage(formatErrorMessage(err));
      }
    } finally {
      abortControllerRef.current = null;
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8 sm:px-6 lg:py-12">
      {/* Hero Header */}
      <div className="text-center">
        <div className="mx-auto mb-3 inline-flex items-center gap-2 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700 dark:border-indigo-800/70 dark:bg-indigo-950/60 dark:text-indigo-300">
          <Sparkles className="h-3.5 w-3.5" />
          AI Speaker Diarization &amp; Google Drive Archive
        </div>
        <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-3xl">
          Turn Voice Recordings into Speaker Conversations
        </h2>
        <p className="mx-auto mt-2 max-w-xl text-sm text-slate-600 dark:text-slate-400">
          Upload an audio file. Review and edit the speaker chat transcript, then click Save
          Transcript to archive the audio to Google Drive.
        </p>
      </div>

      {/* Main Uploader Card */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-soft dark:border-slate-800 dark:bg-slate-900">
        <div className="p-5 sm:p-6">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (!isBusy) setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            onClick={() => !isBusy && fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' || e.key === ' ') && !isBusy) {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            className={`group flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition ${
              isDragging
                ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/30'
                : 'border-slate-300 bg-slate-50/50 hover:border-indigo-400 hover:bg-indigo-50/30 dark:border-slate-700 dark:bg-slate-800/30 dark:hover:border-indigo-500/70'
            } ${isBusy ? 'pointer-events-none opacity-60' : ''}`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".mp3,.m4a,.wav,.webm,.ogg,.flac,.mp4,audio/*,video/mp4,video/webm"
              onChange={handleFileChange}
              className="hidden"
            />
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-600 transition group-hover:scale-105 dark:bg-indigo-950/70 dark:text-indigo-400">
              <UploadCloud className="h-6 w-6" />
            </div>
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              Drop your audio file here, or{' '}
              <span className="text-indigo-600 underline decoration-indigo-300 underline-offset-2 dark:text-indigo-400">
                browse files
              </span>
            </p>
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              Supports MP3, M4A, WAV, WEBM, OGG, FLAC, MP4 up to{' '}
              {MAX_UPLOAD_SIZE_MB}.00 MB &middot; max 25 min duration
            </p>
          </div>

          {/* Selected File Preview & Audio Player */}
          {selectedFile && (
            <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-700/80 dark:bg-slate-800/50">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-600/10 text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-400">
                    <FileAudio className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                      {selectedFile.name}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {formatFileSize(selectedFile.size)}
                      {audioDurationSeconds !== null
                        ? ` • ${formatDuration(audioDurationSeconds)}`
                        : ''}{' '}
                      &bull; {selectedFile.type || 'Audio file'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void replaceSelectedFile(null)}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-slate-500 transition hover:bg-slate-200/70 hover:text-rose-600 disabled:opacity-40 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-rose-400"
                  title="Clear / Replace selected file"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear / Replace
                </button>
              </div>

              {previewUrl && (
                <audio
                  controls
                  src={previewUrl}
                  className="mt-3 h-10 w-full rounded-lg"
                />
              )}
            </div>
          )}

          {/* Pipeline Progress Indicator */}
          {isBusy && (
            <div className="mt-5 rounded-xl border border-indigo-200/80 bg-indigo-50/70 p-4 dark:border-indigo-800/60 dark:bg-indigo-950/40">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <Loader2 className="h-5 w-5 shrink-0 animate-spin text-indigo-600 dark:text-indigo-400" />
                  <div className="text-xs sm:text-sm">
                    <p className="font-semibold text-indigo-950 dark:text-indigo-100">
                      {stage === 'uploading' && 'Staging audio in Supabase Storage...'}
                      {stage === 'transcribing' &&
                        'Transcribing & identifying speakers with AI...'}
                    </p>
                    <p className="mt-0.5 text-xs text-indigo-700/80 dark:text-indigo-300/80">
                      Audio remains staged until you Save Transcript or Discard.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleCancelTranscription}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-rose-600 transition hover:bg-rose-50 dark:border-rose-800/70 dark:bg-slate-900 dark:text-rose-400 dark:hover:bg-rose-950/50"
                >
                  <XCircle className="h-3.5 w-3.5" />
                  Cancel
                </button>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2">
                <StageStep
                  label="1. Stage Temp Audio"
                  active={stage === 'uploading'}
                  done={stage === 'transcribing'}
                />
                <StageStep
                  label="2. Diarize Speakers"
                  active={stage === 'transcribing'}
                  done={false}
                />
              </div>
            </div>
          )}

          {/* Error Banner */}
          {errorMessage && (
            <div className="mt-5 flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
              <div className="text-xs leading-relaxed sm:text-sm">
                <p className="font-semibold">
                  {stage === 'cancelled'
                    ? 'Transcription cancelled'
                    : selectedFile
                    ? 'Transcription failed'
                    : 'Upload validation error'}
                </p>
                <p className="mt-0.5 opacity-90">{errorMessage}</p>
              </div>
            </div>
          )}

          {/* Primary Action */}
          {selectedFile && (
            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                disabled={isBusy || isCheckingMetadata}
                onClick={() => void handleTranscribe()}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-6 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500 dark:disabled:bg-slate-800 dark:disabled:text-slate-500 sm:w-auto"
              >
                {isBusy ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Processing...
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    Transcribe
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Feature Highlights */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200/80 bg-white/80 p-4 dark:border-slate-800/80 dark:bg-slate-900/60">
          <p className="text-xs font-semibold text-slate-900 dark:text-white">
            Staged Review Workflow
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Audio stays staged while you review edits, then streams to Google Drive on Save.
          </p>
        </div>
        <div className="rounded-xl border border-slate-200/80 bg-white/80 p-4 dark:border-slate-800/80 dark:bg-slate-900/60">
          <p className="text-xs font-semibold text-slate-900 dark:text-white">
            Speaker Chat Controls
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Rename speakers across turns, merge split labels, edit text, or reassign bubbles.
          </p>
        </div>
        <div className="rounded-xl border border-slate-200/80 bg-white/80 p-4 dark:border-slate-800/80 dark:bg-slate-900/60">
          <p className="text-xs font-semibold text-slate-900 dark:text-white">
            Permanent Cloud Sync
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Saved transcripts persist in Supabase Postgres with linked Google Drive audio files.
          </p>
        </div>
      </div>
    </div>
  );
}

function StageStep({
  label,
  active,
  done,
}: {
  label: string;
  active: boolean;
  done: boolean;
}) {
  return (
    <div
      className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-medium ${
        done
          ? 'bg-emerald-100/90 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
          : active
          ? 'bg-indigo-600 text-white'
          : 'bg-white/70 text-slate-500 dark:bg-slate-900/60 dark:text-slate-400'
      }`}
    >
      {done ? (
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
      ) : active ? (
        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
      ) : (
        <span className="h-2 w-2 rounded-full bg-current opacity-40" />
      )}
      <span className="truncate">{label}</span>
    </div>
  );
}
