<script lang="ts">
  import type {
    PlaylistSummary,
    PlaylistTrack,
  } from "../../../models/playlist";
  import { CONTENT } from "../../../services/content";
  import { formatTotalDuration } from "../../../utils/format";
  import { safeArtworkUrl, safeSpotifyUrl } from "../../../utils/url";
  import Artwork from "../../../ui/components/Artwork.svelte";
  import Button from "../../../ui/components/Button.svelte";
  import Card from "../../../ui/components/Card.svelte";
  import PlaylistTrackList from "./PlaylistTrackList.svelte";

  type Props = {
    selected: PlaylistSummary | undefined;
    tracks: PlaylistTrack[];
    tracksLoading: boolean;
    tracksError: string;
    needsPermission: boolean;
    onselect: (playlistId: string) => void;
    onreconnect: () => void;
  };

  let {
    selected,
    tracks,
    tracksLoading,
    tracksError,
    needsPermission,
    onselect,
    onreconnect,
  }: Props = $props();

  const selectedUrl = $derived(
    selected ? safeSpotifyUrl(selected.spotifyUrl) : null,
  );
  const glowSrc = $derived(
    selected ? safeArtworkUrl(selected.imageUrl) : null,
  );
  const totalDurationMs = $derived(
    tracks.reduce((sum, track) => sum + (track.durationMs || 0), 0),
  );
  const uniqueArtistsCount = $derived(
    new Set(tracks.flatMap((track) => track.artistNames)).size,
  );
</script>

<Card class="relative overflow-hidden p-4 sm:p-5" dataComponent="playlist-details">
  {#if !selected}
    <h2 class="m-0 text-lg font-bold">{CONTENT.playlists.selectTitle}</h2>
    <p class="mb-0 mt-2 text-sm text-muted">
      {CONTENT.playlists.selectDescription}
    </p>
  {:else}
    {#if glowSrc}
      <img
        src={glowSrc}
        alt=""
        aria-hidden="true"
        class="pointer-events-none absolute -left-10 -top-10 size-56 scale-125 rounded-full object-cover opacity-20 blur-3xl"
      />
    {/if}

    <div class="relative z-10 flex items-start justify-between gap-4">
      <div class="min-w-0">
        <h2 class="m-0 line-clamp-2 text-xl font-bold tracking-[-0.03em]">
          {selected.name}
        </h2>
        <p class="mb-0 mt-1 text-sm text-muted">
          {CONTENT.playlists.ownerPrefix} {selected.ownerName}
        </p>
      </div>
      <span class="shrink-0 rounded-pill border border-line/80 bg-foreground/5 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-muted">
        {selected.isPublic
          ? CONTENT.playlists.public
          : CONTENT.playlists.private}
      </span>
    </div>

    <div class="relative z-10 mt-4 flex items-start gap-4">
      <Artwork
        src={selected.imageUrl}
        title={selected.name}
        size={96}
        class="size-24 shadow-xl"
      />
      <div class="min-w-0">
        <p class="m-0 line-clamp-3 text-sm leading-relaxed text-muted">
          {selected.description || "No playlist description."}
        </p>
        <div class="mt-3 flex flex-wrap gap-1.5">
          <span class="rounded-pill border border-line bg-main/40 px-2.5 py-1 text-[11px] font-semibold tabular-nums text-foreground">
            {selected.trackCount} {CONTENT.playlists.trackCount}
          </span>
          {#if tracks.length > 0}
            <span class="rounded-pill border border-line bg-main/40 px-2.5 py-1 text-[11px] font-semibold tabular-nums text-muted">
              {formatTotalDuration(totalDurationMs)}
            </span>
            <span class="rounded-pill border border-line bg-main/40 px-2.5 py-1 text-[11px] font-semibold tabular-nums text-muted">
              {uniqueArtistsCount} {uniqueArtistsCount === 1 ? "artist" : "artists"}
            </span>
          {/if}
        </div>
      </div>
    </div>

    {#if selectedUrl}
      <Button
        href={selectedUrl}
        external
        variant="secondary"
        block
        class="relative z-10 mt-4"
      >
        {CONTENT.playlists.openSpotify}
      </Button>
    {/if}

    <div class="relative z-10">
      <PlaylistTrackList
        {selected}
        {tracks}
        loading={tracksLoading}
        error={tracksError}
        {needsPermission}
        {onselect}
        {onreconnect}
      />
    </div>
  {/if}
</Card>
