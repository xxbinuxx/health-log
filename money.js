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
  // E*TRADE puts an account summary above the positions, with the value it calculates itself
  // (cash, options and margin included). That is the account's exact value, so it is kept.
  let accountValue = null, accountLabel = null, summaryRows = 0;
  for (let i = 0; i < (hi < 0 ? lines.length : hi); i++) {
    const c = split(lines[i]).map((x) => x.toLowerCase());
    const k = c.findIndex((x) => /^(net account value|total account value|account value)( \$)?$/.test(x));
    if (k < 0) continue;
    const ka = c.findIndex((x) => x === "account");
    for (let j = i + 1; j < lines.length; j++) {
      const row = split(lines[j]);
      if (row.every((x) => !x)) break;
      const v = num(row[k]);
      if (v == null) break;
      summaryRows++;
      if (summaryRows === 1) { accountValue = v; accountLabel = ka >= 0 ? row[ka] : null; }
    }
    break;
  }
  if (summaryRows > 1) return { error: "This positions file covers more than one account. Download one account at a time from E*TRADE." };
  if (hi < 0) return accountValue != null ? { holdings: [], cash: 0, accountValue, accountLabel, acctNo: acctNoOf(accountLabel) } : { error: "Couldn't find a table with Symbol and Shares (or Quantity) columns in this file." };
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
  if (!holdings.size && !cash && !fixed.length && accountValue == null) return { error: "Found the table but no positions in it." };
  return { holdings: [...[...holdings.values()].map((x) => ({ ...x, shares: Math.round(x.shares * 1e6) / 1e6 })), ...fixed.map((x) => ({ ...x, lastValue: x.fixedValue }))], cash: Math.round(cash * 100) / 100, unpriceable: fixed.length, accountValue, accountLabel, acctNo: acctNoOf(accountLabel) };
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
  }).map((row, _, all) => {
    // complete once every account that has any data has started; before that the total is partial
    const started = ids.filter((id) => all.some((r) => r[id] !== undefined)).length;
    row.complete = row.accounts === started;
    row.totalComplete = row.complete ? row.total : null;
    row.totalPartial = row.complete ? null : row.total;
    return row;
  }).map((row, i, all) => {
    // join the dashed partial line to the solid one where they meet
    if (row.complete && i > 0 && !all[i - 1].complete) row.totalPartial = row.total;
    return row;
  });
}

