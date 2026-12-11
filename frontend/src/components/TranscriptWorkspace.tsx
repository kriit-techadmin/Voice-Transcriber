'use client';

import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileAudio,
  HardDrive,
  Loader2,
  MessageSquarePlus,
  Pencil,
  Save,
  Search,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { ChatBubble } from '@/components/ChatBubble';
import { SpeakerManagerPanel } from '@/components/SpeakerManagerPanel';
import {
  SPEAKER_COLORS,
  SPEAKER_COLOR_ORDER,
  downloadTextFile,
  formatFileSize,
  formatRelativeDate,
  formatTranscriptAsJson,
  formatTranscriptAsMarkdown,
  formatTranscriptAsText,
  getSpeakerProfile,
} from '@/lib/speakers';
import { generateUuid } from '@/lib/transcription';
import type {
  ChatMessage,
  SaveStage,
  SpeakerProfile,
} from '@/types/transcript';

export interface WorkspaceTranscriptData {
  id: string;
  isUnsaved: boolean;
  fileName: string;
  fileSize: number;
  modelUsed?: string;
  driveFileId?: string | null;
  driveFileUrl?: string | null;
  createdAt: string;
  messages: ChatMessage[];
  speakerProfiles: Record<string, SpeakerProfile>;
}

interface TranscriptWorkspaceProps {
  data: WorkspaceTranscriptData;
  audioPreviewUrl: string | null;
  saveStage?: SaveStage;
  saveError?: string | null;
  isDeleting?: boolean;
  isSyncingEdit?: boolean;
  onSaveTranscript?: () => void;
  onDiscardDraft?: () => void;
  onDeleteRecording?: () => void;
  onUpdateMessages: (nextMessages: ChatMessage[]) => void;
  onUpdateFileName: (nextFileName: string) => void;
  onUpdateSpeakerProfiles: (nextProfiles: Record<string, SpeakerProfile>) => void;
  onNotify: (message: string) => void;
}

