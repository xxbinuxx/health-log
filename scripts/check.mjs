// Checks the repository for the mistakes that have actually broken deploys here, and says
// in plain English what is wrong and where. It reads files and changes nothing.
//
//   node scripts/check.mjs            run it by hand
//   (also runs on every commit through .github/workflows/check.yml)
//
// Everything it flags was a real failure: front-end code pasted into a function, a file in
// the wrong folder, a function that the browser calls but that carries a schedule (Netlify
// cannot invoke those by URL), a package that was never listed.
import fs from "fs";
import path from "path";
import { builtinModules } from "module";
import { fileURLToPath } from "url";

const FRONTEND = (name) => ["react", "react-dom", "recharts", "papaparse", "vite"].includes(name) || name.startsWith("@vitejs/");
const SKIP_DIRS = new Set(["node_modules", "dist", ".git", ".github", "scripts", ".netlify"]);
const CODE = /\.(m?js|jsx)$/;

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(path.join(dir, e.name), out); }
    else if (CODE.test(e.name)) out.push(path.join(dir, e.name));
  }
  return out;
}

/* import specifiers, matched only where a line STARTS with import/export, so a comment or
   a string that merely mentions one is not mistaken for code */
export function importsOf(src) {
  const found = new Set();
  for (const m of src.matchAll(/^[ \t]*(?:import|export)\b[^;'"`]*?\bfrom\s*["']([^"']+)["']/gm)) found.add(m[1]);
  for (const m of src.matchAll(/^[ \t]*import\s*["']([^"']+)["']/gm)) found.add(m[1]);
  return [...found];
}

/* How different two names are, so "gamin-nightly" can be recognised as a misspelling of "garmin-nightly". */
function distance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
const nearest = (name, candidates) => {
  let best = null;
  for (const c of candidates) { const k = distance(name, c); if (k > 0 && k <= 2 && (!best || k < best.k)) best = { name: c, k }; }
  return best?.name || null;
};

/* The names a module exports. `star` means it re-exports everything from somewhere, which cannot
   be checked here, so those modules are skipped rather than guessed at. */
export function exportsOf(src) {
  const names = new Set();
  for (const m of src.matchAll(/^[ \t]*export\s+(?:async\s+)?function\*?\s+(\w+)/gm)) names.add(m[1]);
  for (const m of src.matchAll(/^[ \t]*export\s+class\s+(\w+)/gm)) names.add(m[1]);
  // "export const A = 1, B = 2" exports both: read every name declared on the line, not just the first
  for (const m of src.matchAll(/^[ \t]*export\s+(?:const|let|var)\s+([^\n;]*)/gm)) {
    const decl = m[1];
    const first = decl.match(/^([A-Za-z_$][\w$]*)/); if (first) names.add(first[1]);
    for (const k of decl.matchAll(/,\s*([A-Za-z_$][\w$]*)\s*=/g)) names.add(k[1]);
  }
  for (const m of src.matchAll(/^[ \t]*export\s*\{([^}]*)\}/gm)) for (const part of m[1].split(",")) { const n = part.trim().split(/\s+as\s+/).pop(); if (n) names.add(n); }
  if (/^[ \t]*export\s+default\b/m.test(src)) names.add("default");
  return { names, star: /^[ \t]*export\s*\*/m.test(src) };
}

/* {spec, names:[...]} for each `import { a, b as c } from "x"` */
export function namedImportsOf(src) {
  const out = [];
  for (const m of src.matchAll(/^[ \t]*import\s+(?:[\w$]+\s*,\s*)?\{([^}]*)\}\s*from\s*["']([^"']+)["']/gm)) {
    const names = m[1].split(",").map((x) => x.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0].trim()).filter(Boolean);
    out.push({ spec: m[2], names });
  }
  return out;
}

const packageName = (spec) => (spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : spec.split("/")[0]);
const isBuiltin = (spec) => spec.startsWith("node:") || builtinModules.includes(spec) || builtinModules.includes(spec.split("/")[0]);

function resolveRelative(fromFile, spec) {
  const base = path.resolve(path.dirname(fromFile), spec);
  for (const c of [base, `${base}.js`, `${base}.jsx`, `${base}.mjs`, path.join(base, "index.js"), path.join(base, "index.jsx")]) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}

export function checkProject(root = process.cwd()) {
  const errors = [], warnings = [];
  const rel = (f) => path.relative(root, f).split(path.sep).join("/");
  const fnDir = path.join(root, "netlify", "functions");

  let pkg = {};
  try { pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")); } catch { errors.push("package.json is missing or is not valid JSON."); }
  const declared = new Set([...Object.keys(pkg.dependencies || {}), ...Object.keys(pkg.devDependencies || {})]);

  const all = walk(root);
  const byBase = new Map();
  for (const f of all) { const b = path.basename(f); byBase.set(b, [...(byBase.get(b) || []), f]); }
  const inFunctions = (f) => f.startsWith(fnDir + path.sep);

  for (const file of all) {
    const src = fs.readFileSync(file, "utf8");
    const isFn = inFunctions(file);

    // 1. front-end code has no business in a function
    if (isFn) {
      if (file.endsWith(".jsx")) errors.push(`${rel(file)} is a .jsx file inside netlify/functions. Functions are plain JavaScript; React components belong at the top level, next to App.jsx.`);
      const bad = importsOf(src).filter((s) => !s.startsWith(".") && FRONTEND(packageName(s)));
      if (bad.length) errors.push(`${rel(file)} contains front-end code (it imports "${bad[0]}"). That usually means App.jsx, or another React file, was pasted into it by mistake. Replace it with the real ${path.basename(file)}.`);
    }

    // 2. every relative import must point at a file that exists
    for (const spec of importsOf(src)) {
      if (spec.startsWith(".")) {
        if (!resolveRelative(file, spec)) {
          const want = path.basename(spec).replace(/\.(m?js|jsx)$/, "");
          const near = [...byBase.entries()].filter(([b]) => b.replace(/\.(m?js|jsx)$/, "") === want).flatMap(([, v]) => v).map(rel);
          errors.push(`${rel(file)} imports "${spec}" but that file does not exist.` +
            (near.length ? ` A file called ${want} is at ${near.join(", ")} — it is probably in the wrong folder.` : ""));
        }
      } else if (isFn && !isBuiltin(spec) && !declared.has(packageName(spec))) {
        errors.push(`${rel(file)} imports the package "${packageName(spec)}", which is not listed in package.json.`);
      }
    }

    // 2b. ...and so must each name it asks for. This catches a new file committed next to an OLD copy of
    //     the file it imports from, which builds fine until the moment something calls the missing name.
    for (const { spec, names } of namedImportsOf(src)) {
      if (!spec.startsWith(".")) continue;
      const target = resolveRelative(file, spec);
      if (!target) continue;                                   // already reported above
      const ex = exportsOf(fs.readFileSync(target, "utf8"));
      if (ex.star) continue;
      const missing = names.filter((n) => !ex.names.has(n));
      if (missing.length) errors.push(`${rel(file)} imports ${missing.map((n) => `"${n}"`).join(", ")} from "${spec}", but ${rel(target)} does not export ${missing.length === 1 ? "it" : "them"}. That usually means ${rel(target)} is an older copy: replace it with the latest.`);
    }
  }

  // 3. every top-level function must actually export a handler
  const fnFiles = fs.existsSync(fnDir) ? fs.readdirSync(fnDir).filter((f) => f.endsWith(".js")) : [];
  for (const f of fnFiles) {
    const src = fs.readFileSync(path.join(fnDir, f), "utf8");
    if (!/export\s+(async\s+)?function\s+handler\b|export\s+const\s+handler\b|export\s+default\b/.test(src)) {
      errors.push(`netlify/functions/${f} does not export a handler, so Netlify has nothing to run. Is it the right file?`);
    }
  }

  // owner only: a function that walks every account, or acts for whoever is signed in while using the
  // owner's keys (Garmin, the price feed), must limit itself to OWNER_EMAIL. Otherwise one person's data
  // and keys serve every account that exists, which is how a Garmin pull once copied the owner's
  // health data into strangers' accounts and the morning email went to them.
  for (const f of fs.readdirSync(path.join(root, "netlify/functions")).filter((x) => x.endsWith(".js"))) {
    const src = fs.readFileSync(path.join(root, "netlify/functions", f), "utf8");
    if (/listUsers\(/.test(src) && !/ownersOf\(/.test(src)) errors.push(`netlify/functions/${f} goes through every account (listUsers) without ownersOf(...). Limit it to the owner, or it acts for every account that exists.`);
    if (/userFromRequest\(/.test(src) && /(garmin|prices)\.js"/.test(src) && !/isOwner\(/.test(src)) errors.push(`netlify/functions/${f} uses the owner's Garmin or price key for whoever is signed in. Add an isOwner(user) check.`);
  }
  if (/brief-test/.test(fs.readdirSync(path.join(root, "netlify/functions")).join(" ")) && !/BRIEF_TEST_KEY/.test(fs.readFileSync(path.join(root, "netlify/functions/brief-test.js"), "utf8")))
    errors.push("netlify/functions/brief-test.js has no BRIEF_TEST_KEY check, so anyone with the address can read or send the brief.");

  // 4. scheduled functions cannot be called by URL, so the browser must not call one
  let toml = "";
  try { toml = fs.readFileSync(path.join(root, "netlify.toml"), "utf8"); } catch { errors.push("netlify.toml is missing."); }
  const scheduled = [...toml.matchAll(/\[functions\."([\w-]+)"\]\s*\n\s*schedule\s*=/g)].map((m) => m[1]);
  let app = ""; try { app = fs.readFileSync(path.join(root, "App.jsx"), "utf8"); } catch { errors.push("App.jsx is missing from the top level of the repository."); }
  const called = [...new Set([...app.matchAll(/\/\.netlify\/functions\/([\w-]+)/g)].map((m) => m[1]))];
  const have = new Set(fnFiles.map((f) => f.replace(/\.js$/, "")));
  const mean = (n) => { const m = nearest(n, [...have]); return m ? ` There IS a file called ${m}.js — the name is probably misspelled. Rename it to ${n}.js; until you do it will deploy under the wrong name and nothing will ever run it.` : ""; };
  for (const n of called) {
    if (scheduled.includes(n)) errors.push(`The app calls "${n}" from the browser, but netlify.toml gives it a schedule. Netlify cannot invoke a scheduled function by URL, so every call fails with "the server did not reply". Give the schedule to a separate function.`);
    if (!have.has(n)) errors.push(`The app calls "${n}" but netlify/functions/${n}.js does not exist.${mean(n)}`);
  }
  for (const n of scheduled) if (!have.has(n)) errors.push(`netlify.toml schedules "${n}" but netlify/functions/${n}.js does not exist.${mean(n)}`);

  // 5. the two overnight jobs. A missing schedule block fails silently — the function deploys,
  //    nothing ever calls it, and nothing tells you — so it is an error, not a warning. This is
  //    exactly why the morning email never arrived.
  const WHAT = { "daily-brief": "the 6am email will never be sent", "garmin-nightly": "Garmin will never sync by itself" };
  for (const n of ["daily-brief", "garmin-nightly"]) {
    if (have.has(n) && !scheduled.includes(n)) errors.push(`netlify.toml has no schedule for "${n}", so ${WHAT[n]}. Add [functions."${n}"] with a schedule line.`);
  }

  return { errors, warnings, summary: { files: all.length, functions: fnFiles.length, called: called.length, scheduled: scheduled.length } };
}

// run directly: print and set the exit code
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const root = path.resolve(process.argv[2] || process.cwd());
  const { errors, warnings, summary } = checkProject(root);
  for (const w of warnings) console.log(`  warning  ${w}`);
  if (errors.length) {
    console.log(`\n${errors.length} problem${errors.length === 1 ? "" : "s"} found:\n`);
    errors.forEach((e, i) => console.log(`  ${i + 1}. ${e}\n`));
    process.exit(1);
  }
  console.log(`ok — checked ${summary.files} files, ${summary.functions} functions, ${summary.called} browser-called, ${summary.scheduled} scheduled. Nothing wrong.`);
}
