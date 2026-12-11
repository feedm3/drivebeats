import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { usePlayerStore } from "@/stores/player-store";
import { usePlaylistStore } from "@/stores/playlist-store";
import type { FolderEntry, TrackCollection } from "@/types";
import { AppPageClient } from "./app-page-client";

vi.mock("@/hooks/use-media-query", () => ({ useMediaQuery: () => false }));
vi.mock("@/hooks/use-cached-track-tags", () => ({
  useCachedTrackTags: () => undefined,
}));
vi.mock("@/components/player/player-bar", async () => ({
  PlayerBar: (await import("./player/track-info")).TrackInfo,
}));
vi.mock("@/components/file-browser", () => ({
  FileBrowser: ({
    externalFolderStack,
  }: {
    externalFolderStack: FolderEntry[];
  }) => <h1>{externalFolderStack.at(-1)?.name}</h1>,
}));
vi.mock("@/components/playlist-view", () => ({
  PlaylistView: ({ collection }: { collection: TrackCollection }) => (
    <h1>{collection.name}</h1>
  ),
}));

afterEach(() => {
  cleanup();
  usePlaylistStore.getState().setActivePlaylist(null);
  usePlayerStore.setState(usePlayerStore.getInitialState(), true);
  window.history.replaceState(null, "");
});

it("opens the playing folder from a mobile playlist and returns to that playlist with Back", async () => {
  usePlayerStore.setState({
    currentTrack: { id: "track", name: "Dawn.mp3", mimeType: "audio/mpeg" },
    playingFolderStack: [
      { id: "root", name: "Library" },
      { id: "mixes", name: "Mixes" },
    ],
  });
  render(<AppPageClient hasServerSession />);
  fireEvent.click(await screen.findByRole("button", { name: "Playlists" }));
  fireEvent.click(await screen.findByRole("button", { name: /^Favorites/ }));
  expect(screen.getByRole("heading", { name: "Favorites" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: /Dawn.*Show in Mixes/ }));
  expect(screen.getByRole("heading", { name: "Mixes" })).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Files", pressed: true }),
  ).toBeVisible();
  window.history.back();
  expect(
    await screen.findByRole("heading", { name: "Favorites" }),
  ).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Playlists", pressed: true }),
  ).toBeVisible();
});
