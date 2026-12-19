<script lang="ts">
  import type { DashboardMode } from "../../../models/dashboard";
  import { CONTENT } from "../../../services/content";
  import { typography } from "../../../ui/styles";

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

<div class="mb-6">
  <p class={`${typography.eyebrow} mb-3 mt-0`}>
    {shared
      ? CONTENT.dashboard.sharedSectionLabel
      : CONTENT.dashboard.ownerSectionLabel}
  </p>
  <h1
    bind:this={heading}
    tabindex="-1"
    class={`m-0 ${typography.pageTitle} focus:outline-none`}
  >
    {shared
      ? CONTENT.dashboard.sharedTitle
      : CONTENT.dashboard.ownerTitle}
  </h1>
  <p class={`mb-0 mt-2.5 ${typography.body}`}>
    {shared
      ? CONTENT.dashboard.sharedNote
      : CONTENT.dashboard.ownerNote}
  </p>
</div>
