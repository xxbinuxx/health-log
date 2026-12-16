// A plain HTTP twin of the scheduled brief, because Netlify will not let you call a
// scheduled function by URL. Visit:
//   /.netlify/functions/brief-test?dry=1   compose it and show the text, send nothing
//   /.netlify/functions/brief-test         actually send one now
//   Both need ?key=<BRIEF_TEST_KEY>: without it this address would show, or send, your brief to anyone.
import { runBrief } from "./daily-brief.js";
import { env, json } from "./lib/shared.js";

export async function handler(event) {
  const q = event?.queryStringParameters || {};
  const want = env("BRIEF_TEST_KEY");
  if (!want) return json(403, { error: "brief-test is switched off. To use it, set BRIEF_TEST_KEY in Netlify to a long random phrase, redeploy, and add ?key=that-phrase to the address." });
  if (q.key !== want) return json(403, { error: "Wrong or missing key." });
  // force is implied: this route exists precisely to bypass the clock
  return runBrief({ ...event, queryStringParameters: { ...q, force: "1" } });
}
