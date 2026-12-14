/* Lifting: the days you build, and what your history says about the next set.

   Every logged set is stored the same way a Strong import is — date, workout, exercise, weight,
   reps — so the calendar, the Training tab and anything imported from Strong all read one history.
   Sets you log here carry source "log" and the id of the workout they belong to. */

let n = 0;
export const newId = (p = "x") => `${p}${Date.now().toString(36)}${(n++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/* An exercise on a day. reps is text: "3", "8-10", or "max" for as many as you can. */
const ex = (name, sets, reps, { tier = "", rest = 90, inc = 5 } = {}) => ({ name, sets, reps, tier, rest, inc });

/* Your days as of December 2026. Edit freely: these are starting points, not rules. */
export const DEFAULT_DAYS = [
  { id: "upper-full", name: "Upper — full", type: "upper", exercises: [
    ex("Bench press", 5, "3", { tier: "T1", rest: 180 }), ex("Overhead press", 5, "3", { tier: "T1", rest: 150, inc: 2.5 }),
    ex("Single-arm DB row", 3, "8-10"), ex("Chin-ups", 3, "max", { inc: 0 }), ex("Pallof press", 2, "10", { rest: 60, inc: 2.5 })] },
  { id: "upper-short", name: "Upper — short", type: "upper", exercises: [
    ex("Bench press", 3, "8-10", { tier: "T2", rest: 120 }), ex("Pull-ups", 3, "max", { inc: 0 }), ex("Pallof press", 2, "10", { rest: 60, inc: 2.5 })] },
  { id: "lower", name: "Lower", type: "lower", exercises: [
    ex("Back squat", 5, "3", { tier: "T1", rest: 180 }), ex("Deadlift", 3, "3", { tier: "T1", rest: 180, inc: 10 }), ex("Bulgarian split squat", 2, "8-10")] },
  { id: "push", name: "Push", type: "push", exercises: [
    ex("Bench press", 3, "6-8", { rest: 150 }), ex("Overhead press", 3, "8-10", { inc: 2.5 }), ex("Cable lateral raise", 3, "12-15", { rest: 60, inc: 2.5 }),
    ex("Cable triceps pushdown", 3, "10-12", { rest: 60 }), ex("Pallof press", 3, "10", { rest: 60, inc: 2.5 })] },
  { id: "pull", name: "Pull", type: "pull", exercises: [
    ex("Chin-ups", 3, "6-8", { inc: 0 }), ex("Seated cable row", 3, "8-10"), ex("Single-arm DB row", 3, "8-10"), ex("Curls", 2, "10-12", { rest: 60 })] },
  { id: "legs", name: "Legs", type: "legs", exercises: [
    ex("Back squat", 3, "5-8", { rest: 150 }), ex("Romanian deadlift", 3, "8-10", { rest: 120, inc: 10 }), ex("Bulgarian split squat", 2, "8-10")] },
  { id: "date-pump", name: "Date pump", type: "upper", exercises: [
    ex("Push-ups", 3, "max", { rest: 60, inc: 0 }), ex("DB curls", 3, "12", { rest: 45 }), ex("Cable lateral raise", 3, "15", { rest: 45, inc: 2.5 }),
    ex("Cable triceps pushdown", 3, "12", { rest: 45 })] },
];

export const LIFT_TYPES = ["upper", "lower", "push", "pull", "legs", "full body", "other"];

/* "8-10" → {lo 8, hi 10}; "3" → {lo 3, hi 3}; "max" → as many as possible */
export function parseReps(r) {
  const s = String(r ?? "").trim().toLowerCase();
  if (!s || s === "max" || s === "amrap") return { lo: null, hi: null, amrap: true };
  const m = s.match(/^(\d+)\s*[-–]\s*(\d+)$/);
  if (m) return { lo: Number(m[1]), hi: Number(m[2]), amrap: false };
  const one = Number(s);
  return Number.isFinite(one) && one > 0 ? { lo: one, hi: one, amrap: false } : { lo: null, hi: null, amrap: true };
}

/* Estimated one-rep max (Epley). Beyond about 12 reps it says more about endurance than strength,
   so those sets are left out of the estimate rather than inflating it. */
export const e1rm = (w, r) => (!w || !r || r > 12 ? null : r === 1 ? w : w * (1 + r / 30));

const norm = (s) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
const workoutKey = (l) => l.workoutId || `${l.date}|${l.workout}`;

/* Every session of one exercise, oldest first: its sets, top set, best estimated 1RM and volume. */
export function historyFor(lifts, exercise) {
  const want = norm(exercise);
  const groups = new Map();
  for (const l of lifts || []) {
    if (norm(l.exercise) !== want) continue;
    const k = workoutKey(l);
    if (!groups.has(k)) groups.set(k, { key: k, date: l.date, workout: l.workout, tier: l.tier || "", sets: [] });
    groups.get(k).sets.push({ weight: Number(l.weight) || 0, reps: Number(l.reps) || 0, setNo: l.setNo ?? null, ts: l.ts ?? 0 });
  }
  return [...groups.values()].map((g) => {
    g.sets.sort((a, b) => (a.setNo ?? a.ts) - (b.setNo ?? b.ts));
    const top = g.sets.reduce((a, b) => (b.weight > a.weight || (b.weight === a.weight && b.reps > a.reps) ? b : a), g.sets[0]);
    const best = Math.max(0, ...g.sets.map((s) => e1rm(s.weight, s.reps) || 0));
    return { ...g, top, e1rm: best ? Math.round(best * 10) / 10 : null, volume: g.sets.reduce((a, s) => a + s.weight * s.reps, 0), reps: g.sets.reduce((a, s) => a + s.reps, 0) };
  }).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/* What to put on the bar.

   It compares like with like: your T1 bench is measured against earlier T1 bench sessions, not
   against Friday's lighter T2 sets of the same lift. Without a tier, it uses sessions done in a
   similar rep range. When the rule applies, it is the one we agreed: every working set reached the
   top of the target last time, so add the increment; otherwise repeat the weight.

   With history only in a different scheme (say Strong sets of 8 and a new 5 × 3), it translates
   through estimated 1RM, aiming to leave two reps in reserve, rounds down, and says so.
   Bodyweight work is about beating last time's total reps. */
const floorTo = (x, step) => (step > 0 ? Math.floor(x / step) * step : Math.floor(x));
export function suggest(spec, history) {
  if (!history?.length) return null;
  const target = parseReps(spec.reps);
  const goal = target.amrap ? null : target.hi;
  const weightedAny = history.some((h) => h.sets.some((x) => x.weight > 0));
  if (!weightedAny) {
    const last = history[history.length - 1];
    return { weight: 0, why: `Last time ${last.sets.map((x) => x.reps).join(", ")} — beat ${last.reps} total`, bodyweight: true, last };
  }
  const similar = spec.tier
    ? history.filter((h) => h.tier === spec.tier)
    : goal != null ? history.filter((h) => !h.tier && h.top.reps >= target.lo - 2 && h.top.reps <= target.hi + 2) : history;
  const inc = Number(spec.inc ?? 5);
  if (similar.length) {
    const last = similar[similar.length - 1];
    const work = last.top.weight;
    const atWork = last.sets.filter((x) => x.weight === work);
    const want = Number(spec.sets) || atWork.length;
    if (goal == null) return { weight: work, why: `Last time ${work}`, up: false, last };
    const allReached = atWork.every((x) => x.reps >= goal);
    if (allReached && atWork.length >= want && inc > 0) return { weight: work + inc, why: `Every set hit ${goal} at ${work} last time: add ${inc}`, up: true, last };
    if (allReached) return { weight: work, why: `Last time ${atWork.length} set${atWork.length === 1 ? "" : "s"} at ${work}; do all ${want} before adding`, up: false, last };
    return { weight: work, why: `Repeat ${work} until every set reaches ${goal}`, up: false, last };
  }
  // only other schemes on file: translate through the best recent estimated 1RM
  const recent = history.slice(-3).filter((h) => h.e1rm);
  if (!recent.length || goal == null) return null;
  const from = recent.reduce((a, h) => (h.e1rm > a.e1rm ? h : a));
  const w = floorTo(from.e1rm / (1 + (goal + 2) / 30), inc > 0 ? inc : 5);
  return { weight: w, why: `Estimated from your ${from.top.weight} × ${from.top.reps} (about ${Math.round(from.e1rm)} 1RM), leaving two reps in reserve. Drop it if the first set grinds`, up: false, estimated: true, last: from };
}

/* Personal bests per exercise: heaviest weight moved and best estimated 1RM, with their dates. */
export function bests(lifts) {
  const out = new Map();
  for (const l of lifts || []) {
    const k = norm(l.exercise);
    const w = Number(l.weight) || 0, r = Number(l.reps) || 0, e = e1rm(w, r) || 0;
    const cur = out.get(k) || { name: l.exercise, heaviest: 0, heaviestDate: null, e1rm: 0, e1rmDate: null, sets: 0 };
    cur.sets++;
    if (w > cur.heaviest) { cur.heaviest = w; cur.heaviestDate = l.date; }
    if (e > cur.e1rm) { cur.e1rm = Math.round(e * 10) / 10; cur.e1rmDate = l.date; }
    out.set(k, cur);
  }
  return out;
}

/* Workouts for the history list, newest first. */
export function workoutsFrom(lifts) {
  const groups = new Map();
  for (const l of lifts || []) {
    const k = workoutKey(l);
    if (!groups.has(k)) groups.set(k, { key: k, id: l.workoutId || null, date: l.date, name: l.workout, source: l.source || "strong", sets: 0, volume: 0, exercises: new Set(), ts: l.ts || 0 });
    const g = groups.get(k);
    g.sets++; g.volume += (Number(l.weight) || 0) * (Number(l.reps) || 0); g.exercises.add(l.exercise);
  }
  return [...groups.values()].map((g) => ({ ...g, exercises: [...g.exercises] })).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.ts - a.ts));
}

/* Every exercise name you have used or planned, for the picker, most used first. */
export function exerciseNames(lifts, days) {
  const count = new Map();
  const add = (name, k = 1) => { const key = norm(name); if (!key) return; const cur = count.get(key) || { name, n: 0 }; cur.n += k; count.set(key, cur); };
  for (const l of lifts || []) add(l.exercise);
  for (const d of [...(days || []), ...DEFAULT_DAYS]) for (const e of d.exercises) add(e.name, 0);
  return [...count.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)).map((x) => x.name);
}

/* A day becomes a workout in progress, with each exercise's sets prefilled from the suggestion. */
export function startWorkout(day, lifts, date) {
  return {
    id: newId("w"), date, dayId: day?.id || null, name: day?.name || "Workout", startedAt: Date.now(), note: "",
    exercises: (day?.exercises || []).map((e) => exerciseDraft(e, lifts)),
  };
}
export function exerciseDraft(spec, lifts) {
  const s = suggest(spec, historyFor(lifts, spec.name));
  const target = parseReps(spec.reps);
  return {
    key: newId("e"), name: spec.name, tier: spec.tier || "", reps: spec.reps, rest: spec.rest ?? 90, inc: spec.inc ?? 5,
    suggestion: s ? { weight: s.weight, why: s.why } : null,
    // reps start blank, so a set you never touched is never saved. Ticking a blank set records the
    // target (the quick way to log "did it as planned"); typing a number records what you did.
    target: target.amrap ? null : target.hi,
    sets: Array.from({ length: Math.max(1, Number(spec.sets) || 1) }, () => ({ weight: s && !s.bodyweight ? String(s.weight) : "", reps: "", done: false })),
  };
}

/* Finishing turns the workout into set records. A set counts once it has reps; ticking it only
   drives the rest timer. Weight left blank is bodyweight. */
export function finishWorkout(draft) {
  const out = [];
  let i = 0;
  for (const e of draft.exercises) {
    e.sets.forEach((s, k) => {
      const reps = Number(s.reps);
      if (!(reps > 0) || !e.name.trim()) return;
      out.push({ id: newId("s"), date: draft.date, ts: (draft.startedAt || Date.now()) + i++, workout: draft.name || "Workout", exercise: e.name.trim(),
        weight: Number(s.weight) || 0, reps, setNo: k + 1, tier: e.tier || "", source: "log", workoutId: draft.id });
    });
  }
  return out;
}

/* Re-opening a saved workout to correct it: its sets come back as a workout in progress. */
export function reopenWorkout(lifts, key) {
  const sets = (lifts || []).filter((l) => workoutKey(l) === key);
  if (!sets.length) return null;
  const byEx = new Map();
  for (const l of sets.slice().sort((a, b) => (a.ts || 0) - (b.ts || 0))) {
    if (!byEx.has(l.exercise)) byEx.set(l.exercise, { key: newId("e"), name: l.exercise, tier: l.tier || "", reps: "", rest: 90, inc: 5, suggestion: null, sets: [] });
    byEx.get(l.exercise).sets.push({ weight: String(l.weight ?? ""), reps: String(l.reps ?? ""), done: true });
  }
  return { id: sets[0].workoutId || newId("w"), date: sets[0].date, dayId: null, name: sets[0].workout, startedAt: sets[0].ts || Date.now(), note: "", exercises: [...byEx.values()], reopened: key };
}
