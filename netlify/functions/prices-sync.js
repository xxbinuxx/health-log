// Called from the Net worth tab. Deliberately one ticker per call: the free price service allows
// as few as 5 requests a minute, so the browser paces the calls and shows progress, and no single
// call can run into Netlify's time limit. The evening job is prices-nightly.js.
//   ?ticker=VTI   price one ticker and store it
//   ?revalue=1    value the holdings accounts from the stored prices
//   ?weekly=VTI   fetch one ticker's weekly closes, for rebuilding past values from transactions
import { admin, json, userFromRequest } from "./lib/shared.js";
import { pricesReady, quote, weekly } from "./lib/prices.js";
import { PRICES, WEEKLY, getKey, setKey, revalue } from "./lib/networth.js";

export async function handler(event) {
  try {
    const q = event?.queryStringParameters || {};
    const db = admin();
    const user = await userFromRequest(event, db);
    if (!user) return json(401, { error: "Not signed in." });
    if (q.revalue === "1") return json(200, { accounts: await revalue(db, user.id) });
    if (!pricesReady()) return json(503, { error: "Prices are not set up: add ALPHAVANTAGE_API_KEY in Netlify (the key is free), then deploy." });
    if (q.weekly) {
      const ws = String(q.weekly).toUpperCase().trim();
      if (!/^[A-Z][A-Z0-9.\-]{0,9}$/.test(ws)) return json(400, { error: "That doesn't look like a ticker." });
      const w = await weekly(ws);
      if (w.closes) {
        const all = await getKey(db, user.id, WEEKLY, {});
        all[ws] = { closes: w.closes, at: new Date().toISOString() };
        await setKey(db, user.id, WEEKLY, all);
      }
      const { closes, ...report } = w;
      return json(200, report);
    }
    const sym = String(q.ticker || "").toUpperCase().trim();
    if (!/^[A-Z][A-Z0-9.\-]{0,9}$/.test(sym)) return json(400, { error: "That doesn't look like a ticker." });
    const r = await quote(sym);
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
