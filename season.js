/* The season: every day from today to the end of next year, written as plan rows.

   It is assembled from blocks, chosen by the races you plan around:
   - after a marathon: Hal Higdon's Advanced post-marathon recovery, five weeks
   - before a marathon: Hal's Advanced 18-week programme (the table you follow), mapped onto
     your week: his Monday run moves to Friday, because Monday is your lift day
   - before a half: ten weeks of the speed week with threshold and goal-pace work building
   - after a half: one easy week
   - everything else: the speed week we agreed, with a lighter week every fourth and a 1600 m
     time trial early in each stretch, so your paces are set from a real result

   Lifts follow the phase. In the speed and half phases the lower-body lift is Sunday, two days
   clear of Tuesday's intervals. In the marathon block it moves to Monday, the pattern you used
   for CIM 2026, because Sunday is Hal's long run.

   Nothing here touches a day you have edited: the calendar keeps those when it writes these. */

const ONE_DAY = 864e5;
const key = (d) => d.toISOString().slice(0, 10);
const parse = (k) => new Date(`${k}T12:00:00Z`);
export const addDays = (k, n) => key(new Date(parse(k).getTime() + n * ONE_DAY));
export const dow = (k) => parse(k).getUTCDay();                       // 0 Sunday
export const mondayOf = (k) => addDays(k, -((dow(k) + 6) % 7));
const MILE_M = 1609.344;

/* ---- Hal's tables, as published (Advanced marathon, and Advanced post-marathon recovery) ---- */
export const HAL_ADV_MARATHON = [   // weeks 1-18, Mon..Sun
  ["3 mi run", "3 x hill", "3 mi run", "30 tempo", "Rest", "5 mi pace", "10"],
  ["3 mi run", "30 tempo", "3 mi run", "3 mi pace", "Rest", "5 mi run", "11"],
  ["3 mi run", "4 x 800", "3 mi run", "30 tempo", "Rest", "6 mi pace", "8"],
  ["3 mi run", "4 x hill", "3 mi run", "35 tempo", "Rest", "6 mi pace", "13"],
  ["3 mi run", "35 tempo", "3 mi run", "3 mi pace", "Rest", "7 mi run", "14"],
  ["3 mi run", "5 x 800", "3 mi run", "35 tempo", "Rest", "7 mi pace", "10"],
  ["3 mi run", "5 x hill", "4 mi run", "40 tempo", "Rest", "8 mi pace", "16"],
  ["3 mi run", "40 tempo", "4 mi run", "3 mi pace", "Rest", "8 mi run", "17"],
  ["4 mi run", "6 x 800", "4 mi run", "40 tempo", "Rest", "Rest", "Half Marathon"],
  ["3 mi run", "6 x hill", "4 mi run", "45 tempo", "Rest", "9 mi pace", "19"],
  ["4 mi run", "45 tempo", "5 mi run", "4 mi pace", "Rest", "10 mi run", "20"],
  ["4 mi run", "7 x 800", "5 mi run", "45 tempo", "Rest", "6 mi pace", "12"],
  ["4 mi run", "7 x hill", "5 mi run", "50 tempo", "Rest", "10 mi pace", "20"],
  ["5 mi run", "45 tempo", "5 mi run", "5 mi pace", "Rest", "6 mi run", "12"],
  ["5 mi run", "8 x 800", "5 mi run", "40 tempo", "Rest", "10 mi pace", "20"],
  ["5 mi run", "6 x hill", "5 mi run", "30 tempo", "Rest", "4 mi pace", "12"],
  ["4 mi run", "30 tempo", "4 mi run", "4 mi pace", "Rest", "4 mi run", "8"],
  ["3 mi run", "4 x 400", "3 mi run", "Rest", "Rest", "2 mi run", "Marathon"],
];
export const HAL_ADV_RECOVERY = [   // weeks 1-5, Mon..Sun
  ["Rest", "Rest", "Rest", "2 mi jog", "Cross", "3 mi run", "60 min run"],
  ["3 mi run", "4 x 400 (5-K pace)", "3 mi run", "3 x mile (mar pace)", "Rest", "30 min tempo", "60-75 min run"],
  ["4 mi run", "6 x 400 (5-K pace)", "4 mi run", "3 x mile (10-K pace)", "Rest", "35 min tempo", "75-90 min run"],
  ["5 mi run", "8 x 400 (5-K pace)", "5 mi run", "3 x mile (5-K pace)", "Rest", "40 min tempo", "90 min run"],
  ["5 mi run", "3 x 800 (5-K pace)", "5 mi run", "30 min tempo", "Rest", "Rest", "Race"],
];

