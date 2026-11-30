import type { TextItem, FeatureSet } from "lib/parse-resume-from-pdf/types";

const isTextItemBold = (fontName: string) =>
  fontName.toLowerCase().includes("bold");
export const isBold = (item: TextItem) => isTextItemBold(item.fontName);
export const hasLetter = (item: TextItem) => /[a-zA-Z]/.test(item.text);
export const hasNumber = (item: TextItem) => /[0-9]/.test(item.text);
export const hasComma = (item: TextItem) => item.text.includes(",");
export const getHasText = (text: string) => (item: TextItem) =>
  item.text.includes(text);
export const hasOnlyLettersSpacesAmpersands = (item: TextItem) =>
  /^[A-Za-z\s&]+$/.test(item.text);
export const hasLetterAndIsAllUpperCase = (item: TextItem) =>
  hasLetter(item) && item.text.toUpperCase() === item.text;

// Date Features
const hasYear = (item: TextItem) => /(?:19|20)\d{2}/.test(item.text);
// prettier-ignore
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const hasMonth = (item: TextItem) =>
  MONTHS.some(
    (month) =>
      item.text.includes(month) || item.text.includes(month.slice(0, 4))
  );
const SEASONS = ["Summer", "Fall", "Spring", "Winter"];
const hasSeason = (item: TextItem) =>
  SEASONS.some((season) => item.text.includes(season));
const hasPresent = (item: TextItem) => item.text.includes("Present");
export const DATE_FEATURE_SETS: FeatureSet[] = [
  [hasYear, 1],
  [hasMonth, 1],
  [hasSeason, 1],
  [hasPresent, 1],
  [hasComma, -1],
];

// prettier-ignore
const PLACES = ["singapore", "hong kong", "malaysia", "kuala lumpur", "china", "beijing", "shanghai", "shenzhen", "guangzhou", "wuhan", "taiwan", "taipei", "japan", "tokyo", "korea", "seoul", "india", "indonesia", "jakarta", "thailand", "bangkok", "vietnam", "philippines", "manila", "australia", "sydney", "melbourne", "new zealand", "usa", "us", "united states", "uk", "united kingdom", "london", "canada", "toronto", "vancouver", "germany", "france", "paris", "netherlands", "ireland", "dubai", "uae", "remote", "hybrid"];
const PLACE_RE = new RegExp(`^(${PLACES.join("|")})(,\\s*(${PLACES.join("|")}|[a-z]{2}))?$`, "i");
/** A place name on its own, e.g. "Singapore", "China", "Remote", "Wuhan, China". */
export const isPlace = (item: TextItem) => PLACE_RE.test(item.text.trim());

// prettier-ignore
const ORG_WORDS = /\b(co\.?|ltd\.?|limited|inc\.?|llc|llp|plc|pte\.?|corp\.?|corporation|company|group|gmbh|bhd|university|college|institute|school|academy|hospital|bank|agency|authority|ministry|department|council|foundation|association|society|lab|labs|laboratory|technologies|technology|solutions|consulting|partners|holdings|industries|international|services|systems)\b/i;
/** Looks like an organization name, e.g. "... Engineering Group Co., Ltd". */
export const hasOrgWord = (item: TextItem) => ORG_WORDS.test(item.text);
