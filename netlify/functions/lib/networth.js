/* Shared by the browser-called and the scheduled price functions: what is stored where.
   Prices and priced balances are written only here, on the server. Balances you type or import
   are written only by the browser. Keeping them apart means neither can overwrite the other. */
import { valueHoldings } from "../../../money.js";

export const ACCOUNTS = "hl2:accounts", PRICES = "hl2:prices", PRICED = "hl2:pricedBalances", WEEKLY = "hl2:weekly";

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