/* One of Hal's table cells as a plan row. Timed sessions get an approximate mileage, including
   a warm-up and cool-down, so weekly totals mean something. */
export function halCell(cell, { isSunday = false } = {}) {
  const s = String(cell).trim();
  const low = s.toLowerCase();
  const PACE = { "5-k": "5K", "10-k": "10K", mar: "M" };
  let m;
  if (low === "rest") return { kind: "rest", title: "Rest", miles: null, zone: null };
  if (low === "cross") return { kind: "run", title: "Cross-train, easy (bike or swim)", miles: null, zone: null };
  if (low === "race") return { kind: "run", title: "Optional race, or an easy hour (Hal's week 5)", miles: null, zone: null };
  if (low === "half marathon") return { kind: "run", title: "Tune-up half marathon (Hal's week 9; find a race)", miles: 13.1, zone: "HM" };
  if ((m = low.match(/^(\d+(?:\.\d+)?) mi jog$/))) return { kind: "run", title: "Easy jog", miles: Number(m[1]), zone: "E" };
  if ((m = low.match(/^(\d+(?:\.\d+)?) mi run$/))) return { kind: "run", title: "Easy", miles: Number(m[1]), zone: "E" };
  // Hal's "10 mi pace" is ten miles at marathon pace: the distance is the run
  if ((m = low.match(/^(\d+) mi pace$/))) return { kind: "run", title: `Marathon-pace run — ${m[1]} mi`, miles: Number(m[1]), zone: "M", note: `${m[1]} miles at marathon pace.` };
  if ((m = low.match(/^(\d+) x hill$/))) return { kind: "run", title: `Hill repeats × ${m[1]}`, miles: 5, zone: "hill", note: "Hard up a 400 m hill, jog down. Warm up and cool down 1-2 miles." };
  // Hal's tempo minutes are the whole run: easy start, build to about 10K pace in the middle, ease off at the end
  if ((m = low.match(/^(\d+)(?: min)? tempo$/))) return { kind: "run", title: `Tempo — ${m[1]} min (Hal)`, miles: Math.round((Number(m[1]) / 7.5) * 2) / 2, zone: "10K",
    note: "Hal's tempo: start easy, build to about 10K pace in the middle, then ease off. The minutes are the whole run." };
  if ((m = low.match(/^(\d+) x (\d+)(?: \((5-k|10-k|mar) pace\))?$/))) {
    const reps = Number(m[1]), rep = Number(m[2]);
    const zone = m[3] ? PACE[m[3]] : rep >= 800 ? "I" : "R";
    return { kind: "run", title: `${zone === "I" ? "Intervals" : "Reps"} — ${reps} × ${rep} m`, miles: Math.round((2 + (reps * rep * 2) / MILE_M) * 2) / 2, zone, rep };
  }
  if ((m = low.match(/^(\d+) x mile \((5-k|10-k|mar) pace\)$/))) {
    const reps = Number(m[1]);
    return { kind: "run", title: `${reps} × 1 mile at ${{ "5-k": "5K", "10-k": "10K", mar: "marathon" }[m[2]]} pace`, miles: 2 + reps * 1.5, zone: PACE[m[2]], rep: 1609 };
  }
  if ((m = low.match(/^(\d+)(?:-(\d+))? min run$/))) {
    const a = Number(m[1]), b = Number(m[2] || m[1]), mid = (a + b) / 2;
    return { kind: "run", title: `${mid >= 75 ? "Long run" : "Easy"} — ${a}${m[2] ? `–${b}` : ""} min`, miles: Math.round(mid / 8), zone: mid >= 75 ? "long" : "E" };
  }
  if ((m = low.match(/^(\d+)$/)) && isSunday) return { kind: "run", title: "Long run", miles: Number(m[1]), zone: "long" };
  return { kind: "run", title: s, miles: null, zone: undefined };   // unknown: shown as written, pace read from the title
}