/* The latest value and its date for each account, and the change over a window. */
export function latest(balances, accountId) {
  const list = (balances || []).filter((b) => b.accountId === accountId).sort((a, b) => (a.date < b.date ? -1 : 1));
  return list[list.length - 1] || null;
}
export function changeOver(rows, days) {
  // Compares like with like: only accounts with a value at both ends count, so an account whose
  // history starts later (E*TRADE from its first import) never shows up as a gain.
  if (!rows.length) return null;
  const end = rows[rows.length - 1];
  const cut = new Date(`${end.date}T12:00:00Z`); cut.setUTCDate(cut.getUTCDate() - days);
  const ck = cut.toISOString().slice(0, 10);
  const start = [...rows].reverse().find((r) => r.date <= ck);
  if (!start) return null;
  const meta = new Set(["date", "total", "accounts", "complete", "totalComplete", "totalPartial"]);
  const ids = Object.keys(end).filter((k) => !meta.has(k));
  const both = ids.filter((id) => start[id] !== undefined && end[id] !== undefined);
  if (!both.length) return null;
  const a = both.reduce((x, id) => x + start[id], 0), b = both.reduce((x, id) => x + end[id], 0);
  return { from: start.date, delta: Math.round((b - a) * 100) / 100, pct: a ? (b - a) / Math.abs(a) : null, excluded: ids.filter((id) => !both.includes(id)) };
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
// the broker's own account value (cash, options and margin included) beats our holdings × close on its day
const RANK = { manual: 3, "broker-value": 2.5, priced: 2, "chase-csv": 1, "positions-file": 1, statement: 1, rebuilt: 1 };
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

/* ------------------------------------------------------------------ */
/* E*TRADE (Morgan Stanley layout) transaction history                 */
/* ------------------------------------------------------------------ */
/* Replaying every transaction from an empty account gives the exact shares and cash held on any
   date; weekly closing prices then turn that into the account's value week by week. Three things
   in E*TRADE's file need care, all seen in a real export:
   - option trades carry the underlying's symbol (SPY, TSLA) with the contract count as quantity,
     so they are kept apart from shares and valued at cost while open
   - a reorganisation delivers shares out under one identifier (a CUSIP) and receives them back
     under the ticker, so the two are treated as the same holding
   - the file runs newest first, so within a day it is reversed before replaying (a same-day buy
     then sell would otherwise look like selling shares not yet owned) */
export function etradeActivity(text) {
  const lines = String(text || "").split(/\r?\n/);
  const split = (line) => { const out = []; let cur = "", q = false; for (const ch of line) { if (ch === '"') q = !q; else if (ch === "," && !q) { out.push(cur); cur = ""; } else cur += ch; } out.push(cur); return out.map((s) => s.trim()); };
  const hi = lines.findIndex((l) => { const c = split(l).map((x) => x.toLowerCase()); return c.includes("activity/trade date") && c.includes("activity type") && c.includes("amount $"); });
  if (hi < 0) return null;
  const h = split(lines[hi]).map((x) => x.toLowerCase());
  const I = { date: h.indexOf("activity/trade date"), type: h.indexOf("activity type"), desc: h.indexOf("description"), sym: h.indexOf("symbol"), qty: h.indexOf("quantity #"), price: h.indexOf("price $"), amt: h.indexOf("amount $") };
  let label = "", from = null, to = null, total = null;
  for (let i = 0; i < hi; i++) {
    const m = lines[i].match(/Account Activity for (.+?) from (\d{4}-\d{2}-\d{2}) to (\d{4}-\d{2}-\d{2})/);
    if (m) { label = m[1].trim(); from = m[2]; to = m[3]; }
    const t = split(lines[i]); if (/^total:?$/i.test(t[0]) && num(t[1]) != null) total = num(t[1]);
  }
  const raw = [];
  for (let i = hi + 1; i < lines.length; i++) {
    const c = split(lines[i]);
    const date = /^\d{2}\/\d{2}\/\d{4}$/.test(c[I.date] || "") ? parseDate(c[I.date]) : null;
    if (!date) continue;
    const sym = (c[I.sym] || "").replace(/^--$/, "");
    const desc = c[I.desc] || "", type = c[I.type] || "";
    raw.push({ date, type, desc, symbol: sym, qty: num(c[I.qty]) || 0, price: num(c[I.price]), amount: num(c[I.amt]) || 0,
      option: /to (open|close)$/i.test(type) || /^(PUT|CALL)\s/.test(desc) });
  }
  // oldest first; within a day, the reverse of the file's order
  const txns = raw.reverse().map((t, i) => ({ ...t, seq: i })).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.seq - b.seq));
  // an id per transaction, so overlapping downloads merge without double counting (identical rows on one day are told apart by their count)
  const seen = new Map();
  for (const t of txns) { const k = `${t.date}|${t.type}|${t.symbol}|${t.qty}|${t.amount}|${t.desc}`; const n = (seen.get(k) || 0) + 1; seen.set(k, n); t.id = `${k}|${n}`; }
  const sum = Math.round(txns.reduce((s, t) => s + t.amount, 0) * 100) / 100;
  return { label, acctNo: acctNoOf(label), from, to, total, sum, ties: total == null ? null : Math.abs(sum - total) < 0.01, txns };
}

/* "Long Equities and ETFs -3157" or "Individual Brokerage -1234" -> "3157" / "1234" */
export const acctNoOf = (label) => (String(label || "").match(/-\s*(\d{3,})\s*$/) || [])[1] || null;

/* Merge a new download into what is already on file (oldest first). */
export function mergeTxns(existing, incoming) {
  const m = new Map((existing || []).map((t) => [t.id, t]));
  let added = 0;
  for (const t of incoming) if (!m.has(t.id)) { m.set(t.id, t); added++; }
  return { txns: [...m.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.seq ?? 0) - (b.seq ?? 0))), added };
}

