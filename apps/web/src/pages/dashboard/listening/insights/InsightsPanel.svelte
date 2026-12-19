<script lang="ts">
  import type {
    DashboardSelection,
    InsightModel,
  } from "../../../../models/dashboard";
  import { CONTENT } from "../../../../services/content";
  import Panel from "../../../../ui/components/Panel.svelte";

  type Props = {
    insights: InsightModel;
    selection: DashboardSelection;
    selectedYear?: string | null;
    onyearselect?: (year: string) => void;
  };

  let {
    insights,
    selection,
    selectedYear = null,
    onyearselect,
  }: Props = $props();
</script>

<Panel
  title={CONTENT.insights.title}
  subtitle={CONTENT.insights.subtitle}
>
  <div>
    <div
      class="flex justify-between gap-4 border-b border-line py-2.5 text-sm"
    >
      <span class="text-muted">
        {CONTENT.insights.sharedInAllRanges[selection.type]}
      </span>
      <strong>{insights.sharedItemCount}</strong>
    </div>
    <div
      class="flex justify-between gap-4 border-b border-line py-2.5 text-sm"
    >
      <span class="text-muted">{CONTENT.insights.currentItems}</span>
      <strong>{insights.currentItemCount}</strong>
    </div>

    {#if selection.type === "tracks"}
      <div
        class="mt-4 flex justify-between gap-4 border-b border-line py-2.5 text-sm"
      >
        <span class="text-muted">
          {CONTENT.insights.releaseYearsPrefix}
          {insights.currentItemCount}
        </span>
      </div>
      {#if insights.releaseYears.length}
        {#each insights.releaseYears as item (item.year)}
          <button
            type="button"
            aria-pressed={selectedYear === item.year}
            class={`my-1 grid w-full grid-cols-[3rem_1fr_2rem] items-center gap-2 rounded-control px-1.5 py-1 text-left text-xs transition-colors focus-visible:outline-2 focus-visible:outline-highlight ${
              selectedYear === item.year
                ? "bg-highlight/15 text-foreground"
                : "text-muted hover:bg-foreground/5 hover:text-foreground"
            }`}
            onclick={() => onyearselect?.(item.year)}
          >
            <span>{item.year}</span>
            <progress
              class="h-1.5 w-full appearance-none overflow-hidden rounded-full bg-highlight/15 [&::-moz-progress-bar]:rounded-full [&::-moz-progress-bar]:bg-highlight [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-bar]:bg-highlight/15 [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-highlight"
              max="100"
              value={item.percentage}
              aria-label={`${item.year} share`}
            ></progress>
            <strong class="text-right">{item.count}</strong>
          </button>
        {/each}
      {:else}
        <p class="text-sm text-muted">
          {CONTENT.insights.noReleaseYears}
        </p>
      {/if}
    {/if}
  </div>
</Panel>
