/* Net worth over time: Chase cash, E*TRADE and Vanguard, with no paid service.

   Every number on the tab is a dated balance for one account:
   - from a Chase activity download, whose Balance column gives the balance after each transaction
   - from your holdings priced at the day's close (a free price feed, weekday evenings)
   - or typed in by you, for example a statement balance
   Between two dated balances an account is assumed unchanged, which is how the chart can add
   accounts up on days when only one of them has a new number. */

const num = (v) => {
  if (v == null) return null;
  const s = String(v).replace(/[$,\s]/g, "").replace(/^\((.*)\)$/, "-$1");
  if (s === "" || s === "-" || s === "--") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};
const toKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const parseDate = (v) => {
  const s = String(v || "").trim();
  let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (m) { const y = Number(m[3]) < 100 ? 2000 + Number(m[3]) : Number(m[3]); return toKey(new Date(y, Number(m[1]) - 1, Number(m[2]))); }
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
};
const col = (headers, names) => headers.find((h) => names.some((n) => String(h).trim().toLowerCase() === n)) ?? null;

export const newAccountId = () => `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/* Where you start: the three accounts you named. Rename, add or remove freely. */
export const DEFAULT_ACCOUNTS = [
  { id: "chase", name: "Chase", kind: "balance", group: "cash" },
  { id: "etrade", name: "E*TRADE", kind: "holdings", group: "investments", holdings: [], cash: 0 },
  { id: "vanguard", name: "Vanguard", kind: "holdings", group: "retirement", holdings: [], cash: 0 },
];

/* A Chase checking or savings download: Details, Posting Date, Description, Amount, Type, Balance.
   Each row's Balance is the balance after that transaction. The day's closing balance is the one
   after its last transaction; Chase lists newest first, but rather than trust that, the order is
   worked out from the numbers themselves (each balance is the previous one plus the amount). */
export function chaseBalances(rows, headers) {
  const cDate = col(headers, ["posting date", "date", "transaction date"]);
  const cBal = col(headers, ["balance"]);
  const cAmt = col(headers, ["amount"]);
  if (!cDate || !cBal) return { error: "This file has no Balance column. Download checking or savings activity from chase.com (credit card files have no balance)." };
  const list = rows.map((r) => ({ date: parseDate(r[cDate]), bal: num(r[cBal]), amt: cAmt ? num(r[cAmt]) : null })).filter((x) => x.date && x.bal != null);
  if (!list.length) return { error: "No dated balances found in this file." };
  // which way does the file run? count how often balance[i] = balance[i+1] + amount[i] (newest first) against the reverse
  let newestFirst = 0, oldestFirst = 0;
  for (let i = 0; i + 1 < list.length; i++) {
    const a = list[i], b = list[i + 1];
    if (a.amt != null && Math.abs(a.bal - (b.bal + a.amt)) < 0.01) newestFirst++;
    if (b.amt != null && Math.abs(b.bal - (a.bal + b.amt)) < 0.01) oldestFirst++;
  }
  const ordered = oldestFirst > newestFirst ? list : list.slice().reverse();          // now oldest first
  const byDate = new Map();
  for (const x of ordered) byDate.set(x.date, x.bal);                                 // the last one each day wins: the closing balance
  return { balances: [...byDate].map(([date, value]) => ({ date, value: Math.round(value * 100) / 100 })), order: oldestFirst > newestFirst ? "oldest first" : "newest first", rows: list.length };
}

/* A positions download from E*TRADE or Vanguard. The layouts differ and both put extra lines above
   and below the table, so this finds the header row itself: a row with a Symbol column and a
   shares or quantity column. Cash and money-market lines are added to cash, not holdings. */
export function positionsFrom(text) {
  const lines = String(text || "").split(/\r?\n/);
  const split = (line) => {
    const out = []; let cur = "", q = false;
    for (const ch of line) { if (ch === '"') q = !q; else if (ch === "," && !q) { out.push(cur); cur = ""; } else cur += ch; }
    out.push(cur); return out.map((s) => s.trim());
  };
  let hi = -1, h = null;
  for (let i = 0; i < lines.length; i++) {
    const cells = split(lines[i]).map((c) => c.toLowerCase());
    if (cells.includes("symbol") && cells.some((c) => /^(shares|quantity|qty( #)?)$/.test(c))) { hi = i; h = cells; break; }
  }
  if (hi < 0) return { error: "Couldn't find a table with Symbol and Shares (or Quantity) columns in this file." };
  const iSym = h.indexOf("symbol");
  const iQty = h.findIndex((c) => /^(shares|quantity|qty( #)?)$/.test(c));
  const iVal = h.findIndex((c) => /^(total value|market value|value( \$)?|current value)$/.test(c));
  const iName = h.findIndex((c) => /^(investment name|description|name)$/.test(c));
  const holdings = new Map(); let cash = 0; const fixed = [];
  for (let i = hi + 1; i < lines.length; i++) {
    const cells = split(lines[i]);
    // the table ends at a blank line, or where another table's header starts (Vanguard puts transactions below)
    if (cells.every((c) => !c)) { if (holdings.size || fixed.length || cash) break; else continue; }
    if (cells.map((c) => c.toLowerCase()).includes("symbol")) break;
    const sym = String(cells[iSym] || "").toUpperCase().replace(/\s+/g, "");
    const qty = num(cells[iQty]);
    const val = iVal >= 0 ? num(cells[iVal]) : null;
    const name = iName >= 0 ? cells[iName] : "";
    if (/TOTAL/.test(sym) || /^total/i.test(name)) continue;                          // a totals line repeats what is above it
    if (sym === "CASH" || /money market|settlement fund|^cash\b/i.test(name)) { cash += val ?? qty ?? 0; continue; }
    if (!sym) {
      // a fund with no ticker, common in workplace 401(k)s: no free service can price it, so it is
      // kept at the value in this file until the next import
      if (val != null) fixed.push({ ticker: "", name: name || "Fund with no ticker", shares: qty ?? 0, fixedValue: val });
      continue;
    }
    if (!/^[A-Z][A-Z0-9.\-]{0,9}$/.test(sym) || qty == null) continue;
    const cur = holdings.get(sym) || { ticker: sym, shares: 0, name, lastValue: 0 };
    cur.shares += qty; cur.lastValue += val ?? 0;
    holdings.set(sym, cur);
  }
  if (!holdings.size && !cash && !fixed.length) return { error: "Found the table but no positions in it." };
  return { holdings: [...[...holdings.values()].map((x) => ({ ...x, shares: Math.round(x.shares * 1e6) / 1e6 })), ...fixed.map((x) => ({ ...x, lastValue: x.fixedValue }))], cash: Math.round(cash * 100) / 100, unpriceable: fixed.length };
}

/* What a holdings account is worth at a set of prices. A ticker with no price is reported, not
   silently counted as zero. */
export function valueHoldings(account, prices) {
  let total = Number(account.cash) || 0;
  const missing = [];
  for (const h of account.holdings || []) {
    if (!h.ticker && h.fixedValue != null) { total += Number(h.fixedValue) || 0; continue; }   // no public price: its last file value
    const p = prices?.[h.ticker];
    if (p == null) { missing.push(h.ticker); continue; }
    total += p * (Number(h.shares) || 0);
  }
  return { value: Math.round(total * 100) / 100, missing };
}

/* Merge new dated balances into the store: one value per account per day, and a value you typed
   is never replaced by an import or a priced snapshot for the same day. */
export function mergeBalances(existing, incoming) {
  const key = (b) => `${b.accountId}|${b.date}`;
  const m = new Map((existing || []).map((b) => [key(b), b]));
  let added = 0, kept = 0;
  for (const b of incoming) {
    const cur = m.get(key(b));
    if (cur && cur.source === "manual" && b.source !== "manual") { kept++; continue; }
    if (!cur) added++;
    m.set(key(b), b);
  }
  return { balances: [...m.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)), added, kept };
}

/* The chart's rows: every date any account changed, each account carried forward from its last
   known value, and a total. Before an account's first value it is left out rather than counted as
   zero, and the total says how many accounts it includes. */
export function series(balances, accounts) {
  const ids = accounts.map((a) => a.id);
  const byAcc = new Map(ids.map((id) => [id, []]));
  for (const b of balances || []) if (byAcc.has(b.accountId)) byAcc.get(b.accountId).push(b);
  for (const list of byAcc.values()) list.sort((a, b) => (a.date < b.date ? -1 : 1));
  const dates = [...new Set((balances || []).filter((b) => byAcc.has(b.accountId)).map((b) => b.date))].sort();
  const idx = new Map(ids.map((id) => [id, 0]));
  const last = new Map();
  return dates.map((date) => {
    const row = { date };
    let total = 0, n = 0;
    for (const id of ids) {
      const list = byAcc.get(id);
      let i = idx.get(id);
      while (i < list.length && list[i].date <= date) { last.set(id, list[i].value); i++; }
      idx.set(id, i);
      if (last.has(id)) { row[id] = last.get(id); total += last.get(id); n++; }
    }
    row.total = Math.round(total * 100) / 100; row.accounts = n;
    return row;
  });
}

/* The latest value and its date for each account, and the change over a window. */
export function latest(balances, accountId) {
  const list = (balances || []).filter((b) => b.accountId === accountId).sort((a, b) => (a.date < b.date ? -1 : 1));
  return list[list.length - 1] || null;
}
export function changeOver(rows, days, key = "total") {
  if (!rows.length) return null;
  const end = rows[rows.length - 1];
  const cut = new Date(`${end.date}T12:00:00Z`); cut.setUTCDate(cut.getUTCDate() - days);
  const ck = cut.toISOString().slice(0, 10);
  const start = [...rows].reverse().find((r) => r.date <= ck);
  if (!start || start[key] == null || end[key] == null) return null;
  return { from: start.date, delta: Math.round((end[key] - start[key]) * 100) / 100, pct: start[key] ? (end[key] - start[key]) / Math.abs(start[key]) : null };
}

/* A positions file shows prices from the last close (or the trading day so far), so on a weekend
   it is dated to Friday rather than "today", where it would outrank Friday's real pricing. */
export function tradingDay(key) {
  const d = new Date(`${key}T12:00:00Z`), w = d.getUTCDay();
  if (w === 6) d.setUTCDate(d.getUTCDate() - 1);
  if (w === 0) d.setUTCDate(d.getUTCDate() - 2);
  return d.toISOString().slice(0, 10);
}

/* What the tab shows for each account and day, when more than one source has a value:
   what you typed, then the evening's priced snapshot, then an imported file. */
const RANK = { manual: 3, priced: 2, "chase-csv": 1, "positions-file": 1, statement: 1 };
export function combine(priced, own) {
  const m = new Map();
  for (const b of [...(priced || []), ...(own || [])]) {
    const k = `${b.accountId}|${b.date}`, cur = m.get(k);
    if (!cur || (RANK[b.source] ?? 0) >= (RANK[cur.source] ?? 0)) m.set(k, b);
  }
  return [...m.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/* A 401(k) "Participant Statement Report" download: a summary, then a ledger with one row per
   transaction per fund, each carrying the fund's total shares and market value afterwards. That
   ledger lets the account's past be rebuilt, not just today's value:
   - shares are exact on every date (they only change at a transaction)
   - a fund's price is known on the days it has a row, and in between it is interpolated
   - the first and last dates, where every fund has a row, are exact
   The Market Value column is used rather than shares × Market Price, because the printed price is
   rounded to the cent and would be off by a few dollars. */
export function participantStatement(text) {
  const lines = String(text || "").split(/\r?\n/);
  const split = (line) => { const out = []; let cur = "", q = false; for (const ch of line) { if (ch === '"') q = !q; else if (ch === "," && !q) { out.push(cur); cur = ""; } else cur += ch; } out.push(cur); return out.map((s) => s.trim()); };
  const hi = lines.findIndex((l) => { const c = split(l).map((x) => x.toLowerCase()); return c.includes("fund name") && c.includes("total shares") && c.includes("market value"); });
  if (hi < 0) return null;                                                  // not this kind of file
  const h = split(lines[hi]).map((x) => x.toLowerCase());
  const I = { fund: h.indexOf("fund name"), date: h.indexOf("transaction date"), type: h.indexOf("type"), shares: h.indexOf("total shares"), mv: h.indexOf("market value") };

  // the summary: ending date, ending balance and vested balance
  let ending = null;
  for (let i = 0; i < hi; i++) {
    const c = split(lines[i]);
    const iEnd = c.findIndex((x) => /^ending balance as of/i.test(x)), iVest = c.findIndex((x) => /^total vested balance$/i.test(x));
    if (iEnd >= 0 && iVest >= 0 && lines[i + 1]) {
      const v = split(lines[i + 1]);
      ending = { date: parseDate(c[iEnd].replace(/^ending balance as of/i, "").trim()), total: num(v[iEnd]), vested: num(v[iVest]) };
      break;
    }
  }

  // the ledger: per fund, the shares and value after the last transaction of each day
  const funds = new Map();
  for (let i = hi + 1; i < lines.length; i++) {
    const c = split(lines[i]);
    if (c.every((x) => !x)) continue;
    const date = parseDate(c[I.date]), shares = num(c[I.shares]), mv = num(c[I.mv]);
    if (!c[I.fund] || !date || shares == null || mv == null) continue;
    if (!funds.has(c[I.fund])) funds.set(c[I.fund], new Map());
    funds.get(c[I.fund]).set(date, { date, shares, mv });                  // a later row the same day replaces an earlier one
  }
  if (!funds.size) return { error: "Found the ledger but no rows in it." };
  const series = [...funds].map(([name, m]) => ({ name, obs: [...m.values()].sort((a, b) => (a.date < b.date ? -1 : 1)) }));
  const days = (a, b) => (Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 864e5;

  // a fund's value on a date: exact shares, price exact on its own dates and interpolated between them
  const valueAt = (obs, d) => {
    let k = -1;
    for (let j = 0; j < obs.length && obs[j].date <= d; j++) k = j;
    if (k < 0) return 0;
    const shares = obs[k].shares;
    if (!shares) return 0;
    if (obs[k].date === d) return obs[k].mv;
    const priced = obs.filter((o) => o.shares > 0);
    const prev = [...priced].reverse().find((o) => o.date <= d), next = priced.find((o) => o.date >= d);
    const p = (o) => o.mv / o.shares;
    const price = prev && next ? p(prev) + (p(next) - p(prev)) * (days(prev.date, d) / Math.max(1, days(prev.date, next.date))) : p(prev || next);
    return shares * price;
  };
  const dates = [...new Set(series.flatMap((f) => f.obs.map((o) => o.date)))].sort();
  const points = dates.map((date) => {
    const exact = series.every((f) => f.obs.some((o) => o.date === date) || valueAt(f.obs, date) === 0);
    return { date, value: Math.round(series.reduce((s, f) => s + valueAt(f.obs, date), 0) * 100) / 100, exact };
  });
  return { points, ending, funds: series.map((f) => ({ name: f.name, rows: f.obs.length, value: Math.round(valueAt(f.obs, dates[dates.length - 1]) * 100) / 100 })).filter((f) => f.value), valueAt: (name, d) => valueAt(series.find((f) => f.name === name).obs, d), series };
}
