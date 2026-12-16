// Called from the Net worth tab. Deliberately one ticker per call: the free price service allows
// as few as 5 requests a minute, so the browser paces the calls and shows progress, and no single
// call can run into Netlify's time limit. The evening job is prices-nightly.js.
//   ?ticker=VTI   price one ticker and store it
//   ?revalue=1    value the holdings accounts from the stored prices
//   ?weekly=VTI   fetch one ticker's weekly closes, for rebuilding past values from transactions
//   ?rebuild=1    rebuild every account's history from the weekly closes on file (no price request)
import { admin, json, userFromRequest, isOwner, ownerEmails, OWNER_MISSING, NOT_OWNER } from "./lib/shared.js";
import { pricesReady, quote, weekly } from "./lib/prices.js";
import { PRICES, WEEKLY, getKey, setKey, revalue, rebuildAll, budgetLeft, useBudget } from "./lib/networth.js";

export async function handler(event) {
  try {
    const q = event?.queryStringParameters || {};
    const db = admin();
    const user = await userFromRequest(event, db);
    if (!user) return json(401, { error: "Not signed in." });
    if (!isOwner(user)) return json(403, { error: ownerEmails().length ? NOT_OWNER : OWNER_MISSING });
    if (q.revalue === "1") return json(200, { accounts: await revalue(db, user.id) });
    if (q.rebuild === "1") return json(200, { history: await rebuildAll(db, user.id) });
    if (!pricesReady()) return json(503, { error: "Prices are not set up: add ALPHAVANTAGE_API_KEY in Netlify (the key is free), then deploy." });
    if (q.weekly) {
      const ws = String(q.weekly).toUpperCase().trim();
      if (!/^[A-Z][A-Z0-9.\-]{0,9}$/.test(ws)) return json(400, { error: "That doesn't look like a ticker." });
      if ((await budgetLeft(db, user.id)) <= 0) return json(200, { symbol: ws, rateLimited: true, error: "today's free price requests are used up; the evening job carries on" });
      const w = await weekly(ws);
      await useBudget(db, user.id, { exhausted: !!w.rateLimited });
      if (w.closes || w.definitive) {
        const all = await getKey(db, user.id, WEEKLY, {});
        all[ws] = w.closes ? { closes: w.closes, at: new Date().toISOString() } : { definitive: true, error: w.error, triedAt: new Date().toISOString() };
        await setKey(db, user.id, WEEKLY, all);
      }
      const { closes, ...report } = w;
      return json(200, report);
    }
    const sym = String(q.ticker || "").toUpperCase().trim();
    if (!/^[A-Z][A-Z0-9.\-]{0,9}$/.test(sym)) return json(400, { error: "That doesn't look like a ticker." });
    if ((await budgetLeft(db, user.id)) <= 0) return json(200, { symbol: sym, rateLimited: true, error: "today's free price requests are used up" });
    const r = await quote(sym);
    await useBudget(db, user.id, { exhausted: !!r.rateLimited });
    if (r.price) {
      const prices = await getKey(db, user.id, PRICES, {});
      prices[sym] = { price: r.price, day: r.day, at: new Date().toISOString() };
      await setKey(db, user.id, PRICES, prices);
    }
    return json(200, r);
  } catch (e) {
    console.error("prices-sync:", e?.message || e);
    return json(500, { error: String(e.message || e) });
  }
}
