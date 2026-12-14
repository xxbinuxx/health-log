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

/* Weekly closes for one ticker (20+ years in one request), for rebuilding past values. Kept from
   2020 on to stay small. A reply that says the series is premium is reported as such. */
export async function weekly(symbol, { signal } = {}) {
  const url = `https://www.alphavantage.co/query?function=TIME_SERIES_WEEKLY&symbol=${encodeURIComponent(symbol)}&apikey=${encodeURIComponent(env("ALPHAVANTAGE_API_KEY"))}`;
  let j;
  try { j = await (await fetch(url, { signal })).json(); }
  catch (e) { return { symbol, error: `could not reach the price service (${e.message})` }; }
  if (j?.Note || j?.Information) {
    const msg = String(j.Note || j.Information);
    return { symbol, rateLimited: /rate|frequency|per day/i.test(msg) && !/premium/i.test(msg), premium: /premium/i.test(msg), error: msg.slice(0, 200) };
  }
  const series = j?.["Weekly Time Series"];
  // definitive: the service answered and has nothing for this ticker (as opposed to a limit or an outage)
  if (!series) return { symbol, definitive: true, error: j?.["Error Message"] ? "no such ticker at the price service" : "no weekly prices for this ticker" };
  const closes = {};
  for (const [d, v] of Object.entries(series)) if (d >= "2020-01-01") { const c = Number(v["4. close"]); if (Number.isFinite(c)) closes[d] = c; }
  const ds = Object.keys(closes).sort();
  return { symbol, closes, weeks: ds.length, first: ds[0], last: ds[ds.length - 1] };
}
