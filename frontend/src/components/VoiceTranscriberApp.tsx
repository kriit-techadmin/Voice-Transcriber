'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Menu, Moon, Sun } from 'lucide-react';
import { AudioUploader } from '@/components/AudioUploader';
import { SessionSidebar } from '@/components/SessionSidebar';
import {
  TranscriptWorkspace,
  type WorkspaceTranscriptData,
} from '@/components/TranscriptWorkspace';
import {
  deleteRecordingFromDrive,
  deleteRecordingInDb,
  fetchRecordings,
  insertRecording,
  updateRecordingInDb,
  uploadRecordingToDrive,
} from '@/lib/driveStorage';
import { buildInitialSpeakerProfiles } from '@/lib/speakers';
import {
  loadRecordingSpeakerProfiles,
  loadThemePreference,
  saveRecordingSpeakerProfiles,
  saveThemePreference,
} from '@/lib/storage';
import {
  deleteTempAudioKeepalive,
  generateUuid,
  removeTempAudio,
} from '@/lib/transcription';
import type {
  ChatMessage,
  Recording,
  SaveStage,
  SpeakerProfile,
  TranscribeEdgeResponse,
  UnsavedDraft,
} from '@/types/transcript';

export function VoiceTranscriberApp() {
  const [recordings, setRecordings] = useState<Recording[]>([]);
  const [isLoadingRecordings, setIsLoadingRecordings] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [unsavedDraft, setUnsavedDraft] = useState<UnsavedDraft | null>(null);
  const [activeView, setActiveView] = useState<'new' | 'draft' | string>('new');

  const [saveStage, setSaveStage] = useState<SaveStage>('idle');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [deletingRecordingId, setDeletingRecordingId] = useState<string | null>(null);
  const [syncingRecordingId, setSyncingRecordingId] = useState<string | null>(null);

  const [speakerProfilesByRec, setSpeakerProfilesByRec] = useState<
    Record<string, Record<string, SpeakerProfile>>
  >({});
  const [hydrated, setHydrated] = useState(false);

  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Keeps temporary in-memory object URLs for audio transcribed during this browser session
  const [audioUrls, setAudioUrls] = useState<Record<string, string>>({});
  const audioUrlsRef = useRef<Record<string, string>>({});
  audioUrlsRef.current = audioUrls;

  const unsavedDraftRef = useRef<UnsavedDraft | null>(null);
  unsavedDraftRef.current = unsavedDraft;

  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const notify = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
    }, 2800);
  }, []);

  const refreshRecordings = useCallback(async (selectFirstIfEmpty = false) => {
    setIsLoadingRecordings(true);
    setLoadError(null);
    try {
      const rows = await fetchRecordings();
      setRecordings(rows);
      if (selectFirstIfEmpty && rows.length > 0 && !unsavedDraftRef.current) {
        setActiveView((prev) => (prev === 'new' ? rows[0].id : prev));
      }
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Failed to load recordings.'
      );
    } finally {
      setIsLoadingRecordings(false);
    }
  }, []);

  useEffect(() => {
    const savedProfiles = loadRecordingSpeakerProfiles();
    setSpeakerProfilesByRec(savedProfiles);

    const initialTheme = loadThemePreference();
    setTheme(initialTheme);
    document.documentElement.classList.toggle('dark', initialTheme === 'dark');
    setHydrated(true);

    void refreshRecordings(true);

    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      Object.values(audioUrlsRef.current).forEach((url) => URL.revokeObjectURL(url));
      if (unsavedDraftRef.current?.audioPreviewUrl) {
        URL.revokeObjectURL(unsavedDraftRef.current.audioPreviewUrl);
      }
    };
  }, [refreshRecordings]);

  useEffect(() => {
    if (hydrated) {
      saveRecordingSpeakerProfiles(speakerProfilesByRec);
    }
  }, [speakerProfilesByRec, hydrated]);

  // Case 4: Delete unsaved tempPath if browser tab closes before Save Transcript
  useEffect(() => {
    const tempPath = unsavedDraft?.tempPath;
    if (!tempPath) return;

    const handleBeforeUnload = () => {
      deleteTempAudioKeepalive(tempPath);
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [unsavedDraft?.tempPath]);

  const toggleTheme = () => {
    const nextTheme = theme === 'dark' ? 'light' : 'dark';
    setTheme(nextTheme);
    saveThemePreference(nextTheme);
    document.documentElement.classList.toggle('dark', nextTheme === 'dark');
  };

  // Case 3 helper: Clean up unsaved tempPath when user clears/replaces or clicks New Transcript
  const discardUnsavedDraft = useCallback(
    async (silent = false) => {
      const current = unsavedDraftRef.current;
      if (!current) return;

      await removeTempAudio(current.tempPath);
      if (current.audioPreviewUrl) {
        URL.revokeObjectURL(current.audioPreviewUrl);
      }
      setUnsavedDraft(null);
      setSaveStage('idle');
      setSaveError(null);
      setActiveView((prev) => (prev === 'draft' ? 'new' : prev));

      if (!silent) {
        notify('Discarded unsaved draft and removed temporary audio');
      }
    },
    [notify]
  );

  const handleNewTranscript = () => {
    if (unsavedDraft) {
      void discardUnsavedDraft(true);
    }
    setActiveView('new');
  };

  const handleTranscriptionComplete = (
    file: File,
    previewUrl: string | null,
    result: TranscribeEdgeResponse & { tempPath: string }
  ) => {
    if (unsavedDraft?.audioPreviewUrl) {
      URL.revokeObjectURL(unsavedDraft.audioPreviewUrl);
    }

    const draft: UnsavedDraft = {
      id: generateUuid(),
      file,
      fileName: file.name,
      fileSize: file.size,
      tempPath: result.tempPath,
      audioPreviewUrl: previewUrl,
      modelUsed: result.model_used,
      messages: result.messages,
      speakerProfiles: buildInitialSpeakerProfiles(result.messages),
      createdAt: new Date().toISOString(),
    };

    setUnsavedDraft(draft);
    setSaveStage('idle');
    setSaveError(null);
    setActiveView('draft');
    notify(
      `Transcribed ${result.messages.length} turns — review and click Save Transcript to archive`
    );
  };

  // Case 2: Save Transcript -> archive to Google Drive -> insert public.recordings -> delete tempPath
  const handleSaveTranscript = async () => {
    if (!unsavedDraft) return;
    setSaveError(null);

    try {
      setSaveStage('archiving');
      const driveResult = await uploadRecordingToDrive(
        unsavedDraft.tempPath,
        unsavedDraft.fileName
      );

      setSaveStage('saving');
      const savedRow = await insertRecording({
        file_name: unsavedDraft.fileName,
        file_size_bytes: unsavedDraft.fileSize,
        messages: unsavedDraft.messages,
        drive_file_id: driveResult.drive_file_id,
        drive_file_url: driveResult.drive_file_url,
      });

      setSaveStage('cleaning');
      await removeTempAudio(unsavedDraft.tempPath);

      if (unsavedDraft.audioPreviewUrl) {
        const previewUrl = unsavedDraft.audioPreviewUrl;
        setAudioUrls((prev) => ({ ...prev, [savedRow.id]: previewUrl }));
      }

      setSpeakerProfilesByRec((prev) => ({
        ...prev,
        [savedRow.id]: unsavedDraft.speakerProfiles,
      }));

      setRecordings((prev) => [savedRow, ...prev]);
      setUnsavedDraft(null);
      setSaveStage('idle');
      setActiveView(savedRow.id);
      notify('Archived audio to Google Drive and saved transcript');
    } catch (err) {
      setSaveStage('error');
      setSaveError(
        err instanceof Error ? err.message : 'Failed to archive and save transcript.'
      );
    }
  };

  const handleDeleteRecording = async (recording: Recording) => {
    setDeletingRecordingId(recording.id);
    try {
      if (recording.drive_file_id) {
        await deleteRecordingFromDrive(recording.drive_file_id);
      }
      await deleteRecordingInDb(recording.id);

      setRecordings((prev) => {
        const remaining = prev.filter((item) => item.id !== recording.id);
        if (activeView === recording.id) {
          setActiveView(
            unsavedDraft ? 'draft' : remaining.length > 0 ? remaining[0].id : 'new'
          );
        }
        return remaining;
      });

      const url = audioUrls[recording.id];
      if (url) {
        URL.revokeObjectURL(url);
        setAudioUrls((prev) => {
          const next = { ...prev };
          delete next[recording.id];
          return next;
        });
      }

      setSpeakerProfilesByRec((prev) => {
        const next = { ...prev };
        delete next[recording.id];
        return next;
      });

      notify('Deleted recording and Google Drive audio');
    } catch (err) {
      notify(
        err instanceof Error ? err.message : 'Failed to delete recording.'
      );
    } finally {
      setDeletingRecordingId(null);
    }
  };

  const activeSavedRecording =
    activeView !== 'new' && activeView !== 'draft'
      ? recordings.find((r) => r.id === activeView) || null
      : null;

  const workspaceData: WorkspaceTranscriptData | null =
    activeView === 'draft' && unsavedDraft
      ? {
          id: unsavedDraft.id,
          isUnsaved: true,
          fileName: unsavedDraft.fileName,
          fileSize: unsavedDraft.fileSize,
          modelUsed: unsavedDraft.modelUsed,
          driveFileId: null,
          driveFileUrl: null,
          createdAt: unsavedDraft.createdAt,
          messages: unsavedDraft.messages,
          speakerProfiles: unsavedDraft.speakerProfiles,
        }
      : activeSavedRecording
      ? {
          id: activeSavedRecording.id,
          isUnsaved: false,
          fileName: activeSavedRecording.file_name,
          fileSize: Number(activeSavedRecording.file_size_bytes) || 0,
          driveFileId: activeSavedRecording.drive_file_id,
          driveFileUrl: activeSavedRecording.drive_file_url,
          createdAt: activeSavedRecording.created_at,
          messages: Array.isArray(activeSavedRecording.messages)
            ? activeSavedRecording.messages
            : [],
          speakerProfiles: buildInitialSpeakerProfiles(
            Array.isArray(activeSavedRecording.messages)
              ? activeSavedRecording.messages
              : [],
            speakerProfilesByRec[activeSavedRecording.id] || {}
          ),
        }
      : null;

  const handleUpdateMessages = (nextMessages: ChatMessage[]) => {
    if (activeView === 'draft' && unsavedDraft) {
      setUnsavedDraft({ ...unsavedDraft, messages: nextMessages });
      return;
    }

    if (activeSavedRecording) {
      const targetId = activeSavedRecording.id;
      setRecordings((prev) =>
        prev.map((item) =>
          item.id === targetId ? { ...item, messages: nextMessages } : item
        )
      );
      setSyncingRecordingId(targetId);
      void updateRecordingInDb(targetId, { messages: nextMessages })
        .then((updated) => {
          setRecordings((prev) =>
            prev.map((item) => (item.id === targetId ? updated : item))
          );
        })
        .catch((err) => {
          notify(err instanceof Error ? err.message : 'Failed to sync edits');
        })
        .finally(() => {
          setSyncingRecordingId((curr) => (curr === targetId ? null : curr));
        });
    }
  };

  const handleUpdateFileName = (nextFileName: string) => {
    if (activeView === 'draft' && unsavedDraft) {
      setUnsavedDraft({ ...unsavedDraft, fileName: nextFileName });
      return;
    }

    if (activeSavedRecording) {
      const targetId = activeSavedRecording.id;
      setRecordings((prev) =>
        prev.map((item) =>
          item.id === targetId ? { ...item, file_name: nextFileName } : item
        )
      );
      setSyncingRecordingId(targetId);
      void updateRecordingInDb(targetId, { file_name: nextFileName })
        .then((updated) => {
          setRecordings((prev) =>
            prev.map((item) => (item.id === targetId ? updated : item))
          );
        })
        .catch((err) => {
          notify(err instanceof Error ? err.message : 'Failed to rename recording');
        })
        .finally(() => {
          setSyncingRecordingId((curr) => (curr === targetId ? null : curr));
        });
    }
  };

  const handleUpdateSpeakerProfiles = (
    nextProfiles: Record<string, SpeakerProfile>
  ) => {
    if (activeView === 'draft' && unsavedDraft) {
      setUnsavedDraft({ ...unsavedDraft, speakerProfiles: nextProfiles });
      return;
    }

    if (activeSavedRecording) {
      const targetId = activeSavedRecording.id;
      setSpeakerProfilesByRec((prev) => ({
        ...prev,
        [targetId]: nextProfiles,
      }));
    }
  };

  return (
    <div className="flex h-screen w-full overflow-hidden bg-slate-50 dark:bg-slate-950">
      <SessionSidebar
        recordings={recordings}
        isLoadingRecordings={isLoadingRecordings}
        loadError={loadError}
        deletingRecordingId={deletingRecordingId}
        unsavedDraft={unsavedDraft}
        activeView={activeView}
        onSelectRecording={(id) => setActiveView(id)}
        onSelectDraft={() => setActiveView('draft')}
        onNewTranscript={handleNewTranscript}
        onDeleteRecording={(rec) => void handleDeleteRecording(rec)}
        onDiscardDraft={() => void discardUnsavedDraft(false)}
        onRetryLoad={() => void refreshRecordings(false)}
        isOpenMobile={isMobileSidebarOpen}
        onCloseMobile={() => setIsMobileSidebarOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Global Top Utility Bar */}
        <div className="flex items-center justify-between border-b border-slate-200/80 bg-white/80 px-4 py-2.5 backdrop-blur-sm dark:border-slate-800/80 dark:bg-slate-900/80 lg:justify-end">
          <button
            type="button"
            onClick={() => setIsMobileSidebarOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 lg:hidden"
          >
            <Menu className="h-4 w-4" />
            Recordings ({recordings.length})
          </button>

          <div className="flex items-center gap-2">
            {workspaceData && (
              <button
                type="button"
                onClick={handleNewTranscript}
                className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-indigo-600 transition hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/50 lg:hidden"
              >
                + New
              </button>
            )}
            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              aria-label="Toggle color theme"
              title="Toggle light/dark mode"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="h-3.5 w-3.5 text-amber-400" />
                  <span className="hidden sm:inline">Light</span>
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5 text-slate-600" />
                  <span className="hidden sm:inline">Dark</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Main Content Area */}
        <main
          className={
            workspaceData
              ? 'min-h-0 flex-1 overflow-y-auto lg:overflow-hidden'
              : 'min-h-0 flex-1 overflow-y-auto'
          }
        >
          {!hydrated ? (
            <div className="flex h-full items-center justify-center">
              <div className="h-7 w-7 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
            </div>
          ) : workspaceData ? (
            <TranscriptWorkspace
              key={workspaceData.id}
              data={workspaceData}
              audioPreviewUrl={
                workspaceData.isUnsaved
                  ? unsavedDraft?.audioPreviewUrl || null
                  : audioUrls[workspaceData.id] || null
              }
              saveStage={workspaceData.isUnsaved ? saveStage : 'idle'}
              saveError={workspaceData.isUnsaved ? saveError : null}
              isDeleting={
                !workspaceData.isUnsaved && deletingRecordingId === workspaceData.id
              }
              isSyncingEdit={
                !workspaceData.isUnsaved && syncingRecordingId === workspaceData.id
              }
              onSaveTranscript={() => void handleSaveTranscript()}
              onDiscardDraft={() => void discardUnsavedDraft(false)}
              onDeleteRecording={
                activeSavedRecording
                  ? () => void handleDeleteRecording(activeSavedRecording)
                  : undefined
              }
              onUpdateMessages={handleUpdateMessages}
              onUpdateFileName={handleUpdateFileName}
              onUpdateSpeakerProfiles={handleUpdateSpeakerProfiles}
              onNotify={notify}
            />
          ) : (
            <AudioUploader
              activeTempPath={unsavedDraft?.tempPath || null}
              onDiscardTempPath={() => discardUnsavedDraft(true)}
              onTranscriptionComplete={handleTranscriptionComplete}
            />
          )}
        </main>
      </div>

      {/* Toast Notification */}
      {toast && (
        <div className="pointer-events-none fixed bottom-5 right-5 z-50 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-medium text-white shadow-lg dark:bg-slate-100 dark:text-slate-900">
          {toast}
        </div>
      )}
    </div>
  );
}
