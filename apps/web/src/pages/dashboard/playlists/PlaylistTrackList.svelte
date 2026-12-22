<script lang="ts">
  import type {
    PlaylistSummary,
    PlaylistTrack,
  } from "../../../models/playlist";
  import { CONTENT } from "../../../services/content";
  import { createSearchIndex, parseReleaseYear } from "../../../services/search";
  import { formatDuration } from "../../../utils/format";
  import { safeSpotifyUrl } from "../../../utils/url";
  import Artwork from "../../../ui/components/Artwork.svelte";
  import Button from "../../../ui/components/Button.svelte";
  import SearchInput from "../../../ui/components/SearchInput.svelte";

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
  let query = $state("");

  $effect(() => {
    selected.id;
    showAll = false;
    query = "";
  });

  const indexedTracks = $derived(
    tracks.map((track, index) => ({ track, position: index + 1 })),
  );
  const searchIndex = $derived(
    createSearchIndex(indexedTracks, ({ track }) => ({
      fields: [track.title, ...track.artistNames, track.album.title],
      year: parseReleaseYear(track.album.releaseDate),
    })),
  );
  const matchedTracks = $derived(searchIndex.search(query));
  const isFiltering = $derived(Boolean(query.trim()));
  const visibleTracks = $derived(
    showAll || isFiltering ? matchedTracks : matchedTracks.slice(0, 100),
  );
  const rowClass =
    "group grid min-h-[4.5rem] grid-cols-[1.75rem_2.75rem_minmax(0,1fr)_auto] items-center gap-3 rounded-r-control border-b border-l-2 border-b-line/70 border-l-transparent px-2.5 py-3 text-inherit no-underline last:border-b-0 motion-safe:transition-colors hover:border-l-highlight/70 hover:bg-foreground/[0.045] active:bg-foreground/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-highlight sm:grid-cols-[1.75rem_3rem_minmax(0,1fr)_auto]";
</script>

<div class="mt-6 flex items-center justify-between gap-3 border-b border-line pb-3">
  <h3 class="m-0 text-sm font-bold">{CONTENT.playlists.tracksTitle}</h3>
  <span class="text-xs tabular-nums text-muted">
    {#if isFiltering}
      {matchedTracks.length} of {tracks.length} {CONTENT.playlists.trackCount}
    {:else}
      {tracks.length} {CONTENT.playlists.trackCount}
    {/if}
  </span>
</div>

{#if !loading && !error && tracks.length > 0}
  <SearchInput
    value={query}
    label="Search playlist tracks"
    placeholder="Filter tracks, artist, album, or year…"
    class="mt-3"
    onchange={(next) => (query = next)}
  />
{/if}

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
{:else if tracks.length === 0}
  <p class="my-4 text-sm text-muted">{CONTENT.playlists.empty}</p>
{:else if visibleTracks.length === 0}
  <div role="status" class="my-6 flex flex-col items-center gap-3 text-center">
    <p class="m-0 text-sm text-muted">
      No tracks match “{query.trim()}”.
    </p>
    <Button
      variant="secondary"
      size="compact"
      onclick={() => (query = "")}
    >
      Clear search
    </Button>
  </div>
{:else}
  <ol class="m-0 grid list-none p-0">
    {#each visibleTracks as { track, position } (`${position}:${track.id}`)}
      {@const spotifyUrl = safeSpotifyUrl(track.spotifyUrl)}
      <li>
        {#if spotifyUrl}
          <a
            href={spotifyUrl}
            target="_blank"
            rel="noopener noreferrer"
            class={rowClass}
          >
            {@render trackContent(track, position - 1)}
            <span class="sr-only">{CONTENT.ranking.spotifyLink}</span>
          </a>
        {:else}
          <div class={rowClass}>
            {@render trackContent(track, position - 1)}
          </div>
        {/if}
      </li>
    {/each}
  </ol>
  {#if matchedTracks.length > visibleTracks.length}
    <div class="mt-4 flex items-center justify-between gap-3">
      <p class="m-0 text-xs leading-relaxed text-muted">
        Showing first {visibleTracks.length} of {matchedTracks.length} tracks.
      </p>
      <Button
        variant="secondary"
        size="compact"
        onclick={() => (showAll = true)}
      >
        Show all {matchedTracks.length}
      </Button>
    </div>
  {/if}
{/if}