/* Holdings and cash on any date, replayed from an empty account. */
export function replay(txns) {
  const alias = {};
  for (const t of txns) if (/delivered out/i.test(t.type)) {
    const mate = txns.find((u) => /received in/i.test(u.type) && u.date === t.date && u.symbol && u.symbol !== t.symbol);
    if (mate) alias[t.symbol] = mate.symbol;
  }
  const problems = [];
  const stateAt = (date) => {
    const shares = {}, options = {}; let cash = 0;
    for (const t of txns) {
      if (t.date > date) break;
      cash += t.amount;
      if (!t.qty) continue;
      if (t.option) { const k = t.desc.replace(/\s+/g, " "); const o = options[k] || { qty: 0, cost: 0 }; o.qty += t.qty; o.cost -= t.amount; options[k] = o; continue; }
      const s = alias[t.symbol] || t.symbol;
      shares[s] = (shares[s] || 0) + t.qty;
    }
    for (const k of Object.keys(shares)) if (Math.abs(shares[k]) < 1e-6) delete shares[k]; else shares[k] = Math.round(shares[k] * 1e6) / 1e6;
    for (const k of Object.keys(options)) if (Math.abs(options[k].qty) < 1e-9) delete options[k];
    return { shares, options, cash: Math.round(cash * 100) / 100 };
  };
  // walk once to catch anything that goes below zero, which would mean a transaction is missing
  const run = {};
  for (const t of txns) {
    if (!t.qty || t.option) continue;
    const s = alias[t.symbol] || t.symbol;
    run[s] = (run[s] || 0) + t.qty;
    if (run[s] < -1e-6) problems.push(`${s} went to ${Math.round(run[s] * 1000) / 1000} shares on ${t.date}: an earlier transaction may be missing (download an earlier year too)`);
  }
  const last = txns.length ? txns[txns.length - 1].date : null;
  // only tickers held over at least one Friday need weekly prices (a same-day round trip never does)
  const held = new Set(), heldWeeks = {}, weekSets = [], weekDates = [];
  if (txns.length) {
    const d = new Date(`${txns[0].date}T12:00:00Z`);
    while (d.getUTCDay() !== 5) d.setUTCDate(d.getUTCDate() + 1);
    const stop = new Date(`${last}T12:00:00Z`); stop.setUTCDate(stop.getUTCDate() + 7);
    const st = {}; let k = 0;
    for (; d <= stop; d.setUTCDate(d.getUTCDate() + 7)) {
      const key = d.toISOString().slice(0, 10);
      for (; k < txns.length && txns[k].date <= key; k++) { const t = txns[k]; if (!t.qty || t.option) continue; const s2 = alias[t.symbol] || t.symbol; st[s2] = (st[s2] || 0) + t.qty; }
      const wk = [];
      for (const [s2, q] of Object.entries(st)) if (Math.abs(q) > 1e-6) { held.add(s2); heldWeeks[s2] = (heldWeeks[s2] || 0) + 1; wk.push(s2); }
      weekSets.push(wk); weekDates.push(key);
    }
  }
  const tickers = [...held].filter((s2) => /^[A-Z][A-Z0-9.\-]{0,9}$/.test(s2)).sort();
  return { alias, problems, stateAt, end: last ? stateAt(last) : { shares: {}, options: {}, cash: 0 }, first: txns[0]?.date || null, last, tickers, heldWeeks, weekSets, weekDates };
}

/* The account's value at each weekly close since its first transaction. A week where a holding has
   no price is left out (and named) rather than valued at zero; an option open over a weekend is
   counted at what was paid for it, and flagged. */
export function weeklyHistory(txns, weekly, { until, unpriceable = [] } = {}) {
  const r = replay(txns);
  if (!r.first) return { points: [], skipped: [], r };
  const end = until || r.last;
  let dates = [...new Set(Object.values(weekly || {}).flatMap((w) => Object.keys(w?.closes || {})))].filter((d) => d >= r.first && d <= end).sort();
  if (!dates.length) {                                                       // no weekly prices at all yet: plain Fridays
    const d = new Date(`${r.first}T12:00:00Z`); while (d.getUTCDay() !== 5) d.setUTCDate(d.getUTCDate() + 1);
    for (; d.toISOString().slice(0, 10) <= end; d.setUTCDate(d.getUTCDate() + 7)) dates.push(d.toISOString().slice(0, 10));
  }
  // for a ticker the price service cannot price at all: the nearest trade price in the file
  // (the last one on or before the week, else the first after it), flagged as an approximation
  const fallback = new Set(unpriceable);
  const tradePrices = {};
  for (const t of txns) if (!t.option && t.price > 0 && t.symbol) { const s2 = r.alias[t.symbol] || t.symbol; (tradePrices[s2] ||= []).push([t.date, t.price]); }
  const tradePriceOn = (sym, d) => { const list = tradePrices[sym]; if (!list) return null; const before = list.filter(([x]) => x <= d).pop(); return (before || list[0])[1]; };
  const priceOn = (sym, d) => {
    if (fallback.has(sym)) return tradePriceOn(sym, d);
    const closes = weekly?.[sym]?.closes; if (!closes) return null;
    if (closes[d] != null) return closes[d];
    const back = new Date(`${d}T12:00:00Z`); back.setUTCDate(back.getUTCDate() - 10);
    const ok = Object.keys(closes).filter((x) => x <= d && x >= back.toISOString().slice(0, 10)).sort().pop();   // a holiday-shortened week
    return ok ? closes[ok] : null;
  };
  const points = [], skipped = [];
  for (const d of dates) {
    const s = r.stateAt(d);
    const missing = Object.keys(s.shares).filter((sym) => priceOn(sym, d) == null);
    if (missing.length) { skipped.push({ date: d, missing }); continue; }
    const optCost = Object.values(s.options).reduce((x, o) => x + o.cost, 0);
    const value = Object.entries(s.shares).reduce((x, [sym, q]) => x + q * priceOn(sym, d), 0) + s.cash + optCost;
    const approx = Object.keys(s.shares).filter((sym) => fallback.has(sym));
    points.push({ date: d, value: Math.round(value * 100) / 100, ...(Object.keys(s.options).length ? { options: Object.keys(s.options) } : {}), ...(approx.length ? { approx } : {}) });
  }
  return { points, skipped, r };
}


