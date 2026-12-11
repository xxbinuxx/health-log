/* What kind of run a run was, from what Strava knows about it. One copy, shared by the browser
   (activities.csv import) and the server (Strava sync), so the two can never disagree.

   Strava's own tag wins when you set one in the app (Race, Long Run, Workout). Otherwise the
   name decides, then the distance. A name only makes a run a race when it reads like one:
   "Brooklyn Half" is a race; "Marathon pace run" and "Half marathon training" are not. */
const TRAINING = /pace|training|tempo|easy|long|workout|shake|recovery|prep|build|warm|cool|interval|repeat|progress|drill|stride|jog|club/;

export function inferRunType(name, distKm, sportType, workoutType) {
  const s = String(name || "").toLowerCase();
  const wt = Number(workoutType);
  if (wt === 1) return "race";
  if (wt === 2) return "long";
  const looksLikeRace = /\brace\b|\bparkrun\b|\bturkey trot\b/.test(s) || (/\b(5k|10k|15k|half|marathon)\b/.test(s) && !TRAINING.test(s));
  if (wt !== 3 && looksLikeRace) return "race";
  if (/interval|repeat|\btrack\b|speed|fartlek|\d+\s*x\s*\d+/.test(s)) return "intervals";
  if (/tempo|threshold|progression/.test(s)) return "tempo";
  // a run at a named target pace is a quality session; "easy pace" is not
  if (wt === 3 || /\b(marathon|race|goal|half|5k|10k)[- ]pace\b|\bmp\b/.test(s)) return "workout";
  if (/long run|\blong\b(?! island)/.test(s)) return "long";
  if (/trail/.test(s) || /trail/i.test(sportType || "")) return "trail";
  if (distKm && distKm >= 16) return "long";
  return "easy";
}
