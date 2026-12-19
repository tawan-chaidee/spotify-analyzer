<script lang="ts">
  import { CONTENT } from "../../../services/content";
  import {
    isValidSpotifyClientId,
    normalizeSpotifyClientId,
  } from "../../../services/spotify-app";
  import { copyText } from "../../../services/clipboard";
  import Button from "../../../ui/components/Button.svelte";
  import CheckboxField from "../../../ui/components/CheckboxField.svelte";
  import InlineFeedback from "../../../ui/components/InlineFeedback.svelte";
  import { smallLabelClass } from "../../../ui/styles";

  type Props = {
    redirectUri: string;
    remember: boolean;
    busy: boolean;
    ownerAvailable: boolean;
    initialClientId?: string;
    onrememberchange: (value: boolean) => void;
    onconnect: (clientId: string) => void;
    onowneraccess: () => void;
  };

  let {
    redirectUri,
    remember,
    busy,
    ownerAvailable,
    initialClientId = "",
    onrememberchange,
    onconnect,
    onowneraccess,
  }: Props = $props();

  let clientId = $state("");
  let inputError = $state("");
  let copyStatus = $state("");
  let copyTimer: number | undefined;

  $effect.pre(() => {
    clientId = initialClientId;
  });

  $effect(() => () => {
    if (copyTimer !== undefined) window.clearTimeout(copyTimer);
  });

  async function copyRedirectUri() {
    try {
      await copyText(redirectUri);
      copyStatus = CONTENT.connection.copied;
      if (copyTimer !== undefined) window.clearTimeout(copyTimer);
      copyTimer = window.setTimeout(() => {
        copyStatus = "";
        copyTimer = undefined;
      }, 2_000);
    } catch {
      copyStatus = CONTENT.connection.copyFailed;
    }
  }

  function handleSubmit(event: SubmitEvent) {
    event.preventDefault();
    const normalized = normalizeSpotifyClientId(clientId);
    if (!isValidSpotifyClientId(normalized)) {
      inputError = CONTENT.connection.invalidClientId;
      return;
    }
    inputError = "";
    onconnect(normalized);
  }
</script>

<p class={`${smallLabelClass} mb-2 mt-0`}>
  {CONTENT.connection.ownSectionLabel}
</p>
<h2 class="mb-2.5 mt-0 text-xl font-bold">
  {CONTENT.connection.ownTitle}
</h2>
<p class="mb-5 mt-0 leading-relaxed text-muted">
  {CONTENT.connection.ownDescription}
</p>

