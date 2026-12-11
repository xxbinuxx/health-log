/* Training paces from your current fitness.

   One number drives everything: VDOT, worked out from your best recent race with the
   Daniels-Gilbert equations (checked against a published example to the second). From it:
   - threshold (T), interval (I), repetition (R) and race-equivalent paces come from Daniels
   - marathon pace (M) is your goal marathon pace if you have set one, otherwise the pace your
     fitness is worth over a marathon
   - long runs use Hal Higdon's rule, 30 to 90 seconds a mile slower than marathon pace
   - easy days carry no number from either: conversational, shown as a guide range
   Every pace travels with its source, so the screen never presents a guide as a rule.
   Add a new result on the Races tab and every pace on the calendar moves with it. */

export const MILE_M = 1609.344;
const MAR_M = 42195, HALF_M = 21097.5;

const vo2 = (v) => -4.60 + 0.182258 * v + 0.000104 * v * v;                 // v in metres per minute
const pct = (t) => 0.8 + 0.1894393 * Math.exp(-0.012778 * t) + 0.2989558 * Math.exp(-0.1932605 * t);   // t in minutes

export const vdotOf = (meters, seconds) => { const t = seconds / 60; return vo2(meters / t) / pct(t); };
export function timeAt(vdot, meters) {
  let lo = 30, hi = 40000;
  for (let i = 0; i < 200; i++) { const mid = (lo + hi) / 2; (vdotOf(meters, mid) > vdot) ? (lo = mid) : (hi = mid); }
  return (lo + hi) / 2;
}
/* the speed at which running costs a given fraction of VDOT, in metres per minute */
export const speedAt = (vdot, frac) => { const c = -4.60 - vdot * frac; return (-0.182258 + Math.sqrt(0.182258 ** 2 - 4 * 0.000104 * c)) / (2 * 0.000104); };
const perMile = (vMetersPerMin) => (MILE_M / vMetersPerMin) * 60;

/* what a race record covers, in metres. 26.2 and 13.1 are written for 42.195 and 21.0975 km */
export function raceMeters(r) {
  const mi = Number(r?.distanceMi);
  const kindMi = { mile: 1, "1600": 0.994, "5k": 3.107, "8k": 4.971, "10k": 6.214, "15k": 9.321, "10mi": 10, half: 13.1, marathon: 26.2 }[String(r?.kind || "").toLowerCase()];
  const m = Number.isFinite(mi) && mi > 0 ? mi : kindMi;
  if (!m) return null;
  if (Math.abs(m - 26.2) < 0.05) return MAR_M;
  if (Math.abs(m - 13.1) < 0.05) return HALF_M;
  return m * MILE_M;
}
export const parseClock = (s) => {
  if (!s) return null;
  const parts = String(s).trim().split(":").map(Number);
  if (!parts.length || parts.some((n) => !Number.isFinite(n))) return null;
  return parts.reduce((a, n) => a * 60 + n, 0) || null;
};

/* Your fitness today: the best VDOT among results in the last `months`. An older result is used
   only when there is nothing recent, and it is flagged as stale rather than silently trusted. */
