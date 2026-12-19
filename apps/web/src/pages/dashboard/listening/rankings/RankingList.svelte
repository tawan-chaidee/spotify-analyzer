<script lang="ts">
  import type { RankingListModel } from "../../../../models/listening";
  import {
    CONTENT,
    rangeLabel,
    rankingTitle,
  } from "../../../../services/content";
  import Panel from "../../../../ui/components/Panel.svelte";
  import AlbumRankingMethod from "./AlbumRankingMethod.svelte";
  import RankingRow from "./RankingRow.svelte";

  type Props = {
    model: RankingListModel;
    query?: string;
    selectedYear?: string | null;
    yearByTrackId?: ReadonlyMap<string, string>;
    onquerychange?: (value: string) => void;
    onclearyear?: () => void;
  };

  let {
    model,
    query = "",
    selectedYear = null,
    yearByTrackId,
    onquerychange,
    onclearyear,
  }: Props = $props();

  const normalizedQuery = $derived(query.trim().toLowerCase());
  const visibleRows = $derived(
    model.rows.filter((row) => {
      if (selectedYear && model.type === "tracks") {
        if (yearByTrackId?.get(row.id) !== selectedYear) return false;
      }
      if (!normalizedQuery) return true;
      return (
        row.title.toLowerCase().includes(normalizedQuery) ||
        row.subtitle.toLowerCase().includes(normalizedQuery)
      );
    }),
  );

  const isFiltered = $derived(
    Boolean(normalizedQuery || (selectedYear && model.type === "tracks")),
  );
  const subtitle = $derived(
    `${rangeLabel(model.range)} · ${
      isFiltered
        ? `${visibleRows.length} of ${model.rows.length}`
        : `${CONTENT.ranking.showingPrefix} ${model.rows.length}`
    }${model.showTrend ? ` · ${CONTENT.ranking.movement}` : ""}`,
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
  {#if model.rows.length > 0 && (onquerychange || selectedYear)}
    <div class="mb-3 flex flex-wrap items-center gap-2">
      {#if onquerychange}
        <input
          type="search"
          value={query}
          aria-label={`Filter ${rankingTitle(model.type)}`}
          placeholder={`Filter ${rankingTitle(model.type).toLowerCase()}…`}
          class="min-h-9 min-w-[12rem] flex-1 rounded-control border border-line bg-main/40 px-3 text-xs text-foreground outline-none placeholder:text-muted/75 focus:border-highlight"
          oninput={(event) => onquerychange(event.currentTarget.value)}
        />
      {/if}
      {#if selectedYear && model.type === "tracks"}
        <button
          type="button"
          class="inline-flex min-h-9 items-center gap-1.5 rounded-pill border border-highlight/40 bg-highlight/15 px-3 text-xs font-semibold text-foreground transition-colors hover:bg-highlight/25 focus-visible:outline-2 focus-visible:outline-highlight"
          onclick={() => onclearyear?.()}
        >
          <span>Year: {selectedYear}</span>
          <span aria-hidden="true">×</span>
        </button>
      {/if}
    </div>
  {/if}
  <ol class="m-0 grid list-none p-0">
    {#if visibleRows.length === 0}
      <li role="status" class="px-2 py-6 text-center text-muted">
        {isFiltered ? "No items match this filter." : CONTENT.ranking.empty}
      </li>
    {:else}
      {#each visibleRows as row (`${row.rank}:${row.id}`)}
        <RankingRow {row} showTrend={model.showTrend} />
      {/each}
    {/if}
  </ol>
</Panel>
