import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodePolyline, findPlaces, plan, walk } from '../src/transitous.js';

const saved = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url)));
const heuston = { name: 'Heuston', lat: 53.3464, lon: -6.2922 };
const trinity = { name: 'Trinity', lat: 53.3438, lon: -6.2546 };
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });

test('decodes a polyline into lon, lat pairs', () => {
  assert.deepEqual(decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@', 5),
    [[-120.2, 38.5], [-120.95, 40.7], [-126.453, 43.252]]);
});

test('plan returns legs with real place names and times', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => reply(saved('heuston-transit')));
  const [legs] = await plan(heuston, trinity, Date.parse('2027-01-12T09:00:00Z'));
  assert.deepEqual(legs.map((l) => l.mode), ['WALK', 'TRAM', 'WALK']);
  assert.equal(legs[0].from.name, 'Heuston');
  assert.equal(legs[2].to.name, 'Trinity');
  assert.equal(legs[1].line, 'Red');
  assert.equal(legs[2].end - legs[0].start, 26 * 60_000);
  assert.ok(Math.abs(legs[1].path[0][1] - 53.346) < 0.01);
});

test('plan keeps only stops where you can get off', async (t) => {
  const data = saved('heuston-transit');
  const stop = { name: 'Museum', lat: 53.348, lon: -6.286, arrival: '2027-01-12T09:06:00Z' };
  data.itineraries[0].legs[1].intermediateStops = [stop, { ...stop, dropoffType: 'NOT_ALLOWED' }, { ...stop, cancelled: true }];
  t.mock.method(globalThis, 'fetch', async () => reply(data));
  const [legs] = await plan(heuston, trinity, 0);
  assert.deepEqual(legs[1].stops, [{ name: 'Museum', lat: 53.348, lon: -6.286, at: Date.parse(stop.arrival) }]);
  assert.deepEqual(legs[0].stops, []);
});

test('walk returns its duration, or null when nothing is in range', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => reply(saved('heuston-walk')));
  assert.equal((await walk(heuston, trinity, 45 * 60_000)).ms, 2305_000);
  assert.match(String(fetch.mock.calls[0].arguments[0]), /maxDirectTime=2700/);
  fetch.mock.mockImplementation(async () => reply({ direct: [], itineraries: [] }));
  assert.equal(await walk(heuston, trinity, 60_000), null);
});

test('findPlaces labels results with area and country', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => reply([
    { name: 'Dublin Heuston', lat: 53.3, lon: -6.2, country: 'IE', areas: [{ name: 'Ireland' }, { name: 'Dublin', default: true }] },
  ]));
  assert.deepEqual(await findPlaces('heuston'), [{ name: 'Dublin Heuston', area: 'Dublin, IE', lat: 53.3, lon: -6.2 }]);
});

test('a refused or dropped request is tried once more, a bad one is not', async (t) => {
  let replies;
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    const next = replies.shift();
    if (next instanceof Error) throw next;
    return next;
  });
  replies = [reply({}, 429), reply([])];
  assert.deepEqual(await findPlaces('a'), []);
  replies = [new TypeError('network'), reply([])];
  assert.deepEqual(await findPlaces('a'), []);
  replies = [reply({}, 503), reply({}, 503), reply([])];
  await assert.rejects(findPlaces('a'), /503/);
  assert.equal(fetch.mock.callCount(), 6);
  replies = [reply({}, 400), reply([])];
  await assert.rejects(findPlaces('a'), /400/);
  assert.equal(fetch.mock.callCount(), 7);
});

test('a cancelled request is not tried again', async (t) => {
  const stop = new AbortController();
  const fetch = t.mock.method(globalThis, 'fetch', async () => { stop.abort(); throw new Error('aborted'); });
  await assert.rejects(findPlaces('a', stop.signal));
  assert.equal(fetch.mock.callCount(), 1);
});

test('requests never overlap, and a failure does not block the next one', async (t) => {
  let running = 0, most = 0, calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    most = Math.max(most, ++running);
    await new Promise((done) => setTimeout(done, 5));
    running--;
    return ++calls === 1 ? reply({}, 400) : reply([]);
  });
  const results = await Promise.allSettled([findPlaces('a'), findPlaces('b'), findPlaces('c')]);
  assert.deepEqual(results.map((r) => r.status), ['rejected', 'fulfilled', 'fulfilled']);
  assert.equal(most, 1);
});
