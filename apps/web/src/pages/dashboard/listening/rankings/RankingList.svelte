<script lang="ts">
  import type { RankingListModel } from "../../../../models/listening";
  import {
    CONTENT,
    rangeLabel,
    rankingTitle,
  } from "../../../../services/content";
  import { createSearchIndex } from "../../../../services/search";
  import Button from "../../../../ui/components/Button.svelte";
  import Panel from "../../../../ui/components/Panel.svelte";
  import SearchInput from "../../../../ui/components/SearchInput.svelte";
  import AlbumRankingMethod from "./AlbumRankingMethod.svelte";
  import RankingRow from "./RankingRow.svelte";

  type Props = {
    model: RankingListModel;
  };

  let { model }: Props = $props();
  let query = $state("");

  $effect(() => {
    model.type;
    query = "";
  });

  const searchIndex = $derived(
    createSearchIndex(model.rows, (row) => ({
      fields: row.searchFields ?? [row.title, row.subtitle],
      year: row.releaseYear ?? null,
    })),
  );

  const filteredRows = $derived(searchIndex.search(query));
  const isFiltering = $derived(Boolean(query.trim()));

  const placeholder = $derived(
    model.type === "artists"
      ? "Filter artists or genre…"
      : model.type === "albums"
        ? "Filter albums, artist, or year (e.g. 90s, 1997)…"
        : "Filter tracks, artist, album, or year (e.g. 90s, 2024)…",
  );

  const subtitle = $derived(
    isFiltering
      ? `${rangeLabel(model.range)} · Showing ${filteredRows.length} of ${model.rows.length}${
          model.showTrend ? ` · ${CONTENT.ranking.movement}` : ""
        }`
      : `${rangeLabel(model.range)} · ${CONTENT.ranking.showingPrefix} ${model.rows.length}${
          model.showTrend ? ` · ${CONTENT.ranking.movement}` : ""
        }`,
  );
</script>

<Panel
  title={rankingTitle(model.type)}
  {subtitle}
  dataComponent="ranking-list"
>
  {#if model.type === "albums"}
    <AlbumRankingMethod />
  {/if}
  {#if model.rows.length > 0}
    <SearchInput
      value={query}
      label={`Search ${rankingTitle(model.type)}`}
      {placeholder}
      shortcut
      class="mb-3"
      onchange={(next) => (query = next)}
    />
  {/if}
  {#key `${model.type}:${model.range}`}
    <ol class="m-0 grid list-none p-0 motion-safe:animate-[panel-in_220ms_ease-out]">
      {#if model.rows.length === 0}
        <li role="status" class="px-2 py-6 text-center text-muted">
          {CONTENT.ranking.empty}
        </li>
      {:else if filteredRows.length === 0}
        <li role="status" class="flex flex-col items-center gap-3 px-2 py-8 text-center">
          <p class="m-0 text-sm text-muted">
            No matches for “{query.trim()}”.
          </p>
          <Button
            variant="secondary"
            size="compact"
            onclick={() => (query = "")}
          >
            Clear search
          </Button>
        </li>
      {:else}
        {#each filteredRows as row (`${row.rank}:${row.id}`)}
          <RankingRow {row} showTrend={model.showTrend} />
        {/each}
      {/if}
    </ol>
  {/key}
</Panel>
