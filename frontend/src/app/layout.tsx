import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'VoiceScribe — Voice Transcription & Speaker Chat Manager',
  description:
    'Upload voice audio, diarize speakers via Supabase Edge Functions, and manage speaker-separated chat transcripts.',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen font-sans selection:bg-indigo-500/20 selection:text-indigo-700 dark:selection:text-indigo-200">
        {children}
      </body>
    </html>
  );
}