/* ---- lifts ---- */
export const LIFT = {
  upperFull:  { lift: "Upper — full",  liftNote: "T1 bench 5×3 · T1 OHP 5×3 · single-arm DB row 3×8–10 · curls" },
  upperShort: { lift: "Upper — short", liftNote: "T2 bench 3×8–10 · pull-ups or rows · core (about 35 min)" },
  upperLight: { lift: "Upper — light", liftNote: "Bench and rows at an easy weight, 2–3 sets. Nothing heavy." },
  lower:      { lift: "Lower",         liftNote: "T1 squat 5×3 · T1 deadlift 3×3 · BSS 2×8–10 per leg. If you swap and run long today, skip the deadlift and do it Friday." },
  lowerNoDead: { lift: "Lower",        liftNote: "T1 squat 5×3 · BSS 2×8–10 per leg (deadlift is on Friday this week, because today is the long run)" },
  upperShortDead: { lift: "Upper — short + deadlift", liftNote: "T2 bench 3×8–10 · T1 deadlift 3×3 · pull-ups or rows" },
  lowerLight: { lift: "Lower — light", liftNote: "Squat 3×3 at about 70% · BSS 2×8 per leg · no deadlift" },
  mondayFullSquat: { lift: "Full",     liftNote: "T1 squat 3×3 · T2 bench 3×8–10 · BSS 2×8 per leg · single-arm DB row" },
  mondayFullDead:  { lift: "Full",     liftNote: "T1 deadlift 3×3 · T2 bench 3×8–10 · BSS 2×8 per leg · single-arm DB row" },
  fridayMarathon:  { lift: "Upper — short", liftNote: "T1 bench 5×3 · T1 OHP 3×3 · pull-ups" },
};
const liftDay = (date, l, title) => ({ date, kind: "lift", title: title || l.lift, miles: null, zone: null, ...l });
const withLift = (row, l) => (l ? { ...row, ...l } : row);
const run = (date, title, miles, zone, extra = {}) => ({ date, kind: "run", title, miles, zone, ...extra });

/* ---- the speed week we agreed ---- */
function speedWeek(monday, i, { cutback, tt, longOnSunday }) {
  const d = (n) => addDays(monday, n);
  const rot = i % 3;
  const tue = tt ? run(d(1), "1600 m time trial", 4, "TT", { note: "Warm up 2 miles with strides, then one hard 1600 m on a track. Enter the time as a race (kind: mile) and every pace updates." })
    : rot === 0 ? run(d(1), `Reps — ${cutback ? 8 : 10} × 200 m`, cutback ? 4 : 5, "R", { rep: 200, note: "Full 200 m jog between. Fast and relaxed, not strained." })
    : rot === 1 ? run(d(1), `Intervals — ${cutback ? 4 : 6} × 800 m`, cutback ? 5 : 6, "I", { rep: 800, note: "2–3 minutes jog between." })
    : run(d(1), `Reps — ${cutback ? 6 : 8} × 400 m`, cutback ? 4.5 : 5.5, "R", { rep: 400, note: "400 m jog between." });
  const thu = cutback ? run(d(3), "Threshold — 3 × 1 mile", 5, "T", { rep: 1609, note: "1 minute jog between." })
    : i % 2 === 0 ? run(d(3), "Threshold — 4 × 1 mile", 6, "T", { rep: 1609, note: "1 minute jog between." })
    : run(d(3), "Tempo — 25 min", 6, "T", { note: "Continuous, after a 1–2 mile warm-up." });
  const longMi = cutback ? 7 : [8, 9, 10][i % 3];
  const long = (date) => run(date, "Long run", longMi, "long");
  const easySun = (date) => run(date, "Easy", 3, "E");
  return [
    liftDay(d(0), LIFT.upperFull),
    tue,
    run(d(2), "Easy + strides", cutback ? 4 : 5, "E", { note: "6 × 100 m strides at the end." }),
    thu,
    withLift(run(d(4), "Easy + strides", cutback ? 3 : 4, "E", { note: "4 × 100 m strides." }), longOnSunday && !cutback ? LIFT.upperShortDead : LIFT.upperShort),
    longOnSunday ? easySun(d(5)) : long(d(5)),
    withLift(longOnSunday ? long(d(6)) : easySun(d(6)), cutback ? LIFT.lowerLight : longOnSunday ? LIFT.lowerNoDead : LIFT.lower),
  ];
}

