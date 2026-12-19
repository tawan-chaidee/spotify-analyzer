import { cn } from "../utils/cn";

export const typography = {
  display:
    "text-[clamp(2.5rem,5.5vw,4.25rem)] font-bold leading-[1.06] tracking-[-0.035em]",
  pageTitle:
    "text-[clamp(1.75rem,3.4vw,2.75rem)] font-bold leading-[1.1] tracking-[-0.03em]",
  section: "text-lg font-semibold leading-snug tracking-[-0.015em] sm:text-xl",
  body: "text-sm font-normal leading-relaxed text-muted",
  itemTitle: "text-sm font-semibold leading-snug text-foreground",
  meta: "text-xs font-normal leading-relaxed text-muted",
  eyebrow: "block text-xs font-semibold uppercase tracking-[0.14em] text-highlight",
  metric: "font-bold tabular-nums tracking-[-0.02em] text-foreground",
} as const;

export const surfaces = {
  panel:
    "rounded-card border border-line/80 bg-secondary shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]",
  raised: "rounded-control border border-line bg-surface-raised",
  inset: "rounded-control bg-main/40",
} as const;

export type ButtonVariant = "primary" | "secondary" | "ghost";
export type ButtonSize = "default" | "compact";

export function buttonClass(options: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  block?: boolean;
  className?: string;
}): string {
  const {
    variant = "secondary",
    size = "default",
    block = false,
    className,
  } = options;
  const variantClass =
    variant === "primary"
      ? "bg-foreground text-main hover:scale-[1.01] hover:bg-white"
      : variant === "ghost"
        ? "bg-transparent text-muted hover:bg-foreground/[0.06] hover:text-foreground"
        : "border border-line bg-surface-raised text-foreground hover:border-foreground/25 hover:bg-surface-hover";

  return cn(
    "inline-flex min-h-11 items-center justify-center rounded-pill",
    "text-sm font-semibold transition duration-150",
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-highlight",
    "disabled:cursor-not-allowed disabled:opacity-50",
    block && "w-full",
    size === "compact" ? "min-w-12 px-3" : "px-4",
    variantClass,
    className,
  );
}

export type CardTone = "default" | "highlight" | "interactive";
export type CardPadding = "none" | "sm" | "md" | "lg";

const cardToneClasses: Record<CardTone, string> = {
  default:
    "bg-secondary shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]",
  highlight:
    "bg-linear-to-br from-highlight/14 to-secondary shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]",
  interactive:
    "bg-linear-to-br from-highlight/10 to-secondary shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] transition duration-150 hover:-translate-y-0.5 hover:border-foreground/15 hover:bg-surface-raised",
};

const cardPaddingClasses: Record<CardPadding, string> = {
  none: "",
  sm: "p-3.5",
  md: "p-4 sm:p-5",
  lg: "p-6",
};

export function cardClass(options: {
  tone?: CardTone;
  padding?: CardPadding;
  className?: string;
}): string {
  return cn(
    "rounded-card border border-line/80",
    cardToneClasses[options.tone ?? "default"],
    cardPaddingClasses[options.padding ?? "none"],
    options.className,
  );
}

export type FeedbackKind = "info" | "success" | "warning" | "error";

const feedbackToneClasses: Record<FeedbackKind, string> = {
  info: "border-line bg-foreground/[0.03] text-muted",
  success: "border-highlight/25 bg-highlight/[0.07] text-highlight",
  warning: "border-info/25 bg-info/[0.07] text-info",
  error: "border-danger/25 bg-danger/[0.07] text-danger",
};

export function feedbackClass(
  kind: FeedbackKind,
  className?: string,
): string {
  return cn(
    "rounded-control border px-3 py-2 text-sm leading-relaxed",
    feedbackToneClasses[kind],
    className,
  );
}

export type StatusTone = "neutral" | "success" | "danger" | "info";

const statusToneClasses: Record<StatusTone, string> = {
  neutral: "text-muted",
  success: "text-highlight",
  danger: "text-danger",
  info: "text-info",
};

const statusSoftToneClasses: Record<StatusTone, string> = {
  neutral: "border-line bg-foreground/5",
  success: "border-highlight/25 bg-highlight/10",
  danger: "border-danger/25 bg-danger/10",
  info: "border-info/25 bg-info/10",
};

export function statusBadgeClass(options: {
  tone?: StatusTone;
  soft?: boolean;
  className?: string;
}): string {
  const tone = options.tone ?? "neutral";
  return cn(
    "inline-flex items-center whitespace-nowrap font-semibold",
    statusToneClasses[tone],
    options.soft &&
      cn(
        "rounded-pill border px-2.5 py-1 text-xs uppercase tracking-wider",
        statusSoftToneClasses[tone],
      ),
    options.className,
  );
}

export const smallLabelClass = typography.eyebrow;
