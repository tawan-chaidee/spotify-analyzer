export interface GainCutoffs {
  lowMax: number;
  midMax: number;
}

export function computeGainCutoffs(gains: number[]): GainCutoffs | null {
  if (gains.length < 3) return null;
  const sorted = [...gains].sort((a, b) => a - b);
  const last = sorted.length - 1;
  return {
    lowMax: sorted[Math.floor(last / 3)],
    midMax: sorted[Math.floor((last * 2) / 3)],
  };
}

export function deriveIntensity(
  gain: number | null | undefined,
  cutoffs: GainCutoffs | null,
): "soft" | "mid" | "loud" | null {
  if (gain === null || gain === undefined) return null;
  if (!cutoffs) {
    if (gain <= -9.5) return "soft";
    if (gain <= -7.5) return "mid";
    return "loud";
  }
  if (gain <= cutoffs.lowMax) return "soft";
  if (gain <= cutoffs.midMax) return "mid";
  return "loud";
}
