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
  };

  let { model }: Props = $props();
  const subtitle = $derived(
    `${rangeLabel(model.range)} · ${CONTENT.ranking.showingPrefix} ${model.rows.length}${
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
  {#key `${model.type}:${model.range}`}
    <ol class="m-0 grid list-none p-0 motion-safe:animate-[panel-in_220ms_ease-out]">
      {#if model.rows.length === 0}
        <li role="status" class="px-2 py-6 text-center text-muted">
          {CONTENT.ranking.empty}
        </li>
      {:else}
        {#each model.rows as row (`${row.rank}:${row.id}`)}
          <RankingRow {row} showTrend={model.showTrend} />
        {/each}
      {/if}
    </ol>
  {/key}
</Panel>
