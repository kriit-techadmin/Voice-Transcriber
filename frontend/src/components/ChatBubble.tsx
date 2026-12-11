'use client';

import React, { useState } from 'react';
import {
  ArrowUpToLine,
  Check,
  Copy,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import {
  SPEAKER_COLORS,
  getSpeakerInitials,
  getSpeakerProfile,
} from '@/lib/speakers';
import type { ChatMessage, SpeakerProfile } from '@/types/transcription';

interface ChatBubbleProps {
  message: ChatMessage;
  index: number;
  canMergeUp: boolean;
  speakerKeys: string[];
  speakerProfiles: Record<string, SpeakerProfile>;
  searchQuery: string;
  onEditText: (messageId: string, nextText: string) => void;
  onReassignSpeaker: (messageId: string, nextSpeakerKey: string) => void;
  onMergeWithPrevious: (messageId: string) => void;
  onDeleteMessage: (messageId: string) => void;
  onCopyMessage: (text: string) => void;
}

export function ChatBubble({
  message,
  index,
  canMergeUp,
  speakerKeys,
  speakerProfiles,
  searchQuery,
  onEditText,
  onReassignSpeaker,
  onMergeWithPrevious,
  onDeleteMessage,
  onCopyMessage,
}: ChatBubbleProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [draftText, setDraftText] = useState(message.text);
  const [copied, setCopied] = useState(false);

  const profile = getSpeakerProfile(message.speaker, speakerProfiles);
  const theme = SPEAKER_COLORS[profile.colorId];
  const isRight = profile.side === 'right';

  const handleSaveEdit = () => {
    const trimmed = draftText.trim();
    if (!trimmed) return;
    onEditText(message.id, trimmed);
    setIsEditing(false);
  };

  const handleCopy = () => {
    onCopyMessage(message.text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };

  const renderHighlightedText = (text: string) => {
    const query = searchQuery.trim();
    if (!query) return text;

    const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(${escaped})`, 'gi');
    const parts = text.split(regex);

    return parts.map((part, idx) =>
      part.toLowerCase() === query.toLowerCase() ? (
        <mark
          key={idx}
          className="rounded bg-amber-300/80 px-0.5 text-slate-900 dark:bg-amber-400/70"
        >
          {part}
        </mark>
      ) : (
        <React.Fragment key={idx}>{part}</React.Fragment>
      )
    );
  };

  return (
    <div
      className={`group flex w-full gap-3 ${
        isRight ? 'flex-row-reverse' : 'flex-row'
      }`}
    >
      {/* Avatar */}
      <div
        className={`mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold shadow-xs ${theme.avatarBg}`}
        title={profile.displayName}
      >
        {getSpeakerInitials(profile.displayName)}
      </div>

      {/* Bubble + Header */}
      <div
        className={`flex max-w-[85%] flex-col sm:max-w-[75%] ${
          isRight ? 'items-end' : 'items-start'
        }`}
      >
        {/* Meta Row */}
        <div
          className={`mb-1 flex flex-wrap items-center gap-2 ${
            isRight ? 'flex-row-reverse' : 'flex-row'
          }`}
        >
          <select
            value={message.speaker}
            onChange={(e) => onReassignSpeaker(message.id, e.target.value)}
            aria-label={`Reassign speaker for turn ${index + 1}`}
            className={`cursor-pointer rounded-full border-0 px-2.5 py-0.5 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/30 ${theme.badgeBg} ${theme.badgeText}`}
          >
            {speakerKeys.map((key) => (
              <option key={key} value={key}>
                {getSpeakerProfile(key, speakerProfiles).displayName}
              </option>
            ))}
          </select>

          <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
            #{index + 1}
          </span>

          {/* Hover Actions */}
          <div className="flex items-center gap-0.5 opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
            {!isEditing && (
              <button
                type="button"
                onClick={() => {
                  setDraftText(message.text);
                  setIsEditing(true);
                }}
                title="Edit text"
                className="rounded-md p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
            )}
            {canMergeUp && !isEditing && (
              <button
                type="button"
                onClick={() => onMergeWithPrevious(message.id)}
                title="Merge with previous turn"
                className="rounded-md p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <ArrowUpToLine className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={handleCopy}
              title="Copy message"
              className="rounded-md p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-500" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => onDeleteMessage(message.id)}
              title="Delete turn"
              className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Bubble Body */}
        <div
          className={`w-full rounded-2xl border px-4 py-3 text-sm leading-relaxed text-slate-800 shadow-2xs dark:text-slate-100 ${
            theme.bubbleBg
          } ${theme.bubbleBorder} ${
            isRight ? 'rounded-tr-xs' : 'rounded-tl-xs'
          }`}
        >
          {isEditing ? (
            <div className="flex flex-col gap-2">
              <textarea
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                rows={3}
                autoFocus
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                    e.preventDefault();
                    handleSaveEdit();
                  } else if (e.key === 'Escape') {
                    setIsEditing(false);
                    setDraftText(message.text);
                  }
                }}
                className="w-full resize-y rounded-xl border border-slate-300 bg-white p-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
              <div className="flex items-center justify-end gap-2">
                <span className="mr-auto text-[11px] text-slate-400">
                  Ctrl+Enter to save &bull; Esc to cancel
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setIsEditing(false);
                    setDraftText(message.text);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                >
                  <X className="h-3.5 w-3.5" />
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!draftText.trim()}
                  onClick={handleSaveEdit}
                  className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
                >
                  <Check className="h-3.5 w-3.5" />
                  Save
                </button>
              </div>
            </div>
          ) : (
            <p className="whitespace-pre-wrap break-words">
              {renderHighlightedText(message.text)}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
