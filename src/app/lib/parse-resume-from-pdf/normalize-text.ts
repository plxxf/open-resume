/**
 * Word and other editors draw bullets with symbol-font characters from the
 * Unicode private use area (e.g. U+F0B7 from the Symbol font) or with squares
 * and arrows. Map them all to "•" so the parser recognizes them as bullets.
 */
// prettier-ignore
const BULLET_LIKE = /[\uF0B7\uF0A7\uF06C\uF0D8\uF076\uF0FC\uF0A8\uF0E0\uF0D2\uF06E\u25AA\u25A0\u25AB\u25A1\u25E6\u2023\u2043\u27A2\u27A4\u25BA\u25B8\u25B6\u2794\u2192\u2219\u22C5\u25CF\u2981\u26AB\u2B24\u26AC\u25CB]/g;

/** Unifies bullet characters in a text item. */
export const normalizeText = (text: string) => text.replace(BULLET_LIKE, "•");

/**
 * Drops "|" separators at a text item's edges (e.g. "EHS Intern |"), which
 * would otherwise end up inside job titles, companies and dates. Run it after
 * nearby items are merged, so the separators still keep fields apart.
 */
export const stripEdgeSeparators = (text: string) =>
  text.replace(/^\s*\|\s*/, "").replace(/\s*\|\s*$/, "");
