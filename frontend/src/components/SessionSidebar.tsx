'use client';

import React, { useMemo, useState } from 'react';
import {
  AudioLines,
  FileText,
  HardDrive,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { Recording, UnsavedDraft } from '@/types/transcript';
import { formatFileSize, formatRelativeDate } from '@/lib/speakers';

interface SessionSidebarProps {
  recordings: Recording[];
  isLoadingRecordings: boolean;
  loadError: string | null;
  deletingRecordingId: string | null;
  unsavedDraft: UnsavedDraft | null;
  activeTranscriptId: string | null;
  onSelectRecording: (recordingId: string) => void;
  onSelectDraft: () => void;
  onNewTranscript: () => void;
  onDeleteRecording: (recording: Recording) => void;
  onDiscardDraft: () => void;
  onRetryLoad: () => void;
  isOpenMobile: boolean;
  onCloseMobile: () => void;
}

export function SessionSidebar({
  recordings,
  isLoadingRecordings,
  loadError,
  deletingRecordingId,
  unsavedDraft,
  activeTranscriptId,
  onSelectRecording,
  onSelectDraft,
  onNewTranscript,
  onDeleteRecording,
  onDiscardDraft,
  onRetryLoad,
  isOpenMobile,
  onCloseMobile,
}: SessionSidebarProps) {
  const [query, setQuery] = useState('');

  const filteredRecordings = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return recordings;

    return recordings.filter((rec) => {
      if (rec.file_name.toLowerCase().includes(trimmed)) return true;
      return (rec.messages || []).some((m) => m.text.toLowerCase().includes(trimmed));
    });
  }, [recordings, query]);

  const sidebarContent = (
    <div className="flex h-full flex-col border-r border-slate-200/80 bg-white dark:border-slate-800/80 dark:bg-slate-900">
      {/* Brand Header */}
      <div className="flex items-center justify-between border-b border-slate-200/80 px-4 py-4 dark:border-slate-800/80">
        <button
          type="button"
          onClick={() => {
            onNewTranscript();
            onCloseMobile();
          }}
          className="flex items-center gap-2.5 rounded-xl text-left transition hover:opacity-85 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
          title="Return to upload screen"
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm shadow-indigo-500/30">
            <AudioLines className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-sm font-bold tracking-tight text-slate-900 dark:text-white">
              VoiceScribe
            </h1>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Speaker Chat Manager
            </p>
          </div>
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200 lg:hidden"
          aria-label="Close sidebar"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* New Transcript Button */}
      <div className="p-3">
        <button
          type="button"
          onClick={() => {
            onNewTranscript();
            onCloseMobile();
          }}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-3.5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 active:scale-[0.99]"
        >
          <Plus className="h-4 w-4" />
          New Transcript
        </button>
      </div>

      {/* Active Unsaved Draft Banner */}
      {unsavedDraft && (
        <div className="px-3 pb-2">
          <div
            className={`group relative rounded-xl border p-2.5 transition ${
              activeTranscriptId === 'draft'
                ? 'border-amber-300 bg-amber-50/90 dark:border-amber-700/70 dark:bg-amber-950/40'
                : 'border-amber-200/80 bg-amber-50/40 hover:bg-amber-50/80 dark:border-amber-800/40 dark:bg-amber-950/20'
            }`}
          >
            <button
              type="button"
              onClick={() => {
                onSelectDraft();
                onCloseMobile();
              }}
              className="w-full pr-6 text-left"
            >
              <div className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-amber-500" />
                <span className="text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                  Unsaved Draft
                </span>
              </div>
              <p className="mt-0.5 truncate text-xs font-semibold text-slate-900 dark:text-white">
                {unsavedDraft.fileName}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                {unsavedDraft.messages.length} turns &bull; Staged audio ready
              </p>
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDiscardDraft();
              }}
              title="Discard unsaved draft & delete temp audio"
              aria-label="Discard unsaved draft"
              className="absolute right-2 top-2 rounded-md p-1 text-slate-400 transition hover:bg-rose-100 hover:text-rose-600 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Search */}
      <div className="px-3 pb-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search saved recordings..."
            className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700/80 dark:bg-slate-800/60 dark:text-slate-200 dark:focus:bg-slate-800"
          />
        </div>
      </div>

      {/* Saved Recordings List */}
      <div className="flex-1 overflow-y-auto px-2 py-1">
        <div className="flex items-center justify-between px-2 py-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            Saved Recordings ({filteredRecordings.length})
          </span>
          <button
            type="button"
            onClick={onRetryLoad}
            title="Refresh saved recordings"
            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-300"
          >
            <RefreshCw className={`h-3 w-3 ${isLoadingRecordings ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {isLoadingRecordings && recordings.length === 0 ? (
          <div className="flex items-center justify-center py-8 text-xs text-slate-500 dark:text-slate-400">
            <Loader2 className="mr-2 h-4 w-4 animate-spin text-indigo-600" />
            Loading recordings...
          </div>
        ) : loadError ? (
          <div className="mx-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 dark:border-rose-800/60 dark:bg-rose-950/40 dark:text-rose-300">
            <p className="font-semibold">Could not load recordings</p>
            <p className="mt-0.5 text-[11px] opacity-90">{loadError}</p>
            <button
              type="button"
              onClick={onRetryLoad}
              className="mt-2 font-semibold underline"
            >
              Retry
            </button>
          </div>
        ) : filteredRecordings.length === 0 ? (
          <div className="px-3 py-8 text-center">
            <FileText className="mx-auto mb-2 h-6 w-6 text-slate-300 dark:text-slate-600" />
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {recordings.length === 0
                ? 'No saved recordings yet. Transcribe audio and click Save Transcript.'
                : 'No matching recordings found.'}
            </p>
          </div>
        ) : (
          <ul className="space-y-1">
            {filteredRecordings.map((recording) => {
              const isActive = activeTranscriptId === recording.id;
              const isDeleting = deletingRecordingId === recording.id;
              const messages = Array.isArray(recording.messages) ? recording.messages : [];
              const speakerCount = new Set(messages.map((m) => m.speaker)).size;

              return (
                <li key={recording.id} className="group relative">
                  <button
                    type="button"
                    disabled={isDeleting}
                    onClick={() => {
                      onSelectRecording(recording.id);
                      onCloseMobile();
                    }}
                    className={`w-full rounded-xl px-3 py-2.5 text-left transition ${
                      isActive
                        ? 'bg-indigo-50 text-indigo-950 ring-1 ring-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-100 dark:ring-indigo-800/60'
                        : 'text-slate-700 hover:bg-slate-100/80 dark:text-slate-300 dark:hover:bg-slate-800/60'
                    } ${isDeleting ? 'opacity-50' : ''}`}
                  >
                    <div className="flex items-start justify-between gap-2 pr-6">
                      <span className="line-clamp-1 text-xs font-semibold">
                        {recording.file_name}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-2.5 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        <Users className="h-3 w-3" />
                        {speakerCount}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <MessageSquare className="h-3 w-3" />
                        {messages.length}
                      </span>
                      {recording.drive_file_id && (
                        <span
                          className="inline-flex items-center gap-0.5 text-emerald-600 dark:text-emerald-400"
                          title="Archived on Google Drive"
                        >
                          <HardDrive className="h-3 w-3" />
                        </span>
                      )}
                      <span className="ml-auto truncate text-[10px]">
                        {formatRelativeDate(recording.created_at)}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[10px] text-slate-400 dark:text-slate-500">
                      {formatFileSize(Number(recording.file_size_bytes) || 0)}
                    </div>
                  </button>

                  <button
                    type="button"
                    disabled={isDeleting}
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteRecording(recording);
                    }}
                    title="Delete recording & Google Drive audio"
                    aria-label={`Delete ${recording.file_name}`}
                    className="absolute right-2 top-2.5 rounded-md p-1 text-slate-400 opacity-0 transition hover:bg-rose-50 hover:text-rose-600 group-hover:opacity-100 focus:opacity-100 disabled:opacity-100 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                  >
                    {isDeleting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-rose-500" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Footer Info */}
      <div className="border-t border-slate-200/80 px-4 py-3 dark:border-slate-800/80">
        <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
          Unsaved audio is staged temporarily; saving archives audio to Google Drive and stores transcripts in Supabase.
        </p>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sidebar */}
      <aside className="hidden h-full w-72 shrink-0 lg:block">{sidebarContent}</aside>

      {/* Mobile Drawer */}
      {isOpenMobile && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
            onClick={onCloseMobile}
          />
          <aside className="relative z-10 h-full w-72 max-w-[85vw] shadow-2xl">
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
}