/* ---- ten weeks into a half marathon ---- */
function halfWeek(monday, i, race, { longOnSunday }) {
  const d = (n) => addDays(monday, n);
  const goal = race.goalSec ? race.goalSec / (21097.5 / MILE_M) : null;          // goal pace per mile, if you set one
  const hm = (title, miles, note) => run(d(3), title, miles, goal ? "HMgoal" : "HM", { note, ...(goal ? { goalPace: goal } : {}) });
  const raceWeek = i === 9;
  const LONGS = [9, 10, 11, 8, 12, 12, 13, 10, 9];
  const tue = raceWeek ? run(d(1), "Reps — 6 × 200 m", 4, "R", { rep: 200, note: "Sharpening only. Full recovery." })
    : i === 3 ? run(d(1), "Intervals — 4 × 800 m", 5, "I", { rep: 800 })
    : i % 2 === 1 ? run(d(1), "Intervals — 5 × 1000 m", 6, "I", { rep: 1000, note: "2–3 minutes jog between." })
    : run(d(1), "Reps — 8 × 400 m", 5.5, "R", { rep: 400 });
  const thu = [
    run(d(3), "Threshold — 4 × 1 mile", 6, "T", { rep: 1609 }),
    run(d(3), "Tempo — 25 min", 6, "T"),
    run(d(3), "Threshold — 5 × 1 mile", 7, "T", { rep: 1609 }),
    run(d(3), "Threshold — 3 × 1 mile", 5, "T", { rep: 1609 }),
    hm("Half pace — 3 × 2 mi", 8, "Half-marathon pace, 2 minutes jog between."),
    hm("Half pace — 5 mi", 7, "Continuous, after a warm-up."),
    hm("Half pace — 2 × 3 mi", 8, "3 minutes jog between."),
    run(d(3), "Threshold — 3 × 1 mile", 5, "T", { rep: 1609 }),
    hm("Half pace — 4 mi", 6, "Continuous. Rehearse race-morning breakfast."),
    hm("Half pace — 2 × 1 mile", 4, "Just a reminder of the rhythm."),
  ][i];
  const days = [
    liftDay(d(0), raceWeek ? LIFT.upperLight : LIFT.upperFull),
    tue,
    run(d(2), "Easy + strides", raceWeek ? 4 : 5, "E", { note: "6 × 100 m strides at the end." }),
    thu,
    withLift(run(d(4), raceWeek ? "Easy" : "Easy + strides", raceWeek ? 3 : 4, "E"), raceWeek ? null : longOnSunday && i !== 3 && i !== 8 ? LIFT.upperShortDead : LIFT.upperShort),
  ];
  if (raceWeek) {
    days.push(run(d(5), "Shake-out", 2, "E", { note: "Easy 2 miles with 4 strides." }));
    days.push({ date: d(6), kind: "race", title: race.name, miles: 13.1, zone: "race" });
    return days;
  }
  const long = (date) => run(date, "Long run", LONGS[i], "long", i >= 4 && i <= 6 ? { note: "Last 2 miles at half pace if you feel good." } : {});
  const easySun = (date) => run(date, "Easy", 3, "E");
  days.push(longOnSunday ? easySun(d(5)) : long(d(5)));
  days.push(withLift(longOnSunday ? long(d(6)) : easySun(d(6)), i === 8 || i === 3 ? LIFT.lowerLight : longOnSunday ? LIFT.lowerNoDead : LIFT.lower));
  return days;
}

