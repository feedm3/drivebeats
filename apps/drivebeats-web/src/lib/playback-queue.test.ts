import { expect, it } from "vitest";
import { createPlaybackSequence } from "./playback-queue";

it("keeps the selected folder and cursor when shuffling a repeated track", () => {
  const repeated = { id: "a", name: "A.wav", mimeType: "audio/wav" };
  const selectedFolder = [{ id: "mixes", name: "Mixes" }];
  const result = createPlaybackSequence(
    [
      repeated,
      { ...repeated, id: "b", name: "B.wav" },
      repeated,
      { ...repeated, id: "c", name: "C.wav" },
    ],
    [[], [], selectedFolder, []],
    2,
    { playedIds: ["b", "a"], remainingIds: ["missing", "c", "a"] },
  );
  expect(result.playbackCursor).toBe(1);
  expect(result.playbackSequence.map((entry) => entry.sourceIndex)).toEqual([
    1, 2, 3,
  ]);
  expect(result.playbackSequence[result.playbackCursor].folderStack).toEqual(
    selectedFolder,
  );
});
