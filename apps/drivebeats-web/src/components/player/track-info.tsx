"use client";

import { FolderOpen } from "lucide-react";
import { useCachedTrackTags } from "@/hooks/use-cached-track-tags";
import { resolveTrackMetadata } from "@/lib/track-metadata";
import { usePlayerStore } from "@/stores/player-store";

interface TrackInfoProps {
  onNavigateToTrack?: () => void;
}

export function TrackInfo({ onNavigateToTrack }: TrackInfoProps) {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const playingFolderStack = usePlayerStore((s) => s.playingFolderStack);
  const canNavigate = onNavigateToTrack && playingFolderStack.length > 0;
  const id3 = useCachedTrackTags(currentTrack);
  const { title, subtitle } = resolveTrackMetadata(
    currentTrack?.name ?? "",
    currentTrack?.parentFolderName,
    id3,
  );

  if (!currentTrack) {
    return (
      <div className="min-w-0 flex-1">
        <span className="text-sm text-muted-foreground">No track playing</span>
      </div>
    );
  }

  const label = (
    <span className="min-w-0 flex-1">
      <span className="block truncate text-sm font-semibold">{title}</span>
      {subtitle ? (
        <span className="block truncate text-xs text-muted-foreground">
          {subtitle}
        </span>
      ) : null}
    </span>
  );

  if (!canNavigate)
    return <div className="flex min-w-0 flex-1 items-center">{label}</div>;

  const folder = playingFolderStack[playingFolderStack.length - 1];
  return (
    <button
      type="button"
      className="group flex min-h-11 w-full min-w-0 flex-1 items-center gap-2 rounded-md text-left hover:bg-accent/60 focus-visible:outline-2 focus-visible:outline-ring active:bg-accent"
      onClick={onNavigateToTrack}
      title={`Show in ${folder.name}`}
      aria-label={`${title}${subtitle ? `, ${subtitle}` : ""} — Show in ${folder.name}`}
    >
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary group-hover:bg-primary/20">
        <FolderOpen aria-hidden="true" className="size-4" />
      </span>
      {label}
    </button>
  );
}
