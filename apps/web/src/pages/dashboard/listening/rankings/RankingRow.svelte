<script lang="ts">
  import type { RankingRow as RankingRowModel } from "../../../../models/listening";
  import { CONTENT } from "../../../../services/content";
  import Artwork from "../../../../ui/components/Artwork.svelte";
  import { cn } from "../../../../utils/cn";
  import { safeSpotifyUrl } from "../../../../utils/url";
  import TrendStatus from "./TrendStatus.svelte";

  type Props = {
    row: RankingRowModel;
    showTrend: boolean;
  };

  let { row, showTrend }: Props = $props();
  const spotifyUrl = $derived(safeSpotifyUrl(row.spotifyUrl));
  const isTopThree = $derived(row.rank <= 3);
  const rankBadgeClass = $derived(
    cn(
      "grid size-7 place-items-center justify-self-center rounded-full text-xs font-bold tabular-nums",
      row.rank === 1
        ? "bg-highlight/15 text-highlight ring-1 ring-highlight/35"
        : isTopThree
          ? "bg-foreground/[0.08] text-foreground ring-1 ring-line"
          : "text-muted",
    ),
  );
  const rowClass = $derived(
    cn(
      "group grid min-h-[4.75rem] items-center gap-3 rounded-r-control border-b border-l-2 border-b-line/70 border-l-transparent p-3 text-inherit no-underline last:border-b-0",
      "motion-safe:transition-colors hover:border-l-highlight/70 hover:bg-foreground/[0.045] active:bg-foreground/10",
      "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-highlight",
      showTrend
        ? "grid-cols-[2rem_2.75rem_minmax(0,1fr)_3.5rem] sm:grid-cols-[2rem_3rem_minmax(0,1fr)_4rem]"
        : "grid-cols-[2rem_2.75rem_minmax(0,1fr)] sm:grid-cols-[2rem_3rem_minmax(0,1fr)]",
    ),
  );
</script>

{#snippet trendContent()}
  {#if showTrend && row.trend}
    <TrendStatus trend={row.trend} />
  {:else if showTrend}
    <span aria-hidden="true" class="text-muted">↗</span>
  {/if}
{/snippet}

{#snippet content()}
  <span class={rankBadgeClass}>
    <span class="sr-only">{CONTENT.ranking.rank} </span>
    {row.rank}
  </span>
  <Artwork
    src={row.imageUrl}
    title={row.title}
    class="size-11 self-center shadow-md motion-safe:transition-transform motion-safe:duration-200 group-hover:scale-105 sm:size-12"
  />
  <span class="min-w-0">
    <span class="line-clamp-2 text-[15px] font-semibold leading-snug">
      {row.title}
    </span>
    <span class="mt-1 line-clamp-2 text-xs leading-relaxed text-muted sm:text-[13px]">
      {row.subtitle}
    </span>
  </span>
    {#if showTrend}
      <span class="justify-self-end">
      {@render trendContent()}
    </span>
  {/if}
{/snippet}

<li>
  {#if spotifyUrl}
    <a
      href={spotifyUrl}
      target="_blank"
      rel="noopener noreferrer"
      class={rowClass}
    >
      {@render content()}
      <span class="sr-only">{CONTENT.ranking.spotifyLink}</span>
    </a>
  {:else}
    <div class={rowClass}>
      {@render content()}
    </div>
  {/if}
</li>
