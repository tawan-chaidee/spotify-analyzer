<script lang="ts">
  import { cn } from "../../utils/cn";

  type Props = {
    value: string;
    label: string;
    placeholder: string;
    shortcut?: boolean;
    class?: string;
    onchange: (value: string) => void;
  };

  let {
    value,
    label,
    placeholder,
    shortcut = false,
    class: className = "",
    onchange,
  }: Props = $props();

  let inputEl = $state<HTMLInputElement | null>(null);

  function handleWindowKeydown(event: KeyboardEvent) {
    if (!shortcut || event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    const target = event.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" ||
        target.isContentEditable)
    ) {
      return;
    }
    event.preventDefault();
    inputEl?.focus();
  }

  function handleKeydown(event: KeyboardEvent) {
    if (event.key === "Escape" && value) {
      event.preventDefault();
      onchange("");
    }
  }
</script>

<svelte:window onkeydown={handleWindowKeydown} />

<div class={cn("relative", className)}>
  <label class="block">
    <span class="sr-only">{label}</span>
    <input
      bind:this={inputEl}
      type="search"
      {value}
      {placeholder}
      oninput={(event) => onchange(event.currentTarget.value)}
      onkeydown={handleKeydown}
      class="min-h-10 w-full rounded-pill border border-line bg-main/60 py-2 pl-3.5 pr-16 text-sm text-foreground outline-none transition-colors placeholder:text-muted/80 focus:border-highlight [&::-webkit-search-cancel-button]:hidden"
    />
  </label>

  {#if value}
    <button
      type="button"
      aria-label="Clear search"
      onclick={() => {
        onchange("");
        inputEl?.focus();
      }}
      class="absolute right-2 top-1/2 -translate-y-1/2 rounded-pill px-2 py-1 text-xs font-semibold text-muted transition-colors hover:bg-foreground/10 hover:text-foreground focus-visible:outline-2 focus-visible:outline-highlight"
    >
      Clear
    </button>
  {:else if shortcut}
    <kbd
      aria-hidden="true"
      class="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded border border-line bg-secondary px-1.5 py-0.5 font-mono text-[10px] font-semibold text-muted sm:inline-block"
    >
      /
    </kbd>
  {/if}
</div>
