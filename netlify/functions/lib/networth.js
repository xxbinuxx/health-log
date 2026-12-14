/* Shared by the browser-called and the scheduled price functions: what is stored where.
   Prices and priced balances are written only here, on the server. Balances you type or import
   are written only by the browser. Keeping them apart means neither can overwrite the other. */
import { valueHoldings, rebuildAccount, historyNeeds } from "../../../money.js";

export const ACCOUNTS = "hl2:accounts", PRICES = "hl2:prices", PRICED = "hl2:pricedBalances", WEEKLY = "hl2:weekly";
export const REBUILT = "hl2:rebuiltBalances", HISTORY = "hl2:historyStatus", BUDGET = "hl2:avBudget";

export async function getKey(db, userId, key, fallback) {
  const { data } = await db.from("hl_store").select("value").eq("user_id", userId).eq("key", key).maybeSingle();
  return data?.value ?? fallback;
}
export async function setKey(db, userId, key, value) {
  await db.from("hl_store").upsert({ user_id: userId, key, value, updated_at: new Date().toISOString() }, { onConflict: "user_id,key" });
}
export const tickersOf = (accounts) => [...new Set((accounts || []).filter((a) => a.kind === "holdings").flatMap((a) => (a.holdings || []).map((h) => h.ticker)).filter(Boolean))];

/* Value every holdings account whose tickers all have a price, dated to the latest trading day
   among them, and store it. An account with a ticker still unpriced is skipped and reported. */
export async function revalue(db, userId) {
  const accounts = await getKey(db, userId, ACCOUNTS, []);
  const prices = await getKey(db, userId, PRICES, {});
  const flat = Object.fromEntries(Object.entries(prices).map(([k, v]) => [k, v?.price]));
  const priced = await getKey(db, userId, PRICED, []);
  const out = [];
  const keep = new Map(priced.map((b) => [`${b.accountId}|${b.date}`, b]));
  for (const a of (accounts || []).filter((x) => x.kind === "holdings" && (x.holdings || []).length)) {
    const v = valueHoldings(a, flat);
    if (v.missing.length) { out.push({ account: a.name, skipped: `no price yet for ${v.missing.join(", ")}` }); continue; }
    const day = (a.holdings || []).map((h) => prices[h.ticker]?.day).filter(Boolean).sort().pop();
    if (!day) continue;
    keep.set(`${a.id}|${day}`, { date: day, accountId: a.id, value: v.value, source: "priced" });
    out.push({ account: a.name, date: day, value: v.value });
  }
  await setKey(db, userId, PRICED, [...keep.values()].sort((x, y) => (x.date < y.date ? -1 : 1)));
  return out;
}

/* The free price key allows 25 requests a day, shared by everything (Price now, the evening job,
   rebuilding history). A running count keeps them from starving each other; the service's own
   "limit reached" answer is still the final word, and marks the day as used up. */
export const DAILY = 25;
const dayOf = (d = new Date()) => d.toISOString().slice(0, 10);
export async function budgetLeft(db, userId, now = new Date()) {
  const b = await getKey(db, userId, BUDGET, null);
  return b?.day === dayOf(now) ? Math.max(0, DAILY - (b.used || 0)) : DAILY;
}
export async function useBudget(db, userId, { now = new Date(), exhausted = false } = {}) {
  const b = await getKey(db, userId, BUDGET, null);
  const used = exhausted ? DAILY : (b?.day === dayOf(now) ? b.used || 0 : 0) + 1;
  await setKey(db, userId, BUDGET, { day: dayOf(now), used });
}

/* Tickers still needing weekly prices, across every account with transactions, in the order that
   completes the most recent weeks first. A ticker already tried today (and not priced) waits. */
export function historyQueue(accounts, weekly, now = new Date()) {
  const today = dayOf(now), out = [];
  for (const a of (accounts || []).filter((x) => (x.transactions || []).length))
    for (const t of historyNeeds(a, weekly).pending)
      if (!out.includes(t) && String(weekly?.[t]?.triedAt || weekly?.[t]?.at || "").slice(0, 10) !== today) out.push(t);   // at most once a day each
  return out;
}

/* Rebuild the history of every account with transactions, from the weekly prices on file. Written
   only here, to its own store, so neither the browser nor the price snapshots can overwrite it. */
export async function rebuildAll(db, userId, now = new Date()) {
  const accounts = await getKey(db, userId, ACCOUNTS, []);
  const weekly = await getKey(db, userId, WEEKLY, {});
  const points = [], status = {};
  for (const a of (accounts || []).filter((x) => (x.transactions || []).length)) {
    const r = rebuildAccount(a, weekly);
    points.push(...r.points);
    status[a.id] = { ...r.status, at: now.toISOString() };
  }
  await setKey(db, userId, REBUILT, points);
  await setKey(db, userId, HISTORY, status);
  return status;
}

/* True when an account's transactions or coverage have changed since its history was last rebuilt
   (say the app was closed straight after an import), so the evening job rebuilds it. */
export function historyStale(accounts, status) {
  return (accounts || []).filter((a) => (a.transactions || []).length).some((a) => {
    const st = status?.[a.id];
    return !st || st.builtFrom?.txns !== a.transactions.length || (st.builtFrom?.coverTo || null) !== (a.txnCoverTo || null);
  });
}
