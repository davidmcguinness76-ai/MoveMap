// Decides when walking is worth it. No network or screen code in here.
const MINUTE = 60_000;
const WALK_METRES_PER_MS = 5000 / (60 * MINUTE); // 5 km/h
const MAX_REQUESTS = 15;
const MAX_SEARCH_MS = 15_000; // no new requests after this, so one slow reply cannot stall a search
const MAX_ACTIVE = 3;
const WALK_ONLY_LIMIT = 4 * 60 * MINUTE;

const isWalk = (leg) => leg.mode === 'WALK';
const arrival = (legs) => legs.at(-1).end;
const byArrival = (a, b) => arrival(a) - arrival(b);
const placeKey = (p) => `${p.lat},${p.lon}`;
const walkLeg = (from, to, start, { ms, path }) =>
  ({ mode: 'WALK', line: '', headsign: '', start, end: start + ms, from, to, path });
const moveTo = (leg, start) => {
  leg.end += start - leg.start;
  leg.start = start;
};
const signature = (legs) =>
  legs.map((l) => [l.mode, l.line, l.from.name, l.to.name].join('|')).join('>');

export const walkingMs = (legs) =>
  legs.filter(isWalk).reduce((sum, l) => sum + l.end - l.start, 0);

export const allowance = (stretchMs, { walkMin, extraPct }) =>
  Math.max(walkMin * MINUTE, Math.round((stretchMs * (100 + extraPct)) / 100));

export function metres(a, b) {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

// Runs of public transport legs plus the walks touching them, from index `first` on.
// Earliest start first, longest first when several start together.
export function stretches(legs, first = 0) {
  const transit = legs.flatMap((leg, i) => (i >= first && !isWalk(leg) ? [i] : []));
  const found = [];
  transit.forEach((a, n) => {
    for (const b of transit.slice(n).reverse()) {
      let i = a, j = b;
      while (i > first && isWalk(legs[i - 1])) i--;
      while (j < legs.length - 1 && isWalk(legs[j + 1])) j++;
      found.push({ i, j });
    }
  });
  return found;
}

function pickActive(options, regular) {
  const seen = new Set(regular.map(signature));
  const unique = options.sort(byArrival).filter((legs) => {
    const key = signature(legs);
    return !seen.has(key) && seen.add(key);
  });
  if (!unique.length) return [];
  const most = unique.reduce((a, b) => (walkingMs(b) > walkingMs(a) ? b : a));
  return [most, ...unique.filter((o) => o !== most).slice(0, MAX_ACTIVE - 1)].sort(byArrival);
}

// provider: { plan(from, to, time, signal), walk(from, to, limitMs, signal) }
// Returns { regular, active, incomplete }. Throws only if the first request fails.
export async function search({ from, to, time, settings, provider, signal }) {
  const began = Date.now();
  const regular = await provider.plan(from, to, time, signal);
  let requests = 1;
  let incomplete = false;
  const walks = new Map();
  const plans = new Map();
  const options = [];

  async function ask(request) {
    if (requests >= MAX_REQUESTS || Date.now() - began > MAX_SEARCH_MS) { incomplete = true; return undefined; }
    requests++;
    try {
      return await request();
    } catch (error) {
      if (signal?.aborted) throw error;
      incomplete = true;
      return undefined;
    }
  }

  async function getWalk(a, b, limit) {
    const key = `${placeKey(a)}>${placeKey(b)}`;
    const known = walks.get(key);
    if (known && (known.walk || known.limit >= limit)) return known.walk;
    const walk = await ask(() => provider.walk(a, b, limit, signal));
    // undefined means the lookup failed: do not try the same one again.
    walks.set(key, { walk: walk ?? null, limit: walk === undefined ? Infinity : limit });
    return walk ?? null;
  }

  async function onward(place, at) {
    const key = `${placeKey(place)}@${at}`;
    if (!plans.has(key)) {
      const routes = (await ask(() => provider.plan(place, to, at, signal))) ?? [];
      plans.set(key, [...routes].sort(byArrival)[0] ?? null);
    }
    return plans.get(key);
  }

  // The route with stretch {i, j} walked instead, or null if that is not worth it.
  // `next` is where the part after the walk begins.
  async function replace(legs, { i, j }) {
    const a = legs[i].from, b = legs[j].to;
    const allowed = allowance(legs[j].end - legs[i].start, settings);
    if (metres(a, b) / WALK_METRES_PER_MS > allowed) return null;
    const walk = await getWalk(a, b, allowed);
    if (!walk || walk.ms > allowed) return null;

    const head = legs.slice(0, i);
    const setOff = head.length ? head.at(-1).end : time;
    const rest = j < legs.length - 1 ? await onward(b, setOff + walk.ms) : [];
    if (!rest) return null;
    const { leg, after } = await joinWalks(head, walkLeg(a, b, setOff, walk), rest);
    // Leave later rather than wait at the first stop.
    if (!head.length && after.length) moveTo(leg, after[0].start - (leg.end - leg.start));
    return { legs: [...head, leg, ...after], next: head.length + 1 };
  }

  // Two or three walks in a row become one direct walk, so nobody detours via a bus stop.
  async function joinWalks(head, leg, rest) {
    const run = [leg];
    if (head.length && isWalk(head.at(-1))) run.unshift(head.pop());
    if (rest.length && isWalk(rest[0])) run.push(rest[0]);
    const after = run.at(-1) === rest[0] ? rest.slice(1) : rest;
    if (run.length === 1) return { leg, after };
    const total = walkingMs(run);
    const direct = await getWalk(run[0].from, run.at(-1).to, total);
    const start = head.length ? head.at(-1).end : time;
    return {
      leg: walkLeg(run[0].from, run.at(-1).to, start, direct ?? { ms: total, path: run.flatMap((l) => l.path) }),
      after,
    };
  }

  // Keep replacing the earliest stretch that fits, saving the route after each step.
  async function follow(legs, first) {
    for (const stretch of stretches(legs, first)) {
      const next = await replace(legs, stretch);
      if (!next) continue;
      options.push(next.legs);
      return follow(next.legs, next.next);
    }
  }

  if (!regular.length) {
    const walk = await getWalk(from, to, WALK_ONLY_LIMIT);
    if (walk) options.push([walkLeg(from, to, time, walk)]);
  }

  const routes = [...regular].sort(byArrival);
  // First the fully walked versions, then the ones that start from a later stretch.
  for (const legs of routes) await follow(legs, 0);
  for (const legs of routes) {
    for (const stretch of stretches(legs)) {
      const next = await replace(legs, stretch);
      if (!next) continue;
      options.push(next.legs);
      await follow(next.legs, next.next);
    }
  }

  return { regular, active: pickActive(options, regular), incomplete };
}
