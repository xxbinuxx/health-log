// A chat that edits the stored training calendar. The model proposes day-level edits
// from a fixed vocabulary; the browser applies them to the stored records and refuses
// anything that breaks the shape of a taper. The model never writes the plan directly.
import { admin, json, userFromRequest } from "./lib/shared.js";
import { chatJson, groqReady } from "./lib/groq.js";
import { rollup, toDayKey, addDays, secsToClock, round, sum } from "../../scores.js";
import { raceType } from "../../plan.js";
import { currentFitness, fitnessZones, describeFitness, parseClock } from "../../fitness.js";

const KEYS = { doses: "hl2:doses", sleep: "hl2:sleep", sessions: "hl2:sessions", days: "hl2:days", settings: "hl2:settings" };

async function load(db, userId) {
  const { data } = await db.from("hl_store").select("key,value").eq("user_id", userId);
  const m = Object.fromEntries((data || []).map((r) => [r.key, r.value]));
  return { doses: m[KEYS.doses] || [], sleep: m[KEYS.sleep] || [], sessions: m[KEYS.sessions] || [],
    days: m[KEYS.days] || [], settings: m[KEYS.settings] || {} };
}

const SYSTEM = `You are a running coach editing someone's training calendar. The calendar is a list of days, each with a session. You return edits to specific days.

Return JSON only:
{
  "reply": "what you are telling them, 1-3 sentences, plain and direct",
  "operations": [ ... ]
}

Operations available:
- {"op":"setDay","date":"YYYY-MM-DD","kind":"run|lift|rest","title":"Long run","miles":12,"lift":"Upper — short","note":"optional"}
  "lift" is optional and sits alongside the run: a day can be an easy 5 miles AND a push session. Use kind "lift" only when the day is a lift and nothing else. Omitting "lift" keeps whatever lift was already on that day; send "lift": null to remove it.
- {"op":"moveDay","from":"YYYY-MM-DD","to":"YYYY-MM-DD"} — swaps the two days' runs; each day keeps its own lift
- {"op":"scaleWeek","monday":"YYYY-MM-DD","factor":0.8} — scales every run that week

Reading shorthand:
A message like "Set exactly, 2026: 10/26 rest; 10/27 intervals 4; 10/30 easy 5 + push; 10/31 long run 15" is a list of days in M/D format for the year given. Convert each to a setDay operation: the number is miles, the words are the title, "rest" means kind rest, everything else is kind run. A "+ upper" (or "+ push") after a run means that day also has a lift — set "lift" to "Upper — short"; "+ lower" (or "+ legs") means "Lower"; keep kind "run". A day that is only "upper lift" has kind "lift" and lift "Upper — full"; only "lower lift" has kind "lift" and lift "Lower". Emit one operation per day listed, in order, and do not add days that were not listed.

Rules:
- Only edit dates in the calendar you are shown. Never invent dates.
- When the person writes "set exactly", apply their numbers as given. They have thought about it; do not substitute your own.
- Race days cannot be changed or moved.
- The last three weeks before a marathon, and the last week before a half, are a taper: each week's total should be lower than the week before. Taper weeks still contain long runs — just shorter ones. What you must not do is let taper mileage climb.
- Each day's line may end with its phase in [brackets], such as [Half 4/10] or [Marathon 7/18]. Keep a block's shape when you edit inside it.
- No long run more than 4 miles beyond the longest already planned or run before it.
- A long run should not exceed about 60% of its week.
- Return an empty operations list when they are only asking a question.
- Quote the figures you are given. Never invent mileage or paces. If asked what pace to run something at, use the "paces" in the context, which come from their best recent race: long runs follow Hal Higdon's rule (30 to 90 s slower than marathon pace), threshold, interval and repetition paces are Daniels', and easy days are a conversational guide, not a rule. Say which when you quote one. If "paces" is missing, there is no race result yet; say so instead of guessing.
- Say plainly when a request would be a bad idea, and offer the nearest sensible alternative as operations.`;

export async function handler(event) {
  try {
    if (event.httpMethod !== "POST") return json(405, { error: "POST only" });
    const db = admin();
    const user = await userFromRequest(event, db);
    if (!user) return json(401, { error: "Not signed in." });
    if (!groqReady()) return json(503, { error: "Plan chat is not set up: no AI key in Netlify." });

    const body = JSON.parse(event.body || "{}");
    const { message, history = [] } = body;
    const sentPlan = Array.isArray(body.plan) ? body.plan : [];
    if (!message || message.length < 2) return json(400, { error: "Say something." });
    if (message.length > 4000) return json(400, { error: "That is too long even for a full schedule — split it across two messages." });
    const state = await load(db, user.id);
    const today = toDayKey(new Date());
    const unit = state.settings?.distanceUnit || "mi";
    const races = state.settings?.races || [];
    // the races the calendar is built around: the ones ticked in its Season panel, or every entered race
    const planIds = state.settings?.planRaceIds ?? races.filter((x) => x.date >= today && x.status === "entered").map((x) => x.id);
    const targets = races.filter((x) => x.date >= today && planIds.includes(x.id)).sort((a, b) => (a.date < b.date ? -1 : 1));
    const miles = (x) => Number(x.distanceMi) || raceType(x.kind).miles;
    const nextMarathon = targets.find((x) => Math.abs(miles(x) - 26.2) < 0.3);
    const Z = fitnessZones(currentFitness(races, today), { goalMarathonSec: parseClock(nextMarathon?.goalTime) });

    // recent form, so the long-run rule has something to measure against
    const daily = rollup({ ...state, settings: state.settings });
    const km = (k) => daily.get(k).runKm || 0;
    const per = unit === "km" ? 1 : 1 / 1.609344;
    const last28 = sum(Array.from({ length: 28 }, (_, i) => km(addDays(today, -1 - i)))) * per;
    const longest90 = Math.max(0, ...Array.from({ length: 90 }, (_, i) => km(addDays(today, -1 - i)))) * per;

    const convo = history.slice(-6).map((h) => `${h.role === "user" ? "Them" : "You"}: ${h.text}`).join("\n");
    // one line per day keeps the context small enough for the reply to finish
    const compact = sentPlan.map((d) => `${d.date} ${d.kind}${d.miles ? ` ${d.miles}${unit}` : ""} ${d.title}${d.lift && d.kind !== "lift" ? ` + ${d.lift}` : d.kind === "lift" && d.lift ? ` (${d.lift})` : ""}${d.phase ? ` [${d.phase}]` : ""}`).join("\n");
    const ctx = {
      today,
      races: targets.map((x) => ({ name: x.name, date: x.date, distance: `${round(miles(x), 1)} mi`, goal: x.goalTime || null })),
      paces: describeFitness(Z, unit) || undefined,
      form: { weekly_recent: round(last28 / 4, 1), longest_90d: round(longest90, 1), unit },
    };
    const out = await chatJson(SYSTEM,
      `Context:\n${JSON.stringify(ctx)}\n\nThe calendar (the next ten weeks, plus any date the message names):\n${compact}\n\n${convo ? `Earlier:\n${convo}\n\n` : ""}Them: ${message}`,
      { temperature: 0.2, maxTokens: 3000 });

    const ops = Array.isArray(out?.operations) ? out.operations.filter((o) => o && ["setDay", "moveDay", "scaleWeek"].includes(o.op)) : [];
    return json(200, { reply: out?.reply || "Done.", operations: ops });
  } catch (e) {
    console.error("plan-chat:", e?.message || e);
    return json(500, { error: String(e.message || e) });
  }
}