/* ------------------------------------------------------------------ */
/* Several E*TRADE accounts, and rebuilding each one's history          */
/* ------------------------------------------------------------------ */

/* Was the account empty when the download's coverage starts? Only when the file proves it: the
   coverage begins before the first transaction, the replay never goes negative, and that first
   transaction puts money or shares in (a deposit or transfer). Then the account was worth $0
   from the start of the coverage until it was funded, which is a fact, not a guess. */
export function openedAt(txns, coverFrom) {
  if (!txns?.length || !coverFrom) return null;
  const r = replay(txns);
  const first = txns[0];
  const funding = /deposit|transfer/i.test(first.type) && (first.amount > 0 || first.qty > 0);
  if (r.problems.length || !funding || !(coverFrom < first.date)) return null;
  return coverFrom;
}

/* Which account an E*TRADE file belongs to. By account number first; an account with no number yet
   is claimed if it already holds some of these same transactions, or if it is the empty starting
   E*TRADE account; otherwise a new account is made. */
export function routeEtrade(accounts, file, { balances = [] } = {}) {
  if (!file.acctNo) return { error: "This file doesn't say which E*TRADE account it is for, so import it from that account's own card." };
  const byNo = accounts.find((a) => a.acctNo === file.acctNo);
  if (byNo) return { accountId: byNo.id };
  const ids = new Set((file.txns || []).map((t) => t.id));
  const overlapping = accounts.find((a) => !a.acctNo && (a.transactions || []).some((t) => ids.has(t.id)));
  if (overlapping) return { accountId: overlapping.id, claim: true };
  const isEtrade = (a) => a.id === "etrade" || /e\*?trade/i.test(a.name || "");
  const emptyStarter = accounts.find((a) => !a.acctNo && isEtrade(a) && !(a.transactions || []).length && !(a.holdings || []).length && !balances.some((b) => b.accountId === a.id));
  if (emptyStarter) return { accountId: emptyStarter.id, claim: true };
  if (!(file.txns || []).length) {
    // a positions download has no transactions to match on: if exactly one E*TRADE account has no number
    // yet, it is probably that one, so offer it (asking first); with several, nothing is guessed
    const unnumbered = accounts.filter((a) => !a.acctNo && isEtrade(a));
    if (unnumbered.length === 1) return { accountId: unnumbered[0].id, claim: true, ask: true };
    if (unnumbered.length > 1) return { error: `Several E*TRADE accounts have no account number yet, so this …${file.acctNo} download can't be filed safely. Import it from the right account's card.` };
  }
  return { create: { id: newAccountId(), name: `E*TRADE …${file.acctNo}`, kind: "holdings", group: "investments", holdings: [], cash: 0 } };
}

/* Importing an E*TRADE file onto one particular account's card: fine if the numbers match or the
   account has none yet; refused if it is clearly another account's file. */
