"use client";

import { useEffect } from "react";
import { AppHeader } from "@/components/app-header";
import { AuthBootstrap } from "@/components/auth-bootstrap";
import { CloudLibrarySync } from "@/components/cloud-library-sync";
import { GooglePickerCloseButton } from "@/components/google-picker-close-button";
import { GooglePickerScripts } from "@/components/google-picker-scripts";
import { MetadataIndexProvider } from "@/components/metadata-index-provider";
import { OfflineStatusBanner } from "@/components/offline-status-banner";
import { Providers } from "@/components/providers";
import { RequiredAppDataGate } from "@/components/required-appdata-gate";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { AuthUser } from "@/lib/auth-session";
import { startOfflineDownloads } from "@/lib/offline-download-manager";
import { observePlayback } from "@/lib/playback-analytics";
import { usePlayerStore } from "@/stores/player-store";

interface AppShellProps {
  children: React.ReactNode;
  initialUser: AuthUser | null;
  playbackListener: string;
  initialAccountGeneration?: string;
  initialGrantedScopes?: string[];
}

function ReadyRuntime() {
  useEffect(() => startOfflineDownloads(), []);
  return null;
}

export function AppShell({
  children,
  initialUser,
  playbackListener,
  initialAccountGeneration,
  initialGrantedScopes,
}: AppShellProps) {
  // The audio element can survive a temporary unmount of the player UI.
  const audio = usePlayerStore((state) => state.audio);
  const accountId = initialUser?.id;
  useEffect(() => {
    if (audio && accountId)
      return observePlayback(audio, accountId, playbackListener);
  }, [audio, accountId, playbackListener]);

  return (
    <>
      <AuthBootstrap initialUser={initialUser} />
      <RequiredAppDataGate
        initialUser={initialUser}
        initialAccountGeneration={initialAccountGeneration}
        initialGrantedScopes={initialGrantedScopes}
      >
        <Providers>
          <TooltipProvider>
            <ReadyRuntime />
            <MetadataIndexProvider />
            <Toaster position="top-center" />
            <CloudLibrarySync />
            <GooglePickerScripts />
            <GooglePickerCloseButton />
            {/* Apply the top inset once, including when the offline banner is
                visible. Scope touch rules to app chrome so marketing text
                remains selectable. */}
            <div
              data-app-shell
              className="flex h-dvh flex-col overflow-hidden pt-safe"
            >
              <OfflineStatusBanner />
              <AppHeader />
              <div className="flex-1 overflow-hidden">{children}</div>
            </div>
          </TooltipProvider>
        </Providers>
      </RequiredAppDataGate>
    </>
  );
}
