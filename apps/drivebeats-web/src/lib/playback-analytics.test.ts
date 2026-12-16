import { track } from "@vercel/analytics";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useAuthStore } from "@/stores/auth-store";
import { usePlayerStore } from "@/stores/player-store";
import { getPlaybackListenerId } from "./auth-session";
import { observePlayback } from "./playback-analytics";

vi.mock("@vercel/analytics", () => ({ track: vi.fn() }));

const user = {
  id: "account-a",
  email: "a@example.test",
  name: null,
  picture: null,
};
const file = {
  id: "private-file",
  name: "Private.mp3",
  mimeType: "audio/mpeg",
};
let audio: HTMLAudioElement;
let stop: () => void;
let listener: string;

function media(event: string, time: number) {
  audio.currentTime = time;
  audio.dispatchEvent(new Event(event));
}

beforeEach(() => {
  vi.stubEnv("AUTH_SESSION_SECRET", "synthetic-only");
  listener = getPlaybackListenerId(user.id);
  audio = document.createElement("audio");
  vi.spyOn(audio, "paused", "get").mockReturnValue(false);
  vi.spyOn(audio, "play").mockImplementation(async () => media("playing", 0));
  useAuthStore.setState({ user, authStatus: "authenticated" });
  usePlayerStore.setState({
    audio,
    currentTrack: file,
    playbackAccountId: user.id,
    blobCache: new Map([[file.id, "blob:test"]]),
    prefetchNextTrack: vi.fn(),
  });
  stop = observePlayback(audio, user.id, listener);
});

afterEach(() => {
  stop();
  usePlayerStore.setState(usePlayerStore.getInitialState(), true);
  useAuthStore.setState(useAuthStore.getInitialState(), true);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it("uses a stable, secret-dependent listener across sessions and separates accounts", () => {
  expect(listener).toMatch(/^[a-zA-Z0-9_-]{43}$/);
  expect(getPlaybackListenerId(user.id)).toBe(listener);
  expect(getPlaybackListenerId("account-b")).not.toBe(listener);
  vi.stubEnv("AUTH_SESSION_SECRET", "rotated");
  expect(getPlaybackListenerId(user.id)).not.toBe(listener);
});

it("counts actual progress across pauses, seeks, rebuffering and retries without sending track details", () => {
  media("play", 0);
  media("timeupdate", 90);
  expect(track).not.toHaveBeenCalled();
  media("playing", 0);
  media("timeupdate", 10);
  media("pause", 10);
  media("seeking", 100);
  media("seeked", 100);
  media("playing", 100);
  media("timeupdate", 110);
  media("waiting", 110);
  media("playing", 110);
  media("seeking", 200);
  media("timeupdate", 200);
  media("seeked", 200);
  media("timeupdate", 205);
  media("emptied", 0);
  media("playing", 0);
  media("timeupdate", 4);
  expect(vi.mocked(track).mock.calls).toEqual([
    ["track_started", { listener }],
  ]);
  media("timeupdate", 5);
  media("timeupdate", 50);
  media("playing", 50);
  expect(vi.mocked(track).mock.calls).toEqual([
    ["track_started", { listener }],
    ["track_played", { listener }],
  ]);
});

it("counts new selections of the same file and repeat-one, but not a failed attempt", async () => {
  vi.mocked(audio.play).mockRejectedValueOnce(
    new DOMException("blocked", "NotAllowedError"),
  );
  const { playTrack } = usePlayerStore.getState();
  expect(await playTrack(file, [file], [])).toBe(false);
  expect(track).not.toHaveBeenCalled();
  await playTrack(file, [file], []);
  media("timeupdate", 20);
  await playTrack(file, [file], []);
  media("timeupdate", 20);
  media("ended", 20);
  media("playing", 0);
  media("timeupdate", 30);
  expect(vi.mocked(track).mock.calls.map(([event]) => event)).toEqual([
    "track_started",
    "track_started",
    "track_started",
    "track_played",
  ]);
});

it("stops reporting on logout, a different account or listener cleanup", () => {
  media("playing", 0);
  useAuthStore.setState({ isLoggingOut: true });
  media("timeupdate", 31);
  media("ended", 32);
  useAuthStore.setState({ isLoggingOut: false });
  usePlayerStore.setState({ playbackAccountId: "another" });
  media("playing", 0);
  media("ended", 31);
  stop();
  usePlayerStore.setState({ playbackAccountId: user.id });
  media("playing", 0);
  expect(track).toHaveBeenCalledOnce();
});
