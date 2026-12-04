// @ts-nocheck
/* eslint-disable */
// Splits a resume entry header into job title, company, location and date,
// e.g. "Operations Intern, Hill Country Grocers   Jun 2025 – Aug 2025".
// The same logic runs on airesume.blog (theme script.js) for the checker handoff.
/* Split a resume entry header into title, company, location and date.
   Works on one or more header lines, e.g.
   "Operations Intern, Hill Country Grocers   Jun 2025 – Aug 2025"
   "Hill Country Grocers — Austin, TX" + "Operations Intern | Jun 2025 - Present" */
var MON = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
var SEA = '(?:spring|summer|fall|autumn|winter)';
var PT = '(?:(?:' + MON + '|' + SEA + ')\\s*,?\\s*(?:19|20)\\d{2}|\\d{1,2}\\s*[/.]\\s*(?:19|20)\\d{2}|(?:19|20)\\d{2}\\s*[/.]\\s*\\d{1,2}|(?:19|20)\\d{2})';
var END = '(?:' + PT + '|present|current|now|today|ongoing)';
var DATE_RE = new RegExp('(?:expected\\s+|exp\\.\\s+)?' + PT + '(?:\\s*(?:–|—|-|−|~|to|until)\\s*' + END + ')?', 'i');
var DATE_SINCE = new RegExp('(?:since|from)\\s+' + PT, 'i');

var TITLE_WORDS = 'intern|internship|assistant|associate|analyst|engineer|manager|officer|coordinator|executive|specialist|consultant|developer|designer|director|lead|leader|head|researcher|scientist|technician|trainee|apprentice|teacher|tutor|instructor|lecturer|professor|fellow|volunteer|president|vice|chair|chairman|chairperson|secretary|treasurer|member|representative|ambassador|founder|co-founder|cofounder|ceo|cto|cfo|coo|vp|administrator|accountant|auditor|advisor|adviser|agent|architect|clerk|cashier|editor|writer|nurse|operator|supervisor|inspector|planner|programmer|surveyor|estimator|strategist|marketer|recruiter|buyer|merchandiser|controller|owner|organizer|organiser|coach|mentor|counselor|counsellor|therapist|pharmacist|physician|doctor|paralegal|lawyer|attorney|barista|server|bartender|crew|staff|worker|student|ta|ra|captain|partner|principal|programme|program officer|co-op|extern';
var TITLE_RE = new RegExp('\\b(?:' + TITLE_WORDS + ')s?\\b', 'i');
var ORG_RE = /\b(?:co\.?|ltd\.?|limited|inc\.?|llc|llp|plc|pte\.?|corp\.?|corporation|company|group|gmbh|bhd|s\.?a\.?|ag|university|college|institute|school|academy|hospital|clinic|bank|agency|authority|ministry|department|dept\.?|council|foundation|association|society|club|lab|labs|laboratory|centre|center|technologies|technology|tech|solutions|consulting|consultancy|partners|holdings|industries|international|services|systems|studio|studios|media|capital|ventures|enterprises|government|office|board|commission|committee|union|nus|ntu|smu|google|microsoft|amazon|meta|apple)\b/i;
var PLACES = 'singapore|hong kong|malaysia|kuala lumpur|china|beijing|shanghai|shenzhen|guangzhou|wuhan|hangzhou|chengdu|taiwan|taipei|japan|tokyo|korea|seoul|india|bangalore|mumbai|indonesia|jakarta|thailand|bangkok|vietnam|philippines|manila|australia|sydney|melbourne|new zealand|usa|u\\.s\\.a?\\.?|us|united states|uk|united kingdom|london|canada|toronto|vancouver|germany|berlin|france|paris|netherlands|amsterdam|ireland|dublin|dubai|uae|new york|ny|san francisco|seattle|boston|chicago|los angeles|austin|remote|hybrid|on-?site';
var PLACE_RE = new RegExp('^(?:(?:' + PLACES + ')|[A-Z][a-zA-Z .]+,\\s*(?:[A-Z]{2}|' + PLACES + '))(?:\\s*,\\s*(?:' + PLACES + '|[A-Z]{2}))?$', 'i');
var ORG_TAIL = /^(?:ltd|limited|inc|llc|llp|plc|co|corp|pte|gmbh|bhd|s\.?a)\b\.?/i;

function isPlace(s) { return PLACE_RE.test(s.trim()) && s.split(/\s+/).length <= 5; }
function findDate(s) { var m = s.match(DATE_RE) || s.match(DATE_SINCE); return m ? m : null; }

