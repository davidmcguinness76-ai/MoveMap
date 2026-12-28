// The only file that knows about Transitous (MOTIS API).
const BASE = 'https://api.transitous.org/api';

// Transitous refuses bursts with HTTP 429, so requests run strictly one at a time.
let queue = Promise.resolve();

const RETRY_AFTER = 1000;

async function request(url, signal) {
  signal?.throwIfAborted();
  const timeout = AbortSignal.timeout(8000);
  const res = await fetch(url, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  if (!res.ok) throw Object.assign(new Error(`Transitous returned ${res.status}`), { status: res.status });
  return res.json();
}

function get(path, params, signal) {
  const url = `${BASE}/${path}?${new URLSearchParams(params)}`;
  const run = queue.then(async () => {
    try {
      return await request(url, signal);
    } catch (error) {
      // Try once more if refused, dropped or timed out, but not if cancelled or our own mistake.
      const ourMistake = error.status < 500 && error.status !== 429;
      if (signal?.aborted || ourMistake) throw error;
      await new Promise((done) => setTimeout(done, RETRY_AFTER));
      return request(url, signal);
    }
  });
  queue = run.catch(() => {});
  return run;
}

const coords = (place) => `${place.lat},${place.lon}`;

export function decodePolyline(text, precision) {
  const points = [];
  let i = 0, lat = 0, lon = 0;
  const next = () => {
    let shift = 0, value = 0, byte;
    do {
      byte = text.charCodeAt(i++) - 63;
      value |= (byte & 31) << shift;
      shift += 5;
    } while (byte >= 32);
    return value & 1 ? ~(value >> 1) : value >> 1;
  };
  while (i < text.length) {
    lat += next();
    lon += next();
    points.push([lon / 10 ** precision, lat / 10 ** precision]);
  }
  return points;
}

const toPlace = (p) => ({ name: p.name, lat: p.lat, lon: p.lon });

const toLeg = (leg) => ({
  mode: leg.mode,
  line: leg.routeShortName || leg.agencyName || '',
  headsign: leg.headsign || '',
  start: Date.parse(leg.startTime),
  end: Date.parse(leg.endTime),
  from: toPlace(leg.from),
  to: toPlace(leg.to),
  // Places along the way where you can get off.
  stops: (leg.intermediateStops ?? [])
    .filter((s) => s.arrival && !s.cancelled && s.dropoffType !== 'NOT_ALLOWED')
    .map((s) => ({ ...toPlace(s), at: Date.parse(s.arrival) })),
  path: decodePolyline(leg.legGeometry.points, leg.legGeometry.precision),
});

export async function findPlaces(text, signal) {
  const found = await get('v1/geocode', { text, language: 'en' }, signal);
  return found.slice(0, 6).map((p) => ({
    name: p.name,
    area: [p.areas?.find((a) => a.default)?.name, p.country].filter(Boolean).join(', '),
    lat: p.lat,
    lon: p.lon,
  }));
}

// Regular routes, each an array of legs. `time` is in milliseconds.
export async function plan(from, to, time, signal) {
  const data = await get('v5/plan', {
    fromPlace: coords(from), toPlace: coords(to), time: new Date(time).toISOString(),
  }, signal);
  return data.itineraries.map((itinerary) => {
    const legs = itinerary.legs.map(toLeg);
    // The API calls the ends "START" and "END"; use the real places.
    legs[0].from = from;
    legs.at(-1).to = to;
    return legs;
  });
}

// Walking time and path, or null when there is no walk within `limitMs`.
export async function walk(from, to, limitMs, signal) {
  const data = await get('v5/plan', {
    fromPlace: coords(from), toPlace: coords(to), time: new Date().toISOString(),
    transitModes: '', directModes: 'WALK', maxDirectTime: Math.ceil(limitMs / 1000),
  }, signal);
  const best = data.direct[0];
  if (!best) return null;
  return { ms: best.duration * 1000, path: best.legs.flatMap((leg) => toLeg(leg).path) };
}
