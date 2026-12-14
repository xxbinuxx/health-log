/* Daily closing prices from Alpha Vantage's free tier: 25 requests a day, and as little as 5 a
   minute, so callers ask for one or two tickers at a time and pace themselves. A rate-limit
   answer is reported as such, never mistaken for "no such ticker". */
import { env } from "./shared.js";

export const pricesReady = () => !!env("ALPHAVANTAGE_API_KEY");

export async function quote(symbol, { signal } = {}) {
  const url = `https://www.alphavantage.co/query?function=GLOBAL_QUOTE&symbol=${encodeURIComponent(symbol)}&apikey=${encodeURIComponent(env("ALPHAVANTAGE_API_KEY"))}`;
  let r, j;
  try { r = await fetch(url, { signal }); j = await r.json(); }
  catch (e) { return { symbol, error: e.name === "AbortError" ? "timed out" : `could not reach the price service (${e.message})` }; }
  if (j?.Note || j?.Information) {
    const msg = String(j.Note || j.Information);
    return { symbol, rateLimited: /rate|limit|frequency|per day|premium/i.test(msg), error: msg.slice(0, 160) };
  }
  const g = j?.["Global Quote"] || {};
  const price = Number(g["05. price"]);
  const day = g["07. latest trading day"] || null;
  if (!Number.isFinite(price) || price <= 0) return { symbol, error: "no price for this ticker (it may not be covered, or the ticker is wrong)" };
  return { symbol, price, day };
}
