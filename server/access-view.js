// The part of an access decision the page may see.
export const publicAccess = (a) => ({
  kind: a.kind, // admin | plan | pass | free | none
  plan: a.plan || null, // sprint | lifetime
  until: a.until || null, // ms timestamp; null for lifetime
  canRun: a.canRun,
  canExport: a.canExport,
  watermark: Boolean(a.watermark), // free downloads carry an airesume mark
  runsLeft: a.runsLeft, // free and pass; null = no run limit
  fairUseLeft: a.fairUseLeft ?? null,
});
