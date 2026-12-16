import { track } from "@vercel/analytics";
import { useAuthStore } from "@/stores/auth-store";
import { usePlayerStore } from "@/stores/player-store";

const PLAYED_SECONDS = 30;

export function observePlayback(
  audio: HTMLAudioElement,
  accountId: string,
  listener: string,
) {
  let selection: number | null = null;
  let previousTime: number | null = null;
  let playedSeconds = 0;

  function send(event: "track_started" | "track_played") {
    const auth = useAuthStore.getState();
    const player = usePlayerStore.getState();
    if (
      auth.isLoggingOut ||
      auth.user?.id !== accountId ||
      player.playbackAccountId !== accountId ||
      !player.currentTrack ||
      player.audio !== audio
    )
      return;
    try {
      track(event, { listener });
    } catch {
      // Analytics is best effort, including when a browser blocks the script.
    }
  }

  function playing() {
    if (audio.paused || audio.ended) return;
    const { playbackSelectionId } = usePlayerStore.getState();
    if (selection !== playbackSelectionId) {
      selection = playbackSelectionId;
      playedSeconds = 0;
      send("track_started");
    }
    previousTime = audio.currentTime;
  }

  // Measure progress between media events, excluding seeks and time spent
  // paused or buffering. A retry may replace the source mid-selection.
  function progress() {
    if (
      previousTime === null ||
      playedSeconds >= PLAYED_SECONDS ||
      audio.seeking ||
      selection !== usePlayerStore.getState().playbackSelectionId
    )
      return;
    playedSeconds += Math.max(0, audio.currentTime - previousTime);
    previousTime = audio.currentTime;
    if (playedSeconds >= PLAYED_SECONDS) send("track_played");
  }

  function interrupt() {
    previousTime = null;
  }

  function seeked() {
    if (!audio.paused) previousTime = audio.currentTime;
  }

  function ended() {
    progress();
    interrupt();
    // Repeat-one restarts the existing selection without loading a new file.
    selection = null;
  }

  const controller = new AbortController();
  const options = { signal: controller.signal };
  audio.addEventListener("playing", playing, options);
  audio.addEventListener("timeupdate", progress, options);
  audio.addEventListener("seeking", interrupt, options);
  audio.addEventListener("seeked", seeked, options);
  audio.addEventListener("emptied", interrupt, options);
  audio.addEventListener("pause", interrupt, options);
  audio.addEventListener("ended", ended, options);
  return () => controller.abort();
}
