/* Reading your past runs for the calendar: what kind of run each was, and a year in totals.
   Pure functions, so they can be tested without a browser. */

const KM_PER_MI = 1.609344;

/* A run's kind as a short label. Strava's own tag (race, long run, workout) wins when you set
   one; otherwise the type worked out from the name and distance when the run was imported. */
export function runLabel(s) {
  const t = String(s?.type || "").toLowerCase();
  return { race: "Race", long: "Long", intervals: "Intervals", tempo: "Tempo", workout: "Workout", trail: "Trail", hike: "Hike", easy: "Easy" }[t] || "Run";
}

/* The runs on one day, longest first. Hikes are kept: they are real time on feet. */
export function dayRuns(x) {
  return (x?.sessions || []).filter((s) => s.kind === "run").slice().sort((a, b) => (b.distanceKm || 0) - (a.distanceKm || 0));
}

/* Pace for display: seconds per mile or per km, from a run's seconds per km. Hikes carry none. */
export const paceIn = (s, unit) => (s?.paceSecPerKm && s.type !== "hike" ? (unit === "mi" ? s.paceSecPerKm * KM_PER_MI : s.paceSecPerKm) : null);
export const distIn = (s, unit) => (s?.distanceKm ? (unit === "mi" ? s.distanceKm / KM_PER_MI : s.distanceKm) : 0);

/* A year at a glance: distance, number of runs, the longest, and how many were races. */
export function yearSummary(daily, year, unit = "mi") {
  let dist = 0, runs = 0, longest = 0, races = 0, days = 0;
  for (const [date, x] of daily.byDay) {
    if (!date.startsWith(String(year))) continue;
    const rs = dayRuns(x);
    if (rs.length) days++;
    for (const s of rs) {
      const d = distIn(s, unit);
      dist += d; runs++; longest = Math.max(longest, d);
      if (String(s.type).toLowerCase() === "race") races++;
    }
  }
  return { year, dist: Math.round(dist), runs, longest: Math.round(longest * 10) / 10, races, days };
}

/* The years worth offering in the filter: every year with a run or a planned day, plus next year. */
export function yearsAvailable(daily, planned, todayKey) {
  const ys = new Set();
  for (const date of daily.byDay.keys()) if (dayRuns(daily.get(date)).length) ys.add(Number(date.slice(0, 4)));
  for (const d of planned || []) ys.add(Number(d.date.slice(0, 4)));
  const now = Number(todayKey.slice(0, 4));
  ys.add(now); ys.add(now + 1);
  return [...ys].filter(Number.isFinite).sort((a, b) => a - b);
}

/* The phase a week is in, short enough for the narrow column. */
export function phaseShort(p) {
  if (!p) return "";
  let m;
  if ((m = p.match(/^Marathon (\d+\/\d+)/))) return `Mar ${m[1]}`;
  if ((m = p.match(/^Half (\d+\/\d+)/))) return `Half ${m[1]}`;
  if ((m = p.match(/^Recovery (\d+\/\d+)/))) return `Rec ${m[1]}`;
  if (/^Recovery week/.test(p)) return "Rec";
  if (/time trial/.test(p)) return "TT";
  if (/lighter/.test(p)) return "Light";
  if (/^Speed/.test(p)) return "Speed";
  return p.slice(0, 8);
}

/* The planned days the chat should see: the next ten weeks, plus any date your message names
   (so "move the 14 November long run" works however far out it is). */
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
export function chatRows(planned, todayKey, message) {
  const ahead = (k, n) => { const d = new Date(`${k}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const until = ahead(todayKey, 70);
  const named = new Set();
  const year = Number(todayKey.slice(0, 4));
  const pick = (mo, day, y) => {
    if (!(mo >= 1 && mo <= 12 && day >= 1 && day <= 31)) return;
    const yy = y ? (y < 100 ? 2000 + y : y) : year;
    for (const cand of y ? [yy] : [yy, yy + 1]) {
      const k = `${cand}-${String(mo).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      if (k >= todayKey) { named.add(k); if (!y) break; }
    }
  };
  const msg = String(message || "").toLowerCase();
  for (const m of msg.matchAll(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/g)) pick(Number(m[1]), Number(m[2]), m[3] ? Number(m[3]) : null);
  for (const m of msg.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) pick(Number(m[2]), Number(m[3]), Number(m[1]));
  for (const m of msg.matchAll(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b/g)) pick(MONTHS.indexOf(m[1]) + 1, Number(m[2]), null);
  for (const m of msg.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/g)) pick(MONTHS.indexOf(m[2]) + 1, Number(m[1]), null);
  return (planned || []).filter((d) => d.date >= todayKey && (d.date <= until || named.has(d.date)))
    .sort((a, b) => (a.date < b.date ? -1 : 1))
    .map(({ date, kind, title, miles, note, lift, liftNote, phase }) => ({ date, kind, title, miles, note, lift, liftNote, phase }));
}

/* A session's title, short enough for a calendar cell. The full title is in the day panel. */
export function shortTitle(title = "") {
  const t = String(title);
  let m;
  if ((m = t.match(/(\d+)\s*×\s*(\d+)\s*m\b/))) return `${m[1]}×${m[2]}`;          // metres, not "1 mile" or "2 mi"
  if ((m = t.match(/^Threshold — (\d+)\s*×\s*1 mile/))) return `T ${m[1]}×1mi`;
  if ((m = t.match(/^(\d+)\s*×\s*1 mile at (5K|10K|marathon) pace/))) return `${m[1]}×1mi ${m[2] === "marathon" ? "MP" : m[2]}`;
  if ((m = t.match(/^Tempo — (\d+) min/))) return `Tempo ${m[1]}`;
  if ((m = t.match(/^Half pace — (.+)$/))) return `HMP ${m[1].replace(/\s*×\s*/, "×").replace(/ mi$/, "mi")}`;
  if ((m = t.match(/^Marathon-pace run — (\d+)/))) return `MP ${m[1]}`;
  if ((m = t.match(/^Hill repeats × (\d+)/))) return `Hills ×${m[1]}`;
  if (/time trial/i.test(t)) return t.replace(/ m time trial/i, " TT").replace(/ time trial/i, " TT");
  if (/^Tune-up half/.test(t)) return "Tune-up ½";
  if (/^Cross-train/.test(t)) return "Cross";
  if (/^Optional race/.test(t)) return "Optional";
  if (/^Long run/.test(t)) return t.replace(/^Long run( — )?/, "Long ").trim();
  if (/^Easy \+ strides/.test(t)) return "Easy+str";
  if ((m = t.match(/^Easy — ([\d–-]+) min/))) return `Easy ${m[1]}′`;
  return t.length > 14 ? `${t.slice(0, 13)}…` : t;
}
