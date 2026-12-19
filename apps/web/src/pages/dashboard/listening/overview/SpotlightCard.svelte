<script lang="ts">
  import type { SpotlightCard as SpotlightCardModel } from "../../../../models/dashboard";
  import type { TimeRange } from "../../../../models/listening";
  import {
    CONTENT,
    rangeLabel,
  } from "../../../../services/content";
  import Artwork from "../../../../ui/components/Artwork.svelte";
  import Card from "../../../../ui/components/Card.svelte";
  import { typography } from "../../../../ui/styles";
  import { safeArtworkUrl, safeSpotifyUrl } from "../../../../utils/url";

  type Props = {
    card: SpotlightCardModel;
    range: TimeRange;
  };

  let { card, range }: Props = $props();
  const href = $derived(safeSpotifyUrl(card.spotifyUrl));
  const glowSrc = $derived(safeArtworkUrl(card.imageUrl));
  const kicker = $derived(
    card.kind === "track"
      ? CONTENT.ranking.trackKicker
      : CONTENT.ranking.albumKicker,
  );
</script>

{#snippet content()}
  {#if glowSrc}
    <img
      src={glowSrc}
      alt=""
      aria-hidden="true"
      class="pointer-events-none absolute -left-8 top-1/2 size-44 -translate-y-1/2 scale-125 rounded-full object-cover opacity-25 blur-3xl"
    />
  {/if}
  <Artwork
    src={card.imageUrl}
    title={card.title}
    size={108}
    class="relative z-10 size-[68px] shadow-xl sm:size-[108px]"
  />
  <span class="relative z-10 min-w-0">
    <span class={`${typography.eyebrow} mb-1.5 tracking-[0.1em] sm:mb-2`}>
      {kicker} · {rangeLabel(range)}
    </span>
    <span
      class="line-clamp-2 text-lg font-bold leading-tight tracking-[-0.025em] sm:text-2xl"
    >
      {card.title}
    </span>
    <span class={`mt-1.5 line-clamp-2 ${typography.body} sm:mt-2`}>
      {card.subtitle}
    </span>
  </span>
{/snippet}

<Card tone="interactive" class="relative overflow-hidden">
  {#if href}
    <a
      {href}
      target="_blank"
      rel="noopener noreferrer"
      class="grid min-h-[7rem] grid-cols-[68px_minmax(0,1fr)] items-center gap-3 p-3.5 text-inherit no-underline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-highlight sm:min-h-35 sm:grid-cols-[108px_minmax(0,1fr)] sm:gap-5 sm:p-[18px]"
    >
      {@render content()}
      <span class="sr-only">Opens in a new tab.</span>
    </a>
  {:else}
    <div
      class="grid min-h-[7rem] grid-cols-[68px_minmax(0,1fr)] items-center gap-3 p-3.5 sm:min-h-35 sm:grid-cols-[108px_minmax(0,1fr)] sm:gap-5 sm:p-[18px]"
    >
      {@render content()}
    </div>
  {/if}
</Card>
