<script lang="ts">
  import ConnectionCard from "./components/ConnectionCard.svelte";
  import type { SelectedSpotifyApp } from "../../models/auth";
  import PageLayout from "../../shell/PageLayout.svelte";
  import { CONTENT } from "../../services/content";
  import Button from "../../ui/components/Button.svelte";
  import { typography } from "../../ui/styles";

  type Props = {
    selectedApp: SelectedSpotifyApp | null;
    ownerAvailable: boolean;
    initialClientId?: string;
    remember: boolean;
    redirectUri: string;
    message: string;
    isError: boolean;
    busy: boolean;
    onrememberchange: (value: boolean) => void;
    onconnect: () => void;
    onclientidsubmit: (clientId: string) => void;
    onowneraccess: () => void;
    onchangeapp: () => void;
    ondemo?: () => void;
  };

  let {
    selectedApp,
    ownerAvailable,
    initialClientId,
    remember,
    redirectUri,
    message,
    isError,
    busy,
    onrememberchange,
    onconnect,
    onclientidsubmit,
    onowneraccess,
    onchangeapp,
    ondemo,
  }: Props = $props();
</script>

<PageLayout>
  <section
    class="grid min-h-[58vh] items-center gap-9 py-8 lg:grid-cols-[minmax(0,1.3fr)_minmax(280px,.7fr)]"
  >
    <div>
      <p class={`${typography.eyebrow} mb-3.5 mt-0`}>
        {CONTENT.connection.sectionLabel}
      </p>
      <h1
        tabindex="-1"
        class={`m-0 max-w-3xl ${typography.display} focus:outline-none`}
      >
        {CONTENT.connection.title}
      </h1>
      <p class="mb-6 mt-5 max-w-xl text-base leading-relaxed text-muted sm:text-lg">
        {CONTENT.connection.description}
      </p>
      <ul class="m-0 flex list-none flex-wrap gap-2 p-0">
        {#each ["Ad-free", "Tokens stay in browser", "1-click CSV/JSON & share links"] as perk (perk)}
          <li
            class="rounded-pill border border-line/80 bg-secondary/80 px-3 py-1.5 text-xs font-medium text-muted"
          >
            {perk}
          </li>
        {/each}
      </ul>
      {#if ondemo}
        <div class="mt-6 flex flex-wrap items-center gap-3">
          <Button
            variant="secondary"
            disabled={busy}
            onclick={ondemo}
          >
            {CONTENT.connection.tryDemo}
            <span aria-hidden="true">→</span>
          </Button>
          <span class="text-xs text-muted">
            {CONTENT.connection.tryDemoNote}
          </span>
        </div>
      {/if}
    </div>
    <ConnectionCard
      {selectedApp}
      {ownerAvailable}
      {initialClientId}
      {remember}
      {redirectUri}
      {message}
      {isError}
      {busy}
      {onrememberchange}
      {onconnect}
      {onclientidsubmit}
      {onowneraccess}
      {onchangeapp}
    />
  </section>
</PageLayout>