function postHalfWeek(monday) {
  const d = (n) => addDays(monday, n);
  return [
    liftDay(d(0), LIFT.upperFull),
    run(d(1), "Easy", 3, "E"),
    run(d(2), "Easy", 4, "E"),
    run(d(3), "Easy + strides", 4, "E"),
    withLift(run(d(4), "Easy", 3, "E"), LIFT.upperShort),
    run(d(5), "Easy — 60 min", 7, "E"),
    withLift(run(d(6), "Easy", 3, "E"), LIFT.lowerLight),
  ];
}

/* Hal's Advanced marathon week w (0-17) on your week: his Monday run moves to Friday. */
function marathonWeek(monday, w, race) {
  const d = (n) => addDays(monday, n);
  const [mon, tue, wed, thu, , sat, sun] = HAL_ADV_MARATHON[w];
  const taper = w >= 15, raceWeek = w === 17;
  const monLift = raceWeek ? LIFT.upperLight : w % 2 === 0 ? LIFT.mondayFullSquat : LIFT.mondayFullDead;
  const rows = [
    liftDay(d(0), taper && !raceWeek ? { ...monLift, liftNote: `${monLift.liftNote} (taper: lighter, 2 sets)` } : monLift),
    { date: d(1), ...halCell(tue) },
    { date: d(2), ...halCell(wed) },
    { date: d(3), ...halCell(thu) },
    withLift({ date: d(4), ...halCell(mon) }, raceWeek ? null : LIFT.fridayMarathon),
    { date: d(5), ...halCell(sat) },
    raceWeek ? { date: d(6), kind: "race", title: race.name, miles: 26.2, zone: "race" } : { date: d(6), ...halCell(sun, { isSunday: true }) },
  ];
  return rows;
}

/* Hal's Advanced post-marathon week w (0-4), with lifting phased back in. */
function recoveryWeek(monday, w) {
  const d = (n) => addDays(monday, n);
  const row = HAL_ADV_RECOVERY[w];
  if (w === 0) {
    // his first week as written: three days off, a jog, cross-training, then short runs
    return row.map((cell, i) => {
      const r = { date: d(i), ...halCell(cell, { isSunday: i === 6 }) };
      return i === 4 ? withLift(r, LIFT.upperLight) : r;
    });
  }
  const sunLift = w === 1 ? null : w === 2 ? LIFT.lowerLight : w === 3 ? LIFT.lower : null;
  const monLift = w === 1 ? { ...LIFT.upperFull, liftNote: `${LIFT.upperFull.liftNote} · plus 3 light sets of squats, no deadlift` } : LIFT.upperFull;
  return [
    liftDay(d(0), monLift),
    { date: d(1), ...halCell(row[1]) },
    { date: d(2), ...halCell(row[2]) },
    { date: d(3), ...halCell(row[3]) },
    withLift({ date: d(4), ...halCell(row[0]) }, w === 4 ? LIFT.upperLight : LIFT.upperShort),
    { date: d(5), ...halCell(row[5]) },
    withLift({ date: d(6), ...halCell(row[6], { isSunday: true }) }, sunLift),
  ];
}

/* ---- the season ---- */
const RACE_KIND_MI = { half: 13.1, marathon: 26.2 };
const raceMiles = (r) => Number(r.distanceMi) || RACE_KIND_MI[String(r.kind).toLowerCase()] || null;
const parseClock = (s) => { if (!s) return null; const p = String(s).split(":").map(Number); return p.some((n) => !Number.isFinite(n)) ? null : p.reduce((a, n) => a * 60 + n, 0) || null; };
const isMarathon = (r) => Math.abs((raceMiles(r) || 0) - 26.2) < 0.3;
const isHalf = (r) => Math.abs((raceMiles(r) || 0) - 13.1) < 0.3;

