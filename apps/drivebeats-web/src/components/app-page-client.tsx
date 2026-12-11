"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppLoadingShell } from "@/components/app-loading-shell";
import { AuthGuard } from "@/components/auth-guard";
import { PlayerBar } from "@/components/player/player-bar";
import { useMediaQuery } from "@/hooks/use-media-query";
import { getHistoryStateWithFolderStack } from "@/lib/utils";
import { useFolderTreeStore } from "@/stores/folder-tree-store";
import {
  getFavoriteTracks,
  getRecentlyPlayedTracks,
  useLibraryStore,
} from "@/stores/library-store";
import { usePlayerStore } from "@/stores/player-store";
import { usePlaylistStore } from "@/stores/playlist-store";
import type { FolderEntry, TrackCollection } from "@/types";
import {
  FAVORITES_COLLECTION_ID,
  INITIAL_STACK,
  RECENTLY_PLAYED_COLLECTION_ID,
} from "@/types";

const AppDesktopView = dynamic(
  () =>
    import("@/components/app-desktop-view").then((mod) => mod.AppDesktopView),
  {
    loading: () => <AppLoadingShell />,
  },
);

const AppMobileView = dynamic(
  () => import("@/components/app-mobile-view").then((mod) => mod.AppMobileView),
  {
    loading: () => <AppLoadingShell />,
  },
);

type MobileTab = "files" | "playlists";

function tabForHistory(state: History["state"]): MobileTab {
  return state?.activePlaylistId || state?.playlistList ? "playlists" : "files";
}

interface AppPageClientProps {
  hasServerSession: boolean;
}

export function AppPageClient({ hasServerSession }: AppPageClientProps) {
  const isDesktop = useMediaQuery("(min-width: 768px)");

  const [folderStack, setFolderStack] = useState<FolderEntry[]>(() => {
    if (typeof window === "undefined") {
      return INITIAL_STACK;
    }

    const historyFolderStack = window.history.state?.folderStack;
    if (Array.isArray(historyFolderStack) && historyFolderStack.length > 0) {
      return historyFolderStack;
    }

    return INITIAL_STACK;
  });
  const folderStackRef = useRef(folderStack);
  folderStackRef.current = folderStack;

  const currentFolderId = folderStack[folderStack.length - 1].id;

  const activePlaylistId = usePlaylistStore((s) => s.activePlaylistId);
  const setActivePlaylist = usePlaylistStore((s) => s.setActivePlaylist);
  const playlists = usePlaylistStore((s) => s.playlists);
  const libraryTracks = useLibraryStore((s) => s.tracks);
  const favoriteTracks = useMemo(
    () => getFavoriteTracks(libraryTracks),
    [libraryTracks],
  );
  const recentlyPlayedTracks = useMemo(
    () => getRecentlyPlayedTracks(libraryTracks),
    [libraryTracks],
  );

  const [mobileTab, setMobileTab] = useState<MobileTab>(() =>
    typeof window === "undefined"
      ? "files"
      : tabForHistory(window.history.state),
  );
  const [fileSearchResetKey, setFileSearchResetKey] = useState(0);

  const collections: TrackCollection[] = useMemo(
    () => [
      {
        id: FAVORITES_COLLECTION_ID,
        kind: "favorites" as const,
        name: "Favorites",
        tracks: favoriteTracks,
      },
      {
        id: RECENTLY_PLAYED_COLLECTION_ID,
        kind: "recently-played" as const,
        name: "Recently played",
        tracks: recentlyPlayedTracks,
      },
      ...playlists,
    ],
    [favoriteTracks, playlists, recentlyPlayedTracks],
  );

  const activeCollection =
    collections.find((collection) => collection.id === activePlaylistId) ??
    null;

  const selectView = useCallback(
    (tab: MobileTab, playlistId: string | null) => {
      setMobileTab(tab);
      if (usePlaylistStore.getState().activePlaylistId !== playlistId) {
        setActivePlaylist(playlistId);
      }
    },
    [setActivePlaylist],
  );

  const handleFolderNavigate = useCallback(
    (newStack: FolderEntry[]) => {
      // Even reselecting the same folder should exit a search.
      setFolderStack([...newStack]);
      selectView("files", null);
      window.history.pushState(getHistoryStateWithFolderStack(newStack), "");
      useFolderTreeStore.getState().expandPath(newStack.slice(0, -1));
    },
    [selectView],
  );

  const handleNavigateToTrack = useCallback(() => {
    const { playingFolderStack } = usePlayerStore.getState();
    if (!playingFolderStack.length) return;
    setFileSearchResetKey((key) => key + 1);
    handleFolderNavigate(playingFolderStack);
  }, [handleFolderNavigate]);

  const handleSelectPlaylist = useCallback(
    (id: string) => {
      selectView("playlists", id);
      window.history.pushState(
        {
          ...getHistoryStateWithFolderStack(folderStackRef.current, id),
          fromPlaylistList: !!window.history.state?.playlistList,
        },
        "",
      );
    },
    [selectView],
  );

  const handleMobileTabChange = useCallback(
    (tab: MobileTab) => {
      if (tab === mobileTab && !activePlaylistId) return;
      if (tab === "playlists" && window.history.state?.fromPlaylistList) {
        window.history.back();
        return;
      }
      selectView(tab, null);
      const state = getHistoryStateWithFolderStack(folderStackRef.current);
      state.playlistList = tab === "playlists";
      window.history.pushState(state, "");
    },
    [activePlaylistId, mobileTab, selectView],
  );

  useEffect(() => {
    const state = window.history.state;
    selectView(tabForHistory(state), state?.activePlaylistId ?? null);
    if (!window.history.state?.folderStack) {
      window.history.replaceState(
        getHistoryStateWithFolderStack(folderStackRef.current, null),
        "",
      );
    }

    const onPopState = (e: PopStateEvent) => {
      if (
        Array.isArray(e.state?.folderStack) &&
        e.state.folderStack.length > 0
      ) {
        setFolderStack(e.state.folderStack);
      } else {
        setFolderStack(INITIAL_STACK);
      }

      selectView(tabForHistory(e.state), e.state?.activePlaylistId ?? null);
    };

    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [selectView]);

  return (
    <AuthGuard hasServerSession={hasServerSession}>
      {/* `isDesktop` is null until the client has read the real viewport. The
          loading shell picks its layout with CSS, so it is correct on both
          form factors and keeps us from prerendering (and shipping) the wrong
          view chunk before we know which one the visitor needs. */}
      {isDesktop === null ? (
        <AppLoadingShell />
      ) : isDesktop ? (
        <AppDesktopView
          activeCollection={activeCollection}
          activePlaylistId={activePlaylistId}
          currentFolderId={currentFolderId}
          fileSearchResetKey={fileSearchResetKey}
          folderStack={folderStack}
          onFolderNavigate={handleFolderNavigate}
          onSelectPlaylist={handleSelectPlaylist}
        />
      ) : (
        <AppMobileView
          activePlaylistId={activePlaylistId}
          fileSearchResetKey={fileSearchResetKey}
          folderStack={folderStack}
          mobileCollection={activeCollection}
          mobileTab={mobileTab}
          onFolderNavigate={handleFolderNavigate}
          onMobileTabChange={handleMobileTabChange}
          onSelectMobilePlaylist={handleSelectPlaylist}
        />
      )}
      <PlayerBar onNavigateToTrack={handleNavigateToTrack} />
    </AuthGuard>
  );
}
