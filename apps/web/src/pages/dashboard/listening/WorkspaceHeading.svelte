<script lang="ts">
  import type { DashboardMode } from "../../../models/dashboard";
  import { CONTENT } from "../../../services/content";
  import { smallLabelClass } from "../../../ui/styles";

  type Props = {
    mode: DashboardMode;
    heading?: HTMLHeadingElement | null;
  };

  let {
    mode,
    heading = $bindable(null),
  }: Props = $props();

  const shared = $derived(mode === "shared");
</script>

<div class="mb-4">
  <p class={`${smallLabelClass} mb-2 mt-0`}>
    {shared
      ? CONTENT.dashboard.sharedSectionLabel
      : CONTENT.dashboard.ownerSectionLabel}
  </p>
  <h1
    bind:this={heading}
    tabindex="-1"
    class="m-0 text-[clamp(1.75rem,3.6vw,2.75rem)] leading-[1.05] tracking-[-0.04em] focus:outline-none"
  >
    {shared
      ? CONTENT.dashboard.sharedTitle
      : CONTENT.dashboard.ownerTitle}
  </h1>
  <p class="mb-0 mt-1.5 text-sm text-muted">
    {shared
      ? CONTENT.dashboard.sharedNote
      : CONTENT.dashboard.ownerNote}
  </p>
</div>
