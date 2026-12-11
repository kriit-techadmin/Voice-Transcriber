'use client';

import React, { useEffect, useState } from 'react';
import {
  AlignLeft,
  AlignRight,
  Check,
  GitMerge,
  Plus,
  Users,
  X,
} from 'lucide-react';
import {
  SPEAKER_COLORS,
  SPEAKER_COLOR_ORDER,
  getSpeakerInitials,
  getSpeakerProfile,
} from '@/lib/speakers';
import type {
  ChatMessage,
  SpeakerColorId,
  SpeakerProfile,
} from '@/types/transcript';

interface SpeakerManagerPanelProps {
  messages: ChatMessage[];
  speakerProfiles: Record<string, SpeakerProfile>;
  onUpdateProfile: (speakerKey: string, patch: Partial<SpeakerProfile>) => void;
  onRenameSpeaker: (oldKey: string, nextName: string) => void;
  onMergeSpeakers: (sourceKey: string, targetKey: string) => void;
  onAddSpeaker: (speakerName: string) => void;
  onClose: () => void;
}

export function SpeakerManagerPanel({
  messages,
  speakerProfiles,
  onUpdateProfile,
  onRenameSpeaker,
  onMergeSpeakers,
  onAddSpeaker,
  onClose,
}: SpeakerManagerPanelProps) {
  const [newSpeakerName, setNewSpeakerName] = useState('');
  const [mergeTargets, setMergeTargets] = useState<Record<string, string>>({});
  const [nameDrafts, setNameDrafts] = useState<Record<string, string>>({});

  const speakerKeys = Array.from(
    new Set([
      ...Object.keys(speakerProfiles),
      ...messages.map((m) => m.speaker),
    ])
  );

  useEffect(() => {
    const initial: Record<string, string> = {};
    for (const key of speakerKeys) {
      initial[key] = getSpeakerProfile(key, speakerProfiles).displayName;
    }
    setNameDrafts(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [speakerKeys.join('|')]);

  const statsBySpeaker = speakerKeys.reduce<Record<string, { turns: number; words: number }>>(
    (acc, key) => {
      acc[key] = { turns: 0, words: 0 };
      return acc;
    },
    {}
  );

  for (const msg of messages) {
    if (!statsBySpeaker[msg.speaker]) {
      statsBySpeaker[msg.speaker] = { turns: 0, words: 0 };
    }
    statsBySpeaker[msg.speaker].turns += 1;
    statsBySpeaker[msg.speaker].words += msg.text.trim().split(/\s+/).filter(Boolean).length;
  }

  const handleAddSpeaker = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newSpeakerName.trim();
    if (!trimmed) return;
    onAddSpeaker(trimmed);
    setNewSpeakerName('');
  };

  const commitRename = (key: string) => {
    const draft = (nameDrafts[key] || '').trim();
    const current = getSpeakerProfile(key, speakerProfiles).displayName;
    if (!draft || draft === current) {
      setNameDrafts((prev) => ({ ...prev, [key]: current }));
      return;
    }
    onRenameSpeaker(key, draft);
  };

  return (
    <div className="border-b border-slate-200/90 bg-slate-50/90 px-4 py-4 dark:border-slate-800 dark:bg-slate-900/90 sm:px-6">
      <div className="mx-auto max-w-4xl">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Speaker Manager ({speakerKeys.length})
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            aria-label="Close speaker manager"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          {speakerKeys.map((key, idx) => {
            const profile = getSpeakerProfile(key, speakerProfiles, idx);
            const theme = SPEAKER_COLORS[profile.colorId];
            const stats = statsBySpeaker[key] || { turns: 0, words: 0 };
            const otherKeys = speakerKeys.filter((k) => k !== key);
            const selectedMergeTarget = mergeTargets[key] || otherKeys[0] || '';
            const draftValue = nameDrafts[key] ?? profile.displayName;
            const isDirty = draftValue.trim() !== '' && draftValue.trim() !== profile.displayName;

            return (
              <div
                key={key}
                className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs dark:border-slate-800 dark:bg-slate-950/60"
              >
                <div className="flex items-center gap-2.5">
                  <div
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold ${theme.avatarBg}`}
                  >
                    {getSpeakerInitials(profile.displayName)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={draftValue}
                        onChange={(e) =>
                          setNameDrafts((prev) => ({
                            ...prev,
                            [key]: e.target.value,
                          }))
                        }
                        onBlur={() => commitRename(key)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            commitRename(key);
                          }
                        }}
                        aria-label={`Display name for ${key}`}
                        className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      />
                      {isDirty && (
                        <button
                          type="button"
                          onClick={() => commitRename(key)}
                          title="Apply speaker name"
                          className="rounded-lg bg-indigo-600 p-1.5 text-white hover:bg-indigo-700"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      {stats.turns} turns &bull; {stats.words} words
                    </p>
                  </div>
                </div>

                {/* Color & Alignment Controls */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {SPEAKER_COLOR_ORDER.map((colorId: SpeakerColorId) => {
                      const c = SPEAKER_COLORS[colorId];
                      const active = profile.colorId === colorId;
                      return (
                        <button
                          key={colorId}
                          type="button"
                          onClick={() => onUpdateProfile(key, { colorId })}
                          title={c.label}
                          className={`h-4 w-4 rounded-full transition ${c.dot} ${
                            active
                              ? 'scale-110 ring-2 ring-slate-900 ring-offset-2 dark:ring-white dark:ring-offset-slate-950'
                              : 'opacity-70 hover:opacity-100'
                          }`}
                          aria-label={`Set ${profile.displayName} color to ${c.label}`}
                        />
                      );
                    })}
                  </div>

                  <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-900">
                    <button
                      type="button"
                      onClick={() => onUpdateProfile(key, { side: 'left' })}
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition ${
                        profile.side === 'left'
                          ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-white'
                          : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                      }`}
                      title="Align bubbles left"
                    >
                      <AlignLeft className="h-3 w-3" />
                      Left
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateProfile(key, { side: 'right' })}
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition ${
                        profile.side === 'right'
                          ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-white'
                          : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                      }`}
                      title="Align bubbles right"
                    >
                      <AlignRight className="h-3 w-3" />
                      Right
                    </button>
                  </div>
                </div>

                {/* Merge Speaker Option */}
                {otherKeys.length > 0 && (
                  <div className="flex items-center gap-2 border-t border-slate-100 pt-2.5 dark:border-slate-800/80">
                    <GitMerge className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    <select
                      value={selectedMergeTarget}
                      onChange={(e) =>
                        setMergeTargets((prev) => ({
                          ...prev,
                          [key]: e.target.value,
                        }))
                      }
                      className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-700 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      {otherKeys.map((targetKey) => (
                        <option key={targetKey} value={targetKey}>
                          Merge into{' '}
                          {getSpeakerProfile(targetKey, speakerProfiles).displayName}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        if (selectedMergeTarget) {
                          onMergeSpeakers(key, selectedMergeTarget);
                        }
                      }}
                      className="rounded-lg bg-slate-200/80 px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:bg-indigo-600 hover:text-white dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-indigo-600"
                    >
                      Merge
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Add Custom Speaker */}
        <form onSubmit={handleAddSpeaker} className="mt-3 flex items-center gap-2">
          <input
            type="text"
            value={newSpeakerName}
            onChange={(e) => setNewSpeakerName(e.target.value)}
            placeholder="Add new speaker label (e.g., Moderator, Sarah)..."
            className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
          />
          <button
            type="submit"
            disabled={!newSpeakerName.trim()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-700 disabled:opacity-40 dark:bg-indigo-600 dark:hover:bg-indigo-700"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Speaker
          </button>
        </form>
      </div>
    </div>
  );
}