export function etradeGuard(account, file) {
  if (!file.acctNo) return { ok: true };
  if (account.acctNo && account.acctNo !== file.acctNo) return { refuse: `This file is for E*TRADE account …${file.acctNo}, but ${account.name} is account …${account.acctNo}. Use "Import an E*TRADE download" at the top of this section: it files each download under its own account, adding one if needed.` };
  if (!account.acctNo && (account.transactions || []).length && file.txns?.length) {
    const ids = new Set(file.txns.map((t) => t.id));
    if (!account.transactions.some((t) => ids.has(t.id))) return { refuse: `${account.name} already holds a different account's transactions, and none of them appear in this file (account …${file.acctNo}). Use "Import an E*TRADE download" at the top of this section to file it under its own account.` };
  }
  return { ok: true, claim: !account.acctNo };
}

/* The tickers an account's history still needs weekly prices for, and those the service cannot price. */
export function historyNeeds(account, weekly) {
  const r = replay(account.transactions || []);
  // prices fetched earlier go stale: if a ticker's last weekly close is more than a week before the end
  // of what the downloads now cover, and it was still held after that, its prices need fetching again
  const coverTo = account.txnCoverTo || r.last;
  const lastClose = (t) => Object.keys(weekly?.[t]?.closes || {}).sort().pop();
  const stale = (t) => {
    const lc = lastClose(t); if (!lc || !coverTo) return false;
    const cut = new Date(`${lc}T12:00:00Z`); cut.setUTCDate(cut.getUTCDate() + 7);
    const after = cut.toISOString().slice(0, 10);
    return r.weekDates.some((d, i) => d > after && d <= coverTo && r.weekSets[i].includes(t));
  };
  const have = r.tickers.filter((t) => weekly?.[t]?.closes && !stale(t));
  const failed = r.tickers.filter((t) => !weekly?.[t]?.closes && weekly?.[t]?.definitive);
  const refresh = r.tickers.filter((t) => weekly?.[t]?.closes && stale(t));
  // The order to fetch in. A week can only be valued once every ticker held that week has prices, so
  // each next ticker is the one that completes the most weeks; on a tie, the one held most recently.
  // If the free daily limit stops a run partway, the history is then as complete as it can be, and it
  // fills in backwards from today.
  const avail = new Set([...have, ...failed]);
  const remaining = r.tickers.filter((t) => !avail.has(t));
  const lastHeld = {};
  r.weekSets.forEach((wk, i) => wk.forEach((t) => { lastHeld[t] = i; }));
  const complete = (set) => r.weekSets.filter((wk) => wk.every((t) => set.has(t))).length;
  const pending = [];
  while (remaining.length) {
    let best = null, bestScore = -1;
    for (const t of remaining) {
      avail.add(t); const score = complete(avail); avail.delete(t);
      if (score > bestScore || (score === bestScore && ((lastHeld[t] ?? -1) > (lastHeld[best] ?? -1) || ((lastHeld[t] ?? -1) === (lastHeld[best] ?? -1) && t < best)))) { best = t; bestScore = score; }
    }
    pending.push(best); avail.add(best); remaining.splice(remaining.indexOf(best), 1);
  }
  return { tickers: r.tickers, have, failed, pending, refresh, heldWeeks: r.heldWeeks };
}

/* One account's rebuilt history and a plain status for it. Weeks needing a ticker still waiting for
   prices are left for later rather than valued wrongly; a ticker the service cannot price at all is
   valued at your own trade prices and those weeks are marked approximate. */
export function rebuildAccount(account, weekly) {
  const txns = account.transactions || [];
  const need = historyNeeds(account, weekly);
  // up to the end of what the downloads cover (after that, trades you haven't downloaded yet are unknown)
  const h = weeklyHistory(txns, weekly, { unpriceable: need.failed, until: account.txnCoverTo || undefined });
  const opened = openedAt(txns, account.txnCoverFrom);
  const points = h.points.map((p) => ({ date: p.date, accountId: account.id, value: p.value, source: "rebuilt", estimated: true, ...(p.approx ? { approx: p.approx } : {}) }));
  if (opened && !points.some((p) => p.date <= opened)) points.unshift({ date: opened, accountId: account.id, value: 0, source: "rebuilt", opening: true });
  const weeks = h.points.length + h.skipped.length;
  return {
    points,
    status: {
      weeks, built: h.points.length, waiting: h.skipped.length,
      from: h.points[0]?.date || null, to: h.points[h.points.length - 1]?.date || null,
      pending: need.pending, failed: need.failed, tickers: need.tickers.length,
      approxWeeks: h.points.filter((p) => p.approx).length, opened,
      problems: h.r.problems,
      builtFrom: { txns: txns.length, coverTo: account.txnCoverTo || null },
    },
  };
}