export function currentFitness(races = [], todayKey, { months = 12 } = {}) {
  const cut = (() => { const d = new Date(`${todayKey}T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() - months); return d.toISOString().slice(0, 10); })();
  const scored = races.map((r) => {
    const sec = parseClock(r.resultTime), m = raceMeters(r);
    if (!sec || !m || r.date > todayKey) return null;
    const v = vdotOf(m, sec);
    return v > 20 && v < 90 ? { vdot: v, race: r, date: r.date } : null;
  }).filter(Boolean);
  if (!scored.length) return null;
  const recent = scored.filter((x) => x.date >= cut);
  const best = (list) => list.reduce((a, b) => (b.vdot > a.vdot ? b : a));
  return recent.length ? { ...best(recent), stale: false } : { ...best(scored), stale: true };
}

/* Every pace the plan uses, in seconds per mile, each with where it came from. */
export function fitnessZones(fit, { goalMarathonSec = null } = {}) {
  if (!fit) return null;
  const V = fit.vdot;
  const at = (m) => timeAt(V, m) / (m / MILE_M);                          // race-equivalent pace per mile
  const mFit = at(MAR_M);
  const M = goalMarathonSec ? goalMarathonSec / (MAR_M / MILE_M) : mFit;
  const one = (x, source) => ({ lo: x, hi: x, source });
  return {
    vdot: V, fit, goalMarathon: !!goalMarathonSec,
    E: { lo: M + 60, hi: M + 120, source: "guide" },
    long: { lo: M + 30, hi: M + 90, source: "hal" },
    M: one(M, goalMarathonSec ? "goal" : "daniels"),
    HM: one(at(HALF_M), "daniels"),
    "10K": one(at(10000), "daniels"),
    "5K": one(at(5000), "daniels"),
    T: one(perMile(speedAt(V, 0.88)), "daniels"),
    I: { lo: perMile(speedAt(V, 1.0)), hi: perMile(speedAt(V, 0.97)), source: "daniels" },
    R: one(at(MILE_M), "daniels"),                                        // repetition pace is your mile race pace
  };
}

/* Which kind of effort a day is, from its stored zone or else from what it is called. */
export function zoneFor(row) {
  if (!row) return null;
  if (row.zone !== undefined) return row.zone;
  const t = String(row.title || "").toLowerCase();
  if (row.kind === "rest" || row.kind === "lift") return null;
  if (row.kind === "race") return "race";
  if (/hike|walk|cross|swim|bike|cycl|\brest\b/.test(t)) return null;
  if (/time trial|\btt\b/.test(t)) return "TT";
  if (/medium/.test(t)) return "E";
  if (/long/.test(t)) return "long";
  if (/half[- ]?(marathon)? pace|\bhmp\b|^half pace/.test(t)) return "HM";
  if (/10k pace/.test(t)) return "10K";
  if (/5k pace/.test(t)) return "5K";
  if (/tempo|threshold|cruise/.test(t)) return "T";
  if (/marathon pace|race[- ]pace|\bmp\b|\bpace\b/.test(t)) return "M";
  if (/hill/.test(t)) return "hill";
  if (/\b(150|200|300|400)\b|mile pace|repetition|\breps?\b/.test(t)) return "R";
  if (/interval|800|1000|1200|1600|vo2|repeat|track|fartlek|\d+\s*[x×]\s*\d+/.test(t)) return "I";
  return "E";
}

const clock = (s) => { s = Math.round(s); const m = Math.floor(s / 60), x = s % 60; return `${m}:${String(x).padStart(2, "0")}`; };
const to5 = (s) => Math.round(s / 5) * 5;
const LABEL = { hal: "Hal's rule", daniels: "from your fitness", guide: "a guide", goal: "your goal" };
const WHY = {
  E: "Conversational. Neither Hal nor Daniels gives a fixed number for easy days; this is a typical range. Let your breathing decide.",
  long: "Hal: long runs 30 to 90 seconds a mile slower than marathon pace, at a pace you could talk at.",
  M: "Marathon pace.",
  HM: "What your current fitness is worth over a half marathon.",
  "10K": "What your current fitness is worth over 10K.",
  "5K": "What your current fitness is worth over 5K.",
  T: "Threshold: comfortably hard, about the pace you could hold for an hour.",
  I: "Interval pace: hard, about 3K to 5K race effort. Reps of 2 to 5 minutes with equal jog recovery.",
  R: "Repetition pace: about your current mile race pace. Short reps, full recovery, smooth and fast.",
  hill: "By effort, not pace: hard up, easy jog down.",
  TT: "All out. This sets your paces for the next block.",
};

/* The pace for one planned day, in the unit asked for. Interval and repetition days with a rep
   distance get the time per rep, which is what you actually look at on a track. */
export function paceFor(row, Z, unit = "mi", { races = [] } = {}) {
  if (!row || !Z) return null;
  const zone = zoneFor(row);
  if (!zone) return null;
  const per = unit === "km" ? 1 / 1.609344 : 1;
  if (row.goalPace) {
    const text = clock(row.goalPace * per);
    return { zone, text, short: text, source: "goal", label: "your goal", why: "Your goal race pace. Practise it, but don't chase it on a tired day." };
  }
  if (zone === "hill" || zone === "TT") return { zone, text: zone === "hill" ? "effort" : "all out", short: zone === "hill" ? "effort" : "all out", source: null, label: null, why: WHY[zone] };
  if (zone === "race") {
    const r = races.find((x) => x.date === row.date);
    const m = raceMeters(r || {});
    const goal = parseClock(r?.goalTime);
    if (!m) return null;
    const p = goal ? goal / (m / MILE_M) : timeAt(Z.vdot, m) / (m / MILE_M);
    const text = clock(p * per);
    return { zone, text, short: text, source: goal ? "goal" : "daniels", label: goal ? "your goal" : "from your fitness",
      why: goal ? `Goal pace for ${r.goalTime}.` : `What your current fitness is worth at this distance; set a goal on the Races tab to race to that instead.` };
  }
  const band = Z[zone];
  if (!band) return null;
  const single = Math.round(band.lo) === Math.round(band.hi);
  let text = single ? clock(band.lo * per) : `${clock(to5(band.lo * per))}–${clock(to5(band.hi * per))}`;
  const rep = Number(row.rep);
  if (rep && ["I", "R", "5K", "10K", "M", "HM", "T"].includes(zone)) {
    const f = rep / MILE_M;
    const a = band.lo * f, b = band.hi * f;
    const repText = Math.round(a) === Math.round(b) ? clock(a) : `${clock(a)}–${clock(b)}`;
    // a mile rep IS a pace per mile; anything else is a time per rep, which is what a track watch shows
    if (Math.abs(rep - MILE_M) < 15) text = unit === "km" ? `${repText} per mile` : text;
    else text = `${repText} per ${rep >= 1000 ? `${rep / 1000}k` : rep}`;
  }
  return { zone, text, short: `${band.source === "guide" ? "~" : ""}${text}`, source: band.source, label: LABEL[band.source], why: WHY[zone] };
}

/* The same, as short text for the chat and Ask, so they quote it instead of inventing it. */
export function describeFitness(Z, unit = "mi") {
  if (!Z) return null;
  const per = unit === "km" ? 1 / 1.609344 : 1;
  const b = (x) => (Math.round(x.lo) === Math.round(x.hi) ? clock(x.lo * per) : `${clock(to5(x.lo * per))}-${clock(to5(x.hi * per))}`);
  const f = Z.fit;
  return {
    unit: `per ${unit}`,
    based_on: `${f.race?.name || "a race"} on ${f.date} in ${f.race?.resultTime}${f.stale ? " (over a year old)" : ""}, VDOT ${Z.vdot.toFixed(1)}`,
    easy: `${b(Z.E)}, conversational (a guide; no fixed number from Hal or Daniels)`,
    long_run: `${b(Z.long)} (Hal: 30 to 90 s slower than marathon pace)`,
    marathon_pace: `${b(Z.M)}${Z.goalMarathon ? " (your goal)" : " (from current fitness)"}`,
    threshold: `${b(Z.T)} (Daniels T)`,
    interval: `${b(Z.I)} (Daniels I; 800 m ${clock(Z.I.lo * 800 / MILE_M)}-${clock(Z.I.hi * 800 / MILE_M)})`,
    repetition: `${b(Z.R)} (Daniels R = current mile race pace; 400 m ${clock(Z.R.lo * 400 / MILE_M)}, 200 m ${clock(Z.R.lo * 200 / MILE_M)})`,
    equivalents: `5K ${b(Z["5K"])}, 10K ${b(Z["10K"])}, half ${b(Z.HM)} per ${unit}`,
  };
}