/**
 * @param todayKey   first day to write
 * @param endKey     last day to write (31 December next year)
 * @param races      every race on the Races tab
 * @param planIds    ids of the races to build blocks around
 * @param longOnSunday  put the long run on Sunday in the speed and half phases (Hal's blocks keep his order)
 */
export function buildSeason({ todayKey, endKey, races = [], planIds = [], longOnSunday = false }) {
  const plan = races.filter((r) => planIds.includes(r.id)).map((r) => ({ ...r, goalSec: parseClock(r.goalTime) }))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  // marathons already run recently still drive a recovery block (CIM 2026 on the 6th)
  const marathons = [...plan.filter(isMarathon), ...races.filter((r) => isMarathon(r) && r.date < todayKey && r.resultTime)];

  const weeks = [];
  for (let m = mondayOf(todayKey); m <= endKey; m = addDays(m, 7)) weeks.push({ monday: m, phase: null });
  const raceWeekOf = (r) => mondayOf(r.date);
  const idx = (monday) => weeks.findIndex((w) => w.monday === monday);
  const claim = (i, phase) => { if (i >= 0 && i < weeks.length && !weeks[i].phase) weeks[i].phase = phase; };

  // race blocks first, nearest race first, so a later block never eats an earlier one's taper
  for (const r of plan) {
    const end = idx(raceWeekOf(r));
    if (end < 0) continue;
    if (isMarathon(r)) for (let k = 0; k < 18; k++) claim(end - 17 + k, { type: "marathon", w: k, race: r });
    else if (isHalf(r)) for (let k = 0; k < 10; k++) claim(end - 9 + k, { type: "half", w: k, race: r });
  }
  // recovery after each marathon, and a week after each half
  for (const r of marathons) {
    const start = mondayOf(addDays(r.date, 1));
    for (let k = 0; k < 5; k++) claim(idx(addDays(start, 7 * k)), { type: "recovery", w: k, race: r });
  }
  for (const r of plan.filter(isHalf)) claim(idx(mondayOf(addDays(r.date, 1))), { type: "postHalf", w: 0, race: r });
  // the rest is the speed week, counted within each unbroken stretch
  let stretch = 0;
  for (const w of weeks) {
    if (w.phase) { stretch = 0; continue; }
    w.phase = { type: "speed", w: stretch, cutback: stretch % 4 === 3, tt: stretch % 8 === 1 };
    stretch++;
  }

  const rows = [];
  for (const w of weeks) {
    const p = w.phase;
    const days = p.type === "marathon" ? marathonWeek(w.monday, p.w, p.race)
      : p.type === "half" ? halfWeek(w.monday, p.w, p.race, { longOnSunday })
      : p.type === "recovery" ? recoveryWeek(w.monday, p.w)
      : p.type === "postHalf" ? postHalfWeek(w.monday)
      : speedWeek(w.monday, p.w, { cutback: p.cutback, tt: p.tt, longOnSunday });
    const label = p.type === "marathon" ? `Marathon ${p.w + 1}/18 · ${p.race.name}`
      : p.type === "half" ? `Half ${p.w + 1}/10 · ${p.race.name}`
      : p.type === "recovery" ? `Recovery ${p.w + 1}/5`
      : p.type === "postHalf" ? "Recovery week"
      : p.cutback ? "Speed · lighter week" : p.tt ? "Speed · time trial" : "Speed";
    for (const r of days) if (r.date >= todayKey && r.date <= endKey) rows.push({ note: "", lift: null, liftNote: null, pace: null, ...r, phase: label, generated: true });
  }
  // a race on the Races tab that you are not building a block for still appears on its day
  for (const r of races) {
    if (r.date < todayKey || r.date > endKey || plan.some((x) => x.id === r.id)) continue;
    const i = rows.findIndex((x) => x.date === r.date);
    const row = { date: r.date, kind: "race", title: r.name, miles: raceMiles(r), zone: "race", note: "On your Races tab; no block is built around it.", lift: null, liftNote: null, phase: rows[i]?.phase || "", generated: true };
    if (i >= 0) rows[i] = row; else rows.push(row);
  }
  return rows.sort((a, b) => (a.date < b.date ? -1 : 1));
}
