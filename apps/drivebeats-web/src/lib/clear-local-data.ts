"use client";

import { toast } from "sonner";
import { clearBackgroundProgress } from "@/lib/background-progress-db";
import { clearPendingCollectionSaves } from "@/lib/cloud-library-api";
import { stopDriveAppData } from "@/lib/drive-appdata-client";
import { clearFolderListings } from "@/lib/folder-cache-db";
import { stopMetadataIndex } from "@/lib/metadata-index-coordinator";
import { clearOfflineDownloadDiagnostics } from "@/lib/offline-download-diagnostics";
import { offlineDownloadManager } from "@/lib/offline-download-manager";
import { useAuthStore } from "@/stores/auth-store";
import { useFolderCacheStore } from "@/stores/folder-cache-store";
import { useId3MetadataStore } from "@/stores/id3-metadata-store";
import { useImportedDriveStore } from "@/stores/imported-drive-store";
import { useLibrarySearchStore } from "@/stores/library-search-store";
import { useLibraryStore } from "@/stores/library-store";
import { usePlayerStore } from "@/stores/player-store";
import { usePlaylistStore } from "@/stores/playlist-store";

const APP_STORAGE_KEYS = [
  "sidebar-width",
  "sidebar-folders-collapsed",
  "sidebar-playlists-collapsed",
  "drivebeats-metadata-updated",
  "drivebeats-metadata-clear",
  "drivebeats-metadata-cache-reset",
];

async function purgeServiceWorkerCaches() {
  try {
    if (navigator.serviceWorker?.controller) {
      navigator.serviceWorker.controller.postMessage("CLEAR_CACHES");
    }
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((key) => key.startsWith("drivebeats-"))
        .map((key) => caches.delete(key)),
    );
  } catch {
    // SW or Cache API unavailable
  }
}

export async function clearLocalData() {
  toast.dismiss();
  const accountId = useAuthStore.getState().user?.id;
  if (accountId) await stopDriveAppData(accountId, { clearLocal: true });
  stopMetadataIndex();
  await clearBackgroundProgress();

  usePlayerStore.getState().resetPlayback();
  usePlayerStore.getState().clearCache();
  usePlayerStore.setState({
    currentTrack: null,
    playingFolderStack: [],
    playlistFolderStacks: null,
    playingPlaylistId: null,
    playlist: [],
    currentIndex: -1,
    isPlaying: false,
    duration: 0,
    currentTime: 0,
    volume: 0.7,
    isMuted: false,
    shuffle: false,
    repeat: "off",
    isLoading: false,
  });
  usePlayerStore.persist.clearStorage();

  useLibraryStore.getState().clearAll();
  useLibraryStore.persist.clearStorage();

  usePlaylistStore.getState().clearCloudState();
  usePlaylistStore.persist.clearStorage();

  await useId3MetadataStore.getState().clearAll();

  try {
    await offlineDownloadManager.removeAllDownloads();
  } catch {
    // best-effort
  }

  useFolderCacheStore.getState().clear();
  // `clear()` empties the in-memory map and fires the IndexedDB wipe, but
  // logout redirects right after, so await the wipe here to make sure the
  // persisted folder listings are really gone before the page navigates.
  try {
    await clearFolderListings();
  } catch {
    // best-effort
  }

  // Seal first so a Drive response that was already in flight cannot publish
  // or persist a new account-scoped generation after the wipe.
  try {
    await useLibrarySearchStore.getState().sealAndClear();
  } catch {
    // best-effort
  }

  useImportedDriveStore.getState().clear();
  useImportedDriveStore.persist.clearStorage();

  // Remove account-bearing metadata notifications after clearAll has sent its
  // cross-tab invalidation. Keep drivebeats-drive-scheduling-v1:* state: its
  // account key coordinates old open tabs, and retaining budget/cooldown windows
  // prevents logout/reload from resetting provider protection. A future key
  // pseudonymization needs a coordinated migration rather than deleting state.
  for (const key of APP_STORAGE_KEYS) {
    window.localStorage.removeItem(key);
  }
  await clearPendingCollectionSaves();
  for (const key of Object.keys(window.localStorage)) {
    if (key.startsWith("drivebeats-appdata-ready-v1:"))
      window.localStorage.removeItem(key);
  }
  clearOfflineDownloadDiagnostics();

  await purgeServiceWorkerCaches();
}

export async function logoutAndRedirect() {
  useAuthStore.getState().setLoggingOut(true);
  await clearLocalData();
  await useAuthStore.getState().logout();
  window.location.href = "/";
}
