<script lang="ts">
  import type {
    PlaylistSummary,
    PlaylistTrack,
  } from "../../../models/playlist";
  import { CONTENT } from "../../../services/content";
  import { formatDuration } from "../../../utils/format";
  import { safeSpotifyUrl } from "../../../utils/url";
  import Artwork from "../../../ui/components/Artwork.svelte";
  import Button from "../../../ui/components/Button.svelte";

  type Props = {
    selected: PlaylistSummary;
    tracks: PlaylistTrack[];
    loading: boolean;
    error: string;
    needsPermission: boolean;
    onselect: (playlistId: string) => void;
    onreconnect: () => void;
  };

  let {
    selected,
    tracks,
    loading,
    error,
    needsPermission,
    onselect,
    onreconnect,
  }: Props = $props();

  let showAll = $state(false);

  $effect(() => {
    selected.id;
    showAll = false;
  });

  const visibleTracks = $derived(showAll ? tracks : tracks.slice(0, 100));
  const rowClass =
    "group grid min-h-[4.5rem] grid-cols-[1.75rem_2.75rem_minmax(0,1fr)_auto] items-center gap-3 rounded-r-control border-b border-l-2 border-b-line/70 border-l-transparent px-2.5 py-3 text-inherit no-underline last:border-b-0 motion-safe:transition-colors hover:border-l-highlight/70 hover:bg-foreground/[0.045] active:bg-foreground/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-highlight sm:grid-cols-[1.75rem_3rem_minmax(0,1fr)_auto]";
</script>

<div class="mt-6 flex items-center justify-between gap-3 border-b border-line pb-3">
  <h3 class="m-0 text-sm font-bold">{CONTENT.playlists.tracksTitle}</h3>
  <span class="text-xs tabular-nums text-muted">
    {tracks.length} {CONTENT.playlists.trackCount}
  </span>
</div>

{#snippet trackContent(track: PlaylistTrack, index: number)}
  <span class="grid size-7 place-items-center text-xs font-bold tabular-nums text-muted">
    {index + 1}
  </span>
  <Artwork
    src={track.album.imageUrl}
    title={track.album.title}
    class="size-11 shadow-md motion-safe:transition-transform motion-safe:duration-200 group-hover:scale-105 sm:size-12"
  />
  <span class="min-w-0">
    <span class="flex items-center gap-1.5">
      <span class="line-clamp-1 text-[15px] font-semibold leading-snug">
        {track.title}
      </span>
      {#if track.explicit}
        <span
          aria-label="Explicit"
          class="inline-grid size-4 shrink-0 place-items-center rounded-[3px] bg-foreground/10 text-[10px] font-bold leading-none text-muted"
        >
          E
        </span>
      {/if}
    </span>
    <span class="mt-1 line-clamp-1 text-xs leading-relaxed text-muted">
      {track.artistNames.join(", ")}{track.album.title ? ` · ${track.album.title}` : ""}
    </span>
  </span>
  <span class="justify-self-end text-xs font-medium tabular-nums text-muted">
    {formatDuration(track.durationMs)}
  </span>
{/snippet}

{#if loading}
  <p role="status" class="my-4 text-sm text-muted">
    {CONTENT.playlists.loadingTracks}
  </p>
{:else if error}
  <p
    role="alert"
    class="my-4 text-sm"
    class:text-danger={selected.isOwned ||
      selected.isCollaborative ||
      needsPermission}
    class:text-muted={!selected.isOwned &&
      !selected.isCollaborative &&
      !needsPermission}
  >
    {error}
  </p>
  {#if needsPermission || selected.isOwned || selected.isCollaborative}
    <Button
      variant={needsPermission ? "primary" : "secondary"}
      size="compact"
      onclick={needsPermission
        ? onreconnect
        : () => onselect(selected.id)}
    >
      {needsPermission
        ? CONTENT.playlists.reconnect
        : CONTENT.playlists.retry}
    </Button>
  {/if}
{:else if visibleTracks.length === 0}
  <p class="my-4 text-sm text-muted">{CONTENT.playlists.empty}</p>
{:else}
  <ol class="m-0 grid list-none p-0">
    {#each visibleTracks as track, index (`${index}:${track.id}`)}
      {@const spotifyUrl = safeSpotifyUrl(track.spotifyUrl)}
      <li>
        {#if spotifyUrl}
          <a
            href={spotifyUrl}
            target="_blank"
            rel="noopener noreferrer"
            class={rowClass}
          >
            {@render trackContent(track, index)}
            <span class="sr-only">{CONTENT.ranking.spotifyLink}</span>
          </a>
        {:else}
          <div class={rowClass}>
            {@render trackContent(track, index)}
          </div>
        {/if}
      </li>
    {/each}
  </ol>
  {#if tracks.length > visibleTracks.length}
    <div class="mt-4 flex items-center justify-between gap-3">
      <p class="m-0 text-xs leading-relaxed text-muted">
        Showing first {visibleTracks.length} of {tracks.length} tracks.
      </p>
      <Button
        variant="secondary"
        size="compact"
        onclick={() => (showAll = true)}
      >
        Show all {tracks.length}
      </Button>
    </div>
  {/if}
{/if}