function pieces(line) {
  var date = '';
  var m = findDate(line);
  if (m) { date = m[0].trim(); line = line.slice(0, m.index) + ' | ' + line.slice(m.index + m[0].length); }
  var parts = line
    .split(/\s*(?:\||·|•|\t|\s{3,}|\s[–—]\s|\s-\s|\s@\s|\(|\))\s*/)
    .map(function (p) { return p.replace(/^[\s,;:–—-]+|[\s,;:–—-]+$/g, ''); })
    .filter(Boolean);
  /* Commas: split, then glue back legal suffixes ("Co., Ltd") and "City, ST" places. */
  var out = [];
  parts.forEach(function (p) {
    var bits = p.split(/\s*,\s*/).filter(Boolean);
    var acc = [];
    bits.forEach(function (b) {
      var prev = acc[acc.length - 1];
      if (prev && (ORG_TAIL.test(b) || (/^[A-Z]{2}$/.test(b) && isPlace(prev + ', ' + b)) || (isPlace(prev) && isPlace(prev + ', ' + b)))) acc[acc.length - 1] = prev + ', ' + b;
      else acc.push(b);
    });
    /* A comma list with no title or org word on either side was probably one name. */
    if (acc.length > 1 && !acc.some(function (b) { return TITLE_RE.test(b) || ORG_RE.test(b) || isPlace(b); })) acc = [acc.join(', ')];
    out = out.concat(acc);
  });
  /* "Analyst at Company" */
  var res = [];
  out.forEach(function (p) {
    var at = p.match(/^(.+?)\s+at\s+(.+)$/i);
    if (at && TITLE_RE.test(at[1]) && !TITLE_RE.test(at[2].replace(ORG_RE, ''))) { res.push(at[1], at[2]); }
    else res.push(p);
  });
  return { date: date, parts: res };
}

function kind(p) {
  if (isPlace(p)) return 'place';
  var t = TITLE_RE.test(p), o = ORG_RE.test(p);
  if (t && !o) return 'title';
  if (o && !t) return 'org';
  if (t && o) {
    /* The last word decides: titles end in the role ("Technology Lead"),
       organizations in their type ("Engineering Group Co., Ltd"). */
    var last = p.replace(/[.,\s]+$/, '').split(/\s+/).pop();
    if (new RegExp('^(?:' + TITLE_WORDS + ')s?$', 'i').test(last)) return 'title';
    if (ORG_RE.test(last)) return 'org';
    /* "Research Assistant, Department of X" was split already; here both: decide by where the title word sits. */
    var ti = p.search(TITLE_RE), oi = p.search(ORG_RE);
    return /\b(of|at|for)\b/i.test(p) && ti < oi ? 'title' : 'org';
  }
  return '';
}

/** lines: header lines of one entry (no bullets). */
function splitHeaderRaw(lines) {
  var date = '', all = [];
  lines.forEach(function (l) {
    var x = pieces(l);
    if (x.date && !date) date = x.date;
    x.parts.forEach(function (p) { all.push(p); });
  });
  var title = '', company = '', place = [], rest = [];
  all.forEach(function (p) {
    var k = kind(p);
    if (k === 'place') place.push(p);
    else if (k === 'title' && !title) title = p;
    else if (k === 'org' && !company) company = p;
    else rest.push(p);
  });
  /* Fill gaps from what is left, keeping the original order. */
  rest = rest.filter(function (p) {
    if (!title && TITLE_RE.test(p)) { title = p; return false; }
    return true;
  });
  if (!company && rest.length) company = rest.shift();
  if (!title && rest.length) title = rest.shift();
  if (!title && !company && place.length) company = place.shift();
  /* No separator at all: "Operations Intern Hill Country Grocers" -> split after the title word. */
  if (title && !company) {
    var re = new RegExp('^(.*\\b(?:' + TITLE_WORDS + ')s?)\\s+(\\S+(?:\\s+\\S+)+)$', 'i');
    var m = title.match(re);
    if (m && m[2].split(/\s+/).every(function (w) { return /^[A-Z&(]/.test(w) || /^(?:of|and|for|the|de)$/.test(w); }) && !TITLE_RE.test(m[2]) && !/^(?:To|For|Of|At|In|And)\b/.test(m[2])) { title = m[1]; company = m[2]; }
  }
  return { title: title, company: company, location: place.join(', '), date: date, extra: rest };
}


export type EntryHeader = { title: string; company: string; location: string; date: string; extra: string[] };
/** lines: the header lines of one entry (no bullets). */
export const splitEntryHeader = (lines: string[]): EntryHeader => splitHeaderRaw(lines);
export const findDateIn = (s: string): string => {
  const m = findDate(s);
  return m ? m[0].trim() : "";
};