export function TranscriptWorkspace({
  data,
  audioPreviewUrl,
  saveStage = 'idle',
  saveError = null,
  isDeleting = false,
  isSyncingEdit = false,
  onSaveTranscript,
  onDiscardDraft,
  onDeleteRecording,
  onUpdateMessages,
  onUpdateFileName,
  onUpdateSpeakerProfiles,
  onNotify,
}: TranscriptWorkspaceProps) {
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(data.fileName);
  const [showSpeakerManager, setShowSpeakerManager] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [speakerFilter, setSpeakerFilter] = useState<string>('ALL');
  const [copiedAll, setCopiedAll] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);

  const [newTurnSpeaker, setNewTurnSpeaker] = useState<string>(
    Object.keys(data.speakerProfiles)[0] || data.messages[0]?.speaker || 'Speaker 1'
  );
  const [newTurnText, setNewTurnText] = useState('');

  const isSaving =
    saveStage === 'archiving' || saveStage === 'saving' || saveStage === 'cleaning';

  const speakerKeys = useMemo(
    () =>
      Array.from(
        new Set([
          ...Object.keys(data.speakerProfiles),
          ...data.messages.map((m) => m.speaker),
        ])
      ),
    [data.speakerProfiles, data.messages]
  );

  const filteredMessages = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return data.messages.filter((msg) => {
      if (speakerFilter !== 'ALL' && msg.speaker !== speakerFilter) return false;
      if (query && !msg.text.toLowerCase().includes(query)) return false;
      return true;
    });
  }, [data.messages, speakerFilter, searchQuery]);

  const totalWords = useMemo(
    () =>
      data.messages.reduce(
        (sum, m) => sum + m.text.trim().split(/\s+/).filter(Boolean).length,
        0
      ),
    [data.messages]
  );

  const handleSaveTitle = () => {
    const trimmed = titleDraft.trim();
    if (trimmed && trimmed !== data.fileName) {
      onUpdateFileName(trimmed);
      onNotify('Recording name updated');
    }
    setIsEditingTitle(false);
  };

  const handleUpdateProfile = (
    speakerKey: string,
    patch: Partial<SpeakerProfile>
  ) => {
    const existing = getSpeakerProfile(speakerKey, data.speakerProfiles);
    onUpdateSpeakerProfiles({
      ...data.speakerProfiles,
      [speakerKey]: {
        ...existing,
        ...patch,
      },
    });
  };

  const handleRenameSpeaker = (oldKey: string, nextName: string) => {
    const trimmed = nextName.trim();
    if (!trimmed || trimmed === oldKey) return;

    const existingOldProfile = getSpeakerProfile(oldKey, data.speakerProfiles);
    const nextProfiles = { ...data.speakerProfiles };
    delete nextProfiles[oldKey];
    if (!nextProfiles[trimmed]) {
      nextProfiles[trimmed] = {
        ...existingOldProfile,
        displayName: trimmed,
      };
    }

    const nextMessages = data.messages.map((msg) =>
      msg.speaker === oldKey ? { ...msg, speaker: trimmed } : msg
    );

    if (speakerFilter === oldKey) {
      setSpeakerFilter(trimmed);
    }
    if (newTurnSpeaker === oldKey) {
      setNewTurnSpeaker(trimmed);
    }

    onUpdateSpeakerProfiles(nextProfiles);
    onUpdateMessages(nextMessages);
    onNotify(`Renamed "${oldKey}" to "${trimmed}"`);
  };

  const handleMergeSpeakers = (sourceKey: string, targetKey: string) => {
    if (sourceKey === targetKey) return;
    const nextMessages = data.messages.map((msg) =>
      msg.speaker === sourceKey ? { ...msg, speaker: targetKey } : msg
    );
    const nextProfiles = { ...data.speakerProfiles };
    delete nextProfiles[sourceKey];

    if (speakerFilter === sourceKey) {
      setSpeakerFilter('ALL');
    }
    if (newTurnSpeaker === sourceKey) {
      setNewTurnSpeaker(targetKey);
    }

    onUpdateSpeakerProfiles(nextProfiles);
    onUpdateMessages(nextMessages);
    onNotify(
      `Merged ${getSpeakerProfile(sourceKey, data.speakerProfiles).displayName} into ${
        getSpeakerProfile(targetKey, data.speakerProfiles).displayName
      }`
    );
  };

  const handleAddSpeaker = (speakerName: string) => {
    const key = speakerName.trim();
    if (!key) return;
    if (data.speakerProfiles[key]) {
      onNotify(`Speaker "${key}" already exists`);
      return;
    }

    const index = Object.keys(data.speakerProfiles).length;
    const colorId = SPEAKER_COLOR_ORDER[index % SPEAKER_COLOR_ORDER.length];
    onUpdateSpeakerProfiles({
      ...data.speakerProfiles,
      [key]: {
        displayName: key,
        colorId,
        side: index % 2 === 0 ? 'left' : 'right',
      },
    });
    setNewTurnSpeaker(key);
    onNotify(`Added speaker "${key}"`);
  };

  const handleEditMessageText = (messageId: string, nextText: string) => {
    onUpdateMessages(
      data.messages.map((msg) =>
        msg.id === messageId ? { ...msg, text: nextText } : msg
      )
    );
    onNotify('Message updated');
  };

  const handleReassignSpeaker = (messageId: string, nextSpeakerKey: string) => {
    onUpdateMessages(
      data.messages.map((msg) =>
        msg.id === messageId ? { ...msg, speaker: nextSpeakerKey } : msg
      )
    );
  };

  const handleMergeWithPrevious = (messageId: string) => {
    const idx = data.messages.findIndex((m) => m.id === messageId);
    if (idx <= 0) return;

    const prev = data.messages[idx - 1];
    const current = data.messages[idx];
    const mergedText = `${prev.text.trim()} ${current.text.trim()}`;

    const nextMessages = data.messages
      .map((m, i) => (i === idx - 1 ? { ...m, text: mergedText } : m))
      .filter((m) => m.id !== messageId);

    onUpdateMessages(nextMessages);
    onNotify('Merged turn with previous message');
  };

  const handleDeleteMessage = (messageId: string) => {
    onUpdateMessages(data.messages.filter((msg) => msg.id !== messageId));
    onNotify('Message removed');
  };

  const handleAddManualTurn = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTurnText.trim();
    if (!trimmed) return;

    const targetSpeaker = newTurnSpeaker || speakerKeys[0] || 'Speaker 1';
    if (!data.speakerProfiles[targetSpeaker]) {
      const idx = Object.keys(data.speakerProfiles).length;
      onUpdateSpeakerProfiles({
        ...data.speakerProfiles,
        [targetSpeaker]: {
          displayName: targetSpeaker,
          colorId: SPEAKER_COLOR_ORDER[idx % SPEAKER_COLOR_ORDER.length],
          side: idx % 2 === 0 ? 'left' : 'right',
        },
      });
    }

    onUpdateMessages([
      ...data.messages,
      {
        id: generateUuid(),
        speaker: targetSpeaker,
        text: trimmed,
      },
    ]);
    setNewTurnText('');
  };

  const exportable = {
    title: data.fileName.replace(/\.[^/.]+$/, '') || data.fileName,
    fileName: data.fileName,
    fileSize: data.fileSize,
    modelUsed: data.modelUsed,
    driveFileUrl: data.driveFileUrl,
    createdAt: data.createdAt,
    messages: data.messages,
    speakerProfiles: data.speakerProfiles,
  };

  const handleCopyAll = async () => {
    try {
      await navigator.clipboard.writeText(formatTranscriptAsText(exportable));
      setCopiedAll(true);
      onNotify('Copied full dialogue to clipboard');
      setTimeout(() => setCopiedAll(false), 1600);
    } catch {
      onNotify('Could not access clipboard');
    }
  };

  const handleCopySingle = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onNotify('Message copied');
    } catch {
      onNotify('Could not access clipboard');
    }
  };

  const safeSlug =
    exportable.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'transcript';

  const saveButtonLabel =
    saveStage === 'archiving'
      ? 'Archiving recording to Google Drive...'
      : saveStage === 'saving'
      ? 'Saving transcript...'
      : saveStage === 'cleaning'
      ? 'Cleaning up temp audio...'
      : 'Save Transcript';

  const driveEmbedUrl = data.driveFileId
    ? `https://drive.google.com/file/d/${data.driveFileId}/preview`
    : null;

  return (
    <div className="flex flex-col lg:h-full lg:min-h-0 lg:overflow-hidden">
      {/* Workspace Header */}
      <header className="shrink-0 border-b border-slate-200/90 bg-white px-4 py-3 dark:border-slate-800/90 dark:bg-slate-900 sm:px-6">
        <div className="mx-auto flex max-w-7xl flex-col gap-2.5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            {/* Title + File Metadata */}
            <div className="min-w-0 flex-1">
              {isEditingTitle ? (
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={titleDraft}
                    onChange={(e) => setTitleDraft(e.target.value)}
                    autoFocus
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleSaveTitle();
                      if (e.key === 'Escape') {
                        setTitleDraft(data.fileName);
                        setIsEditingTitle(false);
                      }
                    }}
                    className="w-full max-w-md rounded-lg border border-indigo-400 bg-white px-2.5 py-1 text-base font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:bg-slate-950 dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={handleSaveTitle}
                    className="rounded-lg bg-indigo-600 p-1.5 text-white hover:bg-indigo-700"
                    aria-label="Save recording name"
                  >
                    <Check className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTitleDraft(data.fileName);
                      setIsEditingTitle(false);
                    }}
                    className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                    aria-label="Cancel rename"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="truncate text-lg font-bold tracking-tight text-slate-900 dark:text-white">
                    {data.fileName}
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      setTitleDraft(data.fileName);
                      setIsEditingTitle(true);
                    }}
                    className="rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                    title="Rename recording"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  {data.isUnsaved ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                      Unsaved Draft
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">
                      {isSyncingEdit ? 'Syncing...' : 'Saved'}
                    </span>
                  )}
                  {data.modelUsed && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                      <Sparkles className="h-3 w-3" />
                      {data.modelUsed}
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Primary Save / Delete / Export Actions */}
            <div className="flex flex-wrap items-center gap-2">
              {data.isUnsaved && onSaveTranscript && (
                <>
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={onSaveTranscript}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-75"
                  >
                    {isSaving ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    {saveButtonLabel}
                  </button>

                  {onDiscardDraft && (
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={onDiscardDraft}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Clear / Replace
                    </button>
                  )}
                </>
              )}

              {!data.isUnsaved && onDeleteRecording && (
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={onDeleteRecording}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50 dark:border-rose-800/60 dark:bg-rose-950/40 dark:text-rose-300 dark:hover:bg-rose-950/70"
                >
                  {isDeleting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" />
                  )}
                  {isDeleting ? 'Deleting...' : 'Delete'}
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowSpeakerManager((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                  showSpeakerManager
                    ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-500 dark:bg-indigo-950/60 dark:text-indigo-300'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                <Users className="h-3.5 w-3.5" />
                Speakers
              </button>

              <button
                type="button"
                onClick={() => void handleCopyAll()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                {copiedAll ? (
                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedAll ? 'Copied' : 'Copy'}
              </button>

              {/* Export Dropdown */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowExportMenu((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-700 dark:bg-indigo-600 dark:hover:bg-indigo-700"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export
                </button>
                {showExportMenu && (
                  <>
                    <div
                      className="fixed inset-0 z-10"
                      onClick={() => setShowExportMenu(false)}
                    />
                    <div className="absolute right-0 z-20 mt-1.5 w-44 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900">
                      <button
                        type="button"
                        onClick={() => {
                          downloadTextFile(
                            `${safeSlug}.txt`,
                            formatTranscriptAsText(exportable),
                            'text/plain;charset=utf-8'
                          );
                          setShowExportMenu(false);
                          onNotify('Downloaded .txt transcript');
                        }}
                        className="block w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        Plain Text (.txt)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          downloadTextFile(
                            `${safeSlug}.md`,
                            formatTranscriptAsMarkdown(exportable),
                            'text/markdown;charset=utf-8'
                          );
                          setShowExportMenu(false);
                          onNotify('Downloaded .md transcript');
                        }}
                        className="block w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        Markdown (.md)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          downloadTextFile(
                            `${safeSlug}.json`,
                            formatTranscriptAsJson(exportable),
                            'application/json;charset=utf-8'
                          );
                          setShowExportMenu(false);
                          onNotify('Downloaded .json transcript');
                        }}
                        className="block w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        Structured JSON (.json)
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>

          {saveError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200">
              <span className="font-semibold">Save failed:</span> {saveError}
            </div>
          )}
        </div>
      </header>

      {/* Expandable Speaker Manager */}
      {showSpeakerManager && (
        <div className="max-h-[42vh] shrink-0 overflow-y-auto">
          <SpeakerManagerPanel
            messages={data.messages}
            speakerProfiles={data.speakerProfiles}
            onUpdateProfile={handleUpdateProfile}
            onRenameSpeaker={handleRenameSpeaker}
            onMergeSpeakers={handleMergeSpeakers}
            onAddSpeaker={handleAddSpeaker}
            onClose={() => setShowSpeakerManager(false)}
          />
        </div>
      )}

      {/* Side-by-Side Split Layout */}
      <div className="min-h-0 flex-1 p-4 sm:p-5">
        <div className="mx-auto flex h-full min-h-0 max-w-7xl flex-col gap-4 lg:flex-row">
          {/* Left Column: Pinned Audio Player Card */}
          <aside className="shrink-0 lg:w-[340px]">
            <div className="flex flex-col gap-4 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-soft dark:border-slate-800 dark:bg-slate-900">
              {/* File Summary */}
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/70 dark:text-indigo-400">
                  <FileAudio className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    Audio Player
                  </p>
                  <p
                    className="mt-0.5 truncate text-sm font-semibold text-slate-900 dark:text-white"
                    title={data.fileName}
                  >
                    {data.fileName}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {formatFileSize(data.fileSize)} &bull;{' '}
                    {formatRelativeDate(data.createdAt)}
                  </p>
                </div>
              </div>

              {/* Local Audio Preview (Unsaved Draft or In-Session Saved Recording) */}
              {audioPreviewUrl && (
                <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                  <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Audio Preview
                  </p>
                  <audio controls src={audioPreviewUrl} className="h-10 w-full" />
                </div>
              )}

              {/* Google Drive Audio Player (Saved Recordings) */}
              {(driveEmbedUrl || data.driveFileUrl) && (
                <div className="rounded-xl border border-emerald-200/70 bg-emerald-50/40 p-3 dark:border-emerald-900/50 dark:bg-emerald-950/20">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                      <HardDrive className="h-3.5 w-3.5" />
                      Google Drive Audio
                    </span>
                    {data.driveFileUrl && (
                      <a
                        href={data.driveFileUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:underline dark:text-emerald-300"
                      >
                        Open in Drive
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                  {driveEmbedUrl && (
                    <iframe
                      src={driveEmbedUrl}
                      allow="autoplay"
                      title="Google Drive Audio Player"
                      className="h-36 w-full rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950"
                    />
                  )}
                </div>
              )}

              {!audioPreviewUrl && !driveEmbedUrl && !data.driveFileUrl && (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-3 py-5 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400">
                  No audio player preview is available for this record.
                </div>
              )}

              {/* Transcript Stats Grid */}
              <div className="grid grid-cols-3 gap-2 border-t border-slate-100 pt-3 dark:border-slate-800/80">
                <div className="rounded-xl bg-slate-50 px-2.5 py-2 text-center dark:bg-slate-800/50">
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    {speakerKeys.length}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Speakers
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 px-2.5 py-2 text-center dark:bg-slate-800/50">
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    {data.messages.length}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Turns
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 px-2.5 py-2 text-center dark:bg-slate-800/50">
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    {totalWords}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Words
                  </p>
                </div>
              </div>
            </div>
          </aside>

          {/* Right Column: Pinned Search/Filter + Scrollable Chat + Composer */}
          <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-soft dark:border-slate-800 dark:bg-slate-900">
            {/* Pinned Search & Speaker Filter Row */}
            <div className="shrink-0 border-b border-slate-200/80 bg-white px-4 py-3 dark:border-slate-800/80 dark:bg-slate-900 sm:px-5">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[180px] flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search in conversation..."
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-8 text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200 dark:focus:bg-slate-800"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      aria-label="Clear search"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSpeakerFilter('ALL')}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                      speakerFilter === 'ALL'
                        ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                    }`}
                  >
                    All ({data.messages.length})
                  </button>
                  {speakerKeys.map((key, idx) => {
                    const profile = getSpeakerProfile(key, data.speakerProfiles, idx);
                    const theme = SPEAKER_COLORS[profile.colorId];
                    const isSelected = speakerFilter === key;

                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setSpeakerFilter(isSelected ? 'ALL' : key)}
                        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                          isSelected
                            ? `${theme.avatarBg} shadow-xs`
                            : `${theme.badgeBg} ${theme.badgeText} opacity-85 hover:opacity-100`
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            isSelected ? 'bg-white' : theme.dot
                          }`}
                        />
                        {profile.displayName}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Independently Scrollable Chat Timeline */}
            <div className="min-h-[320px] flex-1 overflow-y-auto px-4 py-5 pr-2 sm:px-5 lg:min-h-0">
              <div className="flex flex-col gap-5">
                {filteredMessages.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 px-6 py-12 text-center dark:border-slate-700 dark:bg-slate-950/40">
                    <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                      No messages match the current filter.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setSpeakerFilter('ALL');
                      }}
                      className="mt-3 text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                    >
                      Reset filters
                    </button>
                  </div>
                ) : (
                  filteredMessages.map((msg) => {
                    const originalIndex = data.messages.findIndex((m) => m.id === msg.id);
                    return (
                      <ChatBubble
                        key={msg.id}
                        message={msg}
                        index={originalIndex}
                        canMergeUp={originalIndex > 0 && speakerFilter === 'ALL' && !searchQuery}
                        speakerKeys={speakerKeys}
                        speakerProfiles={data.speakerProfiles}
                        searchQuery={searchQuery}
                        onEditText={handleEditMessageText}
                        onReassignSpeaker={handleReassignSpeaker}
                        onMergeWithPrevious={handleMergeWithPrevious}
                        onDeleteMessage={handleDeleteMessage}
                        onCopyMessage={(text) => void handleCopySingle(text)}
                      />
                    );
                  })
                )}
              </div>
            </div>

            {/* Pinned Add Manual Turn Composer */}
            <form
              onSubmit={handleAddManualTurn}
              className="shrink-0 border-t border-slate-200/80 bg-slate-50/70 px-4 py-3 dark:border-slate-800/80 dark:bg-slate-900/90 sm:px-5"
            >
              <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
                <select
                  value={newTurnSpeaker}
                  onChange={(e) => setNewTurnSpeaker(e.target.value)}
                  aria-label="Speaker for manual turn"
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  {speakerKeys.map((key) => (
                    <option key={key} value={key}>
                      {getSpeakerProfile(key, data.speakerProfiles).displayName}
                    </option>
                  ))}
                </select>

                <input
                  type="text"
                  value={newTurnText}
                  onChange={(e) => setNewTurnText(e.target.value)}
                  placeholder="Append a manual turn or note to this conversation..."
                  className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                />

                <button
                  type="submit"
                  disabled={!newTurnText.trim()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <MessageSquarePlus className="h-3.5 w-3.5" />
                  Add Turn
                </button>
              </div>
            </form>
          </section>
        </div>
      </div>
    </div>
  );
}