<form onsubmit={handleSubmit} novalidate>
  <label
    for="spotify-client-id"
    class="mb-1.5 block text-sm font-bold"
  >
    {CONTENT.connection.clientIdLabel}
  </label>
  <input
    id="spotify-client-id"
    bind:value={clientId}
    oninput={() => (inputError = "")}
    autocomplete="off"
    spellcheck="false"
    placeholder={CONTENT.connection.clientIdPlaceholder}
    aria-invalid={Boolean(inputError)}
    aria-describedby={inputError ? "spotify-client-id-error" : undefined}
    class="min-h-11 w-full rounded-control border border-line bg-main/40 px-3 font-mono text-sm text-foreground outline-none placeholder:text-muted/75 focus:border-highlight"
  />
  {#if inputError}
    <p
      id="spotify-client-id-error"
      role="alert"
      class="mb-0 mt-1.5 text-sm text-danger"
    >
      {inputError}
    </p>
  {/if}

  <CheckboxField
    checked={remember}
    onchange={onrememberchange}
    class="mt-3"
  >
    {CONTENT.connection.remember}
  </CheckboxField>

  <Button
    type="submit"
    variant="primary"
    block
    loading={busy}
    loadingLabel={CONTENT.connection.connecting}
    class="mt-4"
  >
    {busy ? CONTENT.connection.connecting : CONTENT.connection.connect}
  </Button>
</form>

<p class="mb-0 mt-3 text-xs leading-relaxed text-muted">
  {CONTENT.connection.clientIdPrivacy}
</p>

<details class="group mt-4 rounded-control border border-line bg-white/[.02]">
  <summary
    class="flex cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-white/[.04] [&::-webkit-details-marker]:hidden"
  >
    <span>How to get a Client ID (3 steps)</span>
    <span
      aria-hidden="true"
      class="text-xs text-muted transition-transform duration-150 group-open:rotate-180"
    >
      ▾
    </span>
  </summary>

  <ol class="m-0 grid list-none gap-4 border-t border-line p-3.5">
    <li class="grid grid-cols-[24px_minmax(0,1fr)] gap-2.5">
      <span
        class="grid size-6 place-items-center rounded-full bg-highlight/15 text-xs font-black text-highlight"
      >
        1
      </span>
      <div class="min-w-0">
        <strong class="block text-sm">
          {CONTENT.connection.createTitle}
        </strong>
        <p class="mb-2.5 mt-1 text-xs leading-relaxed text-muted">
          {CONTENT.connection.createDescription}
        </p>
        <div class="grid grid-cols-2 gap-2">
          <Button
            href={CONTENT.connection.createAppUrl}
            external
            size="compact"
            class="whitespace-nowrap px-2.5 text-xs"
          >
            {CONTENT.connection.createApp}
          </Button>
          <Button
            href={CONTENT.connection.openDashboardUrl}
            external
            variant="ghost"
            size="compact"
            class="whitespace-nowrap px-2.5 text-xs"
          >
            {CONTENT.connection.openDashboard}
          </Button>
        </div>
      </div>
    </li>

    <li class="grid grid-cols-[24px_minmax(0,1fr)] gap-2.5">
      <span
        class="grid size-6 place-items-center rounded-full bg-highlight/15 text-xs font-black text-highlight"
      >
        2
      </span>
      <div class="min-w-0">
        <strong class="block text-sm">
          {CONTENT.connection.redirectTitle}
        </strong>
        <p class="mb-2.5 mt-1 text-xs leading-relaxed text-muted">
          {CONTENT.connection.redirectDescription}
        </p>
        <div class="flex flex-col gap-2 sm:flex-row sm:items-stretch">
          <code
            class="min-w-0 flex-1 break-all rounded-control border border-line bg-main/40 px-3 py-2 font-mono text-xs leading-relaxed text-foreground sm:break-normal"
          >
            {redirectUri || CONTENT.connection.redirectUnavailable}
          </code>
          <Button
            variant="secondary"
            size="compact"
            disabled={!redirectUri}
            onclick={copyRedirectUri}
            class="shrink-0 sm:self-stretch"
          >
            {CONTENT.connection.copy}
          </Button>
        </div>
        <InlineFeedback
          kind={copyStatus === CONTENT.connection.copyFailed
            ? "error"
            : "success"}
          message={copyStatus}
          class="mt-1 min-h-4 text-xs"
        />
      </div>
    </li>

    <li class="grid grid-cols-[24px_minmax(0,1fr)] gap-2.5">
      <span
        class="grid size-6 place-items-center rounded-full bg-highlight/15 text-xs font-black text-highlight"
      >
        3
      </span>
      <div class="min-w-0">
        <strong class="block text-sm">
          {CONTENT.connection.clientIdTitle}
        </strong>
        <p class="mb-0 mt-1 text-xs leading-relaxed text-muted">
          {CONTENT.connection.clientIdDescription}
        </p>
      </div>
    </li>
  </ol>
</details>

{#if ownerAvailable}
  <div class="mt-4 border-t border-line pt-4">
    <Button
      variant="secondary"
      block
      disabled={busy}
      onclick={onowneraccess}
    >
      {CONTENT.connection.ownerAccess}
    </Button>
    <p class="mb-0 mt-2 text-center text-xs text-muted">
      {CONTENT.connection.ownerDescription}
    </p>
  </div>
{/if}
