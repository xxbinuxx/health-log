// Weekday evenings after the US close: prices your holdings and values the accounts. This is the
// only price function with a schedule (Netlify can't call a scheduled function from a browser).
// It runs every 15 minutes for two hours and prices at most two tickers a run, 13 seconds apart,
// which keeps inside the free tier's 5-a-minute and 25-a-day limits and Netlify's 30-second cap.
// Each ticker is priced once a day; once every ticker is done, the accounts are valued.
import { admin } from "./lib/shared.js";
import { pricesReady, quote } from "./lib/prices.js";
import { ACCOUNTS, PRICES, getKey, setKey, tickersOf, revalue } from "./lib/networth.js";

const PER_RUN = 2, GAP_MS = 13000;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export async function runPrices(db, { now = new Date(), gapMs = GAP_MS } = {}) {
  if (!pricesReady()) { console.log("prices-nightly: ALPHAVANTAGE_API_KEY not set, skipping"); return []; }
  const today = now.toISOString().slice(0, 10);
  const { data: users } = await db.auth.admin.listUsers();
  const out = [];
  for (const u of users?.users || []) {
    try {
      const accounts = await getKey(db, u.id, ACCOUNTS, []);
      const prices = await getKey(db, u.id, PRICES, {});
      const due = tickersOf(accounts).filter((t) => String(prices[t]?.at || "").slice(0, 10) !== today).slice(0, PER_RUN);
      const done = [];
      for (let i = 0; i < due.length; i++) {
        if (i) await wait(gapMs);
        const r = await quote(due[i]);
        if (r.rateLimited) { done.push(`${due[i]}: rate limited, will retry next run`); break; }
        if (r.price) { prices[due[i]] = { price: r.price, day: r.day, at: now.toISOString() }; done.push(`${due[i]} ${r.price}`); }
        else { prices[due[i]] = { ...(prices[due[i]] || {}), at: now.toISOString(), error: r.error }; done.push(`${due[i]}: ${r.error}`); }   // don't retry a bad ticker all evening
      }
      if (due.length) await setKey(db, u.id, PRICES, prices);
      const left = tickersOf(accounts).filter((t) => String(prices[t]?.at || "").slice(0, 10) !== today).length;
      const valued = left === 0 ? await revalue(db, u.id) : null;
      out.push({ user: u.email, priced: done, left, valued });
    } catch (e) { console.error("prices-nightly:", u.email, e?.message || e); out.push({ user: u.email, error: String(e.message || e) }); }
  }
  console.log("prices-nightly:", JSON.stringify(out));
  return out;
}

export async function handler() {
  await runPrices(admin());
  return { statusCode: 200 };
}
