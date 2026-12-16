// Weekday evenings after the US close: prices your holdings and values the accounts. This is the
// only price function with a schedule (Netlify can't call a scheduled function from a browser).
// It runs every 15 minutes for two hours and prices at most two tickers a run, 13 seconds apart,
// which keeps inside the free tier's 5-a-minute and 25-a-day limits and Netlify's 30-second cap.
// Each ticker is priced once a day; once every ticker is done, the accounts are valued.
import { admin, ownerEmails, ownersOf, OWNER_MISSING } from "./lib/shared.js";
import { pricesReady, quote, weekly } from "./lib/prices.js";
import { ACCOUNTS, PRICES, WEEKLY, HISTORY, getKey, setKey, tickersOf, revalue, rebuildAll, historyQueue, historyStale, budgetLeft, useBudget } from "./lib/networth.js";

const PER_RUN = 2, GAP_MS = 13000;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export async function runPrices(db, { now = new Date(), gapMs = GAP_MS } = {}) {
  if (!pricesReady()) { console.log("prices-nightly: ALPHAVANTAGE_API_KEY not set, skipping"); return []; }
  const today = now.toISOString().slice(0, 10);
  const { data: users } = await db.auth.admin.listUsers();
  const out = [];
  // the price key and its daily allowance are the owner's
  if (!ownerEmails().length) { console.log(`prices-nightly: ${OWNER_MISSING}`); return []; }
  for (const u of ownersOf(users?.users)) {
    try {
      const accounts = await getKey(db, u.id, ACCOUNTS, []);
      const prices = await getKey(db, u.id, PRICES, {});
      let left = await budgetLeft(db, u.id, now);
      const due = tickersOf(accounts).filter((t) => String(prices[t]?.at || "").slice(0, 10) !== today).slice(0, Math.min(PER_RUN, left));
      const done = [];
      let limited = false, requests = 0;
      for (let i = 0; i < due.length; i++) {
        if (i) await wait(gapMs);
        const r = await quote(due[i]);
        requests++; await useBudget(db, u.id, { now, exhausted: !!r.rateLimited });
        if (r.rateLimited) { done.push(`${due[i]}: rate limited, will retry next run`); limited = true; break; }
        if (r.price) { prices[due[i]] = { price: r.price, day: r.day, at: now.toISOString() }; done.push(`${due[i]} ${r.price}`); }
        else { prices[due[i]] = { ...(prices[due[i]] || {}), at: now.toISOString(), error: r.error }; done.push(`${due[i]}: ${r.error}`); }   // don't retry a bad ticker all evening
      }
      if (due.length) await setKey(db, u.id, PRICES, prices);
      const quotesLeft = tickersOf(accounts).filter((t) => String(prices[t]?.at || "").slice(0, 10) !== today).length;
      const valued = quotesLeft === 0 ? await revalue(db, u.id) : null;

      // then any history still waiting for weekly prices, with what is left of this run and the day
      const history = [];
      left = await budgetLeft(db, u.id, now);
      const wk = await getKey(db, u.id, WEEKLY, {});
      const queue = limited ? [] : historyQueue(accounts, wk, now).slice(0, Math.min(PER_RUN - requests, left));
      for (let i = 0; i < queue.length; i++) {
        if (requests) await wait(gapMs);
        const w = await weekly(queue[i]);
        requests++; await useBudget(db, u.id, { now, exhausted: !!w.rateLimited });
        if (w.rateLimited) { history.push(`${queue[i]}: rate limited`); break; }
        wk[queue[i]] = w.closes ? { closes: w.closes, at: now.toISOString() } : { ...(w.definitive ? { definitive: true } : {}), error: w.error, triedAt: now.toISOString() };
        history.push(w.closes ? `${queue[i]} ${w.weeks} weeks` : `${queue[i]}: ${w.error}`);
      }
      if (queue.length) await setKey(db, u.id, WEEKLY, wk);
      const hasTxns = (accounts || []).some((a) => (a.transactions || []).length);
      const status = await getKey(db, u.id, HISTORY, null);
      const rebuilt = hasTxns && (history.length || historyStale(accounts, status)) ? await rebuildAll(db, u.id, now) : null;
      out.push({ user: u.email, priced: done, left: quotesLeft, valued, history, rebuilt: rebuilt ? Object.fromEntries(Object.entries(rebuilt).map(([k, v]) => [k, `${v.built}/${v.weeks} weeks`])) : null });
    } catch (e) { console.error("prices-nightly:", u.email, e?.message || e); out.push({ user: u.email, error: String(e.message || e) }); }
  }
  console.log("prices-nightly:", JSON.stringify(out));
  return out;
}

export async function handler() {
  await runPrices(admin());
  return { statusCode: 200 };
}
