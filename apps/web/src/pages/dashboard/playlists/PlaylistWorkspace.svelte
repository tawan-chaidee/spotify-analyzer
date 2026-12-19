<script lang="ts">
  import type {
    PlaylistSummary,
    PlaylistTrack,
  } from "../../../models/playlist";
  import { CONTENT } from "../../../services/content";
  import { typography } from "../../../ui/styles";
  import PlaylistBrowser from "./PlaylistBrowser.svelte";
  import PlaylistDetails from "./PlaylistDetails.svelte";
  import PlaylistExportPanel from "./PlaylistExportPanel.svelte";

  type Props = {
    playlists: PlaylistSummary[];
    visiblePlaylists: PlaylistSummary[];
    selectedPlaylistId: string | null;
    tracks: PlaylistTrack[];
    loading: boolean;
    tracksLoading: boolean;
    error: string;
    tracksError: string;
    needsPermission: boolean;
    onselect: (playlistId: string) => void;
    onretry: () => void;
    onreconnect: () => void;
  };

  let {
    playlists,
    visiblePlaylists,
    selectedPlaylistId,
    tracks,
    loading,
    tracksLoading,
    error,
    tracksError,
    needsPermission,
    onselect,
    onretry,
    onreconnect,
  }: Props = $props();

  let detailsAnchor = $state<HTMLDivElement | null>(null);

  const selected = $derived(
    playlists.find((playlist) => playlist.id === selectedPlaylistId),
  );

  function handleSelect(playlistId: string) {
    onselect(playlistId);
    if (
      typeof window !== "undefined" &&
      window.innerWidth < 1024 &&
      detailsAnchor
    ) {
      detailsAnchor.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }
</script>

<section aria-labelledby="playlist-library-title">
  <div class="mb-5">
    <h2
      id="playlist-library-title"
      class={`m-0 ${typography.pageTitle}`}
    >
      {CONTENT.playlists.title}
    </h2>
    <p class={`mb-0 mt-2.5 max-w-2xl ${typography.body}`}>
      {CONTENT.playlists.subtitle}
    </p>
  </div>

  <div class="grid gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(420px,1.1fr)]">
    <PlaylistBrowser
      playlists={visiblePlaylists}
      {selectedPlaylistId}
      {loading}
      {error}
      {needsPermission}
      onselect={handleSelect}
      {onretry}
      {onreconnect}
    />

    <aside class="grid content-start gap-4">
      <PlaylistExportPanel
        {playlists}
        {selected}
        {tracks}
        {tracksLoading}
      />
      <div bind:this={detailsAnchor} class="scroll-mt-4">
        <PlaylistDetails
          {selected}
          {tracks}
          {tracksLoading}
          {tracksError}
          {needsPermission}
          {onselect}
          {onreconnect}
        />
      </div>
    </aside>
  </div>
</section>
