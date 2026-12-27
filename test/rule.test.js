import test from 'node:test';
import assert from 'node:assert/strict';
import { allowance, search, stretches, walkingMs } from '../src/rule.js';

const MIN = 60_000;
const T0 = Date.parse('2027-01-12T09:00:00Z');
const at = (min) => T0 + min * MIN;
// Places on a line, `km` apart. Home and the station are 1 km apart, as are the terminus and work.
const place = (name, km) => ({ name, lat: 53, lon: -8 + km / 66.9 });
const home = place('Home', 0), station = place('Station', 1);
const terminus = place('Terminus', 200), work = place('Work', 201);
const leg = (mode, from, to, start, end, line = '') =>
  ({ mode, line, headsign: '', from, to, start: at(start), end: at(end), path: [] });
const bus = (s, e) => leg('BUS', home, station, s, e, '1');
const train = (s, e) => leg('RAIL', station, terminus, s, e, 'IC');
const tram = (s, e) => leg('TRAM', terminus, work, s, e, 'Red');
const settings = { walkMin: 15, extraPct: 40 };
const shape = (legs) => legs.map((l) => l.mode).join(' ');

function fake({ routes, onward = [], walks = {} }) {
  const calls = [];
  return {
    calls,
    async plan(from, to, time) {
      calls.push(`plan ${from.name} ${(time - T0) / MIN}`);
      return calls.length === 1 ? routes : onward.filter((legs) => legs[0].from.name === from.name && legs[0].start >= time);
    },
    async walk(from, to, limit) {
      calls.push(`walk ${from.name}>${to.name}`);
      const min = walks[`${from.name}>${to.name}`];
      if (min instanceof Error) throw min;
      return min && min * MIN <= limit ? { ms: min * MIN, path: [] } : null;
    },
  };
}
const run = (provider, over = {}) =>
  search({ from: home, to: work, time: T0, settings, provider, ...over });

test('allowance is the larger of the two settings', () => {
  assert.equal(allowance(5 * MIN, settings), 15 * MIN);
  assert.equal(allowance(20 * MIN, settings), 28 * MIN);
});

test('stretches take in the walks around them', () => {
  const legs = [leg('WALK', home, home, 0, 2), bus(2, 10), leg('WALK', station, station, 10, 12), train(15, 100)];
  assert.deepEqual(stretches(legs), [{ i: 0, j: 3 }, { i: 0, j: 2 }, { i: 2, j: 3 }]);
});

test('Heuston to Trinity: over the limit at 40%, fits at 55%', async () => {
  const a = place('Heuston', 0), b = place('Trinity', 2.5);
  const input = { from: a, to: b };
  const make = () => fake({ routes: [[leg('TRAM', a, b, 5, 30, 'Red')]], walks: { 'Heuston>Trinity': 38 } });
  const over = await run(make(), input);
  assert.deepEqual(over.active.map(shape), ['WALK']);
  assert.deepEqual(over.fallback, [{ kind: 'over', pct: 52 }]);
  const { active, fallback } = await run(make(), { ...input, settings: { walkMin: 15, extraPct: 55 } });
  assert.deepEqual(active.map(shape), ['WALK']);
  assert.equal(fallback, null);
});

test('a short walk is accepted however quick the bus is', async () => {
  const { active } = await run(fake({ routes: [[bus(1, 4)]], walks: { 'Home>Station': 13 } }), { to: station });
  assert.equal(walkingMs(active[0]), 13 * MIN);
});

test('a walk exactly at the limit fits, one just over does not', async () => {
  const at20 = (min) => run(fake({ routes: [[bus(0, 20)]], walks: { 'Home>Station': min } }), { to: station });
  assert.equal((await at20(28)).fallback, null);
  assert.equal((await at20(28.1)).fallback[0].kind, 'over');
});

test('walks at both ends, start only and end only', async () => {
  const provider = fake({
    routes: [[bus(5, 12), train(20, 140), tram(145, 157)]],
    onward: [[train(20, 140), tram(145, 157)]],
    walks: { 'Home>Station': 14, 'Terminus>Work': 14 },
  });
  const { active, incomplete } = await run(provider);
  assert.deepEqual(active.map(shape).sort(), ['BUS RAIL WALK', 'WALK RAIL TRAM', 'WALK RAIL WALK']);
  assert.equal(incomplete, false);
  assert.equal(provider.calls.length, 4); // plan, two walks, one re-plan
  const both = active.find((o) => shape(o) === 'WALK RAIL WALK');
  assert.equal(both[0].start, at(6)); // leaves later instead of waiting at the station
});

test('a missed train is re-planned and the delay is kept', async () => {
  const { active } = await run(fake({
    routes: [[bus(2, 8), train(10, 130), tram(135, 147)]],
    onward: [[train(10, 130), tram(135, 147)], [train(70, 190), tram(195, 207)]],
    walks: { 'Home>Station': 14, 'Terminus>Work': 14 },
  }));
  const both = active.find((o) => shape(o) === 'WALK RAIL WALK');
  assert.equal(both[1].start, at(70));
  assert.equal(both.at(-1).end, at(204));
});

test('walks in a row become one direct walk', async () => {
  const stop = place('Stop', 0.6);
  const provider = fake({
    routes: [[leg('BUS', home, stop, 5, 8, '2'), leg('BUS', stop, station, 8, 14, '3'), train(30, 150)]],
    onward: [[leg('WALK', stop, station, 18, 26), train(30, 150)]],
    walks: { 'Home>Stop': 10, 'Home>Station': 16 },
  });
  const { active } = await run(provider, { to: terminus });
  assert.deepEqual(active.map(shape), ['WALK RAIL']);
  assert.equal(active[0][0].start, at(14));
  assert.equal(active[0][0].end, at(30));
});

test('the option with the most walking is kept when three others arrive earlier', async () => {
  const routes = [1, 2, 3].map((n) => [leg('BUS', home, station, 0, 5, `b${n}`), leg('RAIL', station, terminus, 6, 100 + n, `r${n}`), tram(110 + n, 120 + n)]);
  const { active } = await run(fake({
    routes, onward: [[train(60, 300), tram(301, 311)]], walks: { 'Home>Station': 14, 'Terminus>Work': 13 },
  }));
  assert.equal(active.length, 3);
  assert.equal(shape(active.at(-1)), 'WALK RAIL WALK');
  assert.deepEqual(active, [...active].sort((a, b) => a.at(-1).end - b.at(-1).end));
});

test('the same option from two routes is shown once', async () => {
  const { active } = await run(fake({ routes: [[bus(0, 5)], [bus(10, 15)]], walks: { 'Home>Station': 14 } }), { to: station });
  assert.equal(active.length, 1);
});

test('an option already in the regular list is not repeated', async () => {
  const walked = [leg('WALK', home, station, 0, 14), train(20, 140)];
  const { active } = await run(fake({
    routes: [walked, [bus(5, 12), train(20, 140)]], onward: [[train(20, 140)]], walks: { 'Home>Station': 14 },
  }), { to: terminus });
  assert.deepEqual(active, []);
});

test('a failed lookup keeps the regular routes and says the list may be incomplete', async () => {
  const result = await run(fake({ routes: [[bus(0, 5)]], walks: { 'Home>Station': new Error('429') } }), { to: station });
  assert.equal(result.regular.length, 1);
  assert.deepEqual(result.active, []);
  assert.equal(result.incomplete, true);
});

test('never makes more than 15 requests', async () => {
  const routes = Array.from({ length: 30 }, (_, n) => [leg('BUS', home, place(`Stop${n}`, 0.5 + n / 100), 0, 10 + n, `${n}`)]);
  const provider = fake({ routes });
  assert.equal((await run(provider)).incomplete, true);
  assert.equal(provider.calls.length, 15);
});

test('stops asking once the search has taken too long', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: T0 });
  const provider = fake({ routes: [[bus(0, 5)]], walks: { 'Home>Station': 14 } });
  const plan = provider.plan;
  provider.plan = async (...args) => { t.mock.timers.tick(16_000); return plan(...args); };
  const result = await run(provider, { to: station });
  assert.equal(result.regular.length, 1);
  assert.equal(result.incomplete, true);
  assert.equal(provider.calls.length, 1);
});

// A bus from Home to Work, 10 km away, with stops along the way.
const far = place('Far', 10);
const stopAt = (name, km, min) => ({ ...place(name, km), at: at(min) });
const longBus = (stops) => ({ ...leg('BUS', home, far, 5, 35, '9'), stops });

test('nothing fits: get off early and walk up to the always-walk minutes', async () => {
  const provider = fake({
    routes: [[longBus([stopAt('Five', 5, 20), stopAt('Nine', 9, 30), stopAt('Nearly', 9.8, 33)])]],
    walks: { 'Five>Far': 62, 'Nine>Far': 14, 'Nearly>Far': 3 },
  });
  const { active, fallback } = await run(provider, { to: far });
  assert.deepEqual(fallback, [{ kind: 'early' }]);
  assert.deepEqual(active.map(shape), ['BUS WALK']);
  assert.equal(active[0][0].to.name, 'Nine');
  assert.equal(active[0][0].end, at(30));
  assert.equal(active[0].at(-1).end, at(44));
});

test('with a very low walk setting, getting off early still beats a huge walk', async () => {
  const provider = fake({
    routes: [[longBus([stopAt('Nine', 9, 30)])]], walks: { 'Nine>Far': 14, 'Home>Far': 130 },
  });
  const { active, fallback } = await run(provider, { to: far, settings: { walkMin: 0, extraPct: 0 } });
  assert.deepEqual(fallback, [{ kind: 'early' }]);
  assert.equal(walkingMs(active[0]), 14 * MIN);
});

test('a swap only a little over the limit is shown as well as getting off early', async () => {
  const provider = fake({
    routes: [[longBus([stopAt('Nine', 9, 30)])]], walks: { 'Nine>Far': 14, 'Home>Far': 55 },
  });
  const { active, fallback } = await run(provider, { to: far });
  assert.deepEqual(active.map(shape), ['BUS WALK', 'WALK']);
  assert.deepEqual(fallback, [{ kind: 'early' }, { kind: 'over', pct: 84 }]);
});

test('getting off early replaces the old final walk and must add walking', async () => {
  const end = place('End', 10.2);
  const route = [longBus([stopAt('Nine', 9, 30)]), leg('WALK', far, end, 35, 38)];
  const { active } = await run(fake({ routes: [route], walks: { 'Nine>End': 15 } }), { to: end });
  assert.deepEqual(active.map(shape), ['BUS WALK']);
  assert.equal(walkingMs(active[0]), 15 * MIN);
});

test('no stop suits: the closest swap is offered with its real percentage', async () => {
  const provider = fake({ routes: [[longBus([])]], walks: { 'Home>Far': 130 } });
  const { active, fallback } = await run(provider, { to: far });
  assert.deepEqual(active.map(shape), ['WALK']);
  assert.deepEqual(fallback, [{ kind: 'over', pct: 334 }]);
});

test('no fallback when something already fits', async () => {
  const { fallback } = await run(fake({ routes: [[bus(0, 5)]], walks: { 'Home>Station': 14 } }), { to: station });
  assert.equal(fallback, null);
});

test('no public transport: offers the direct walk, or nothing', async () => {
  const walked = await run(fake({ routes: [], walks: { 'Home>Work': 25 } }));
  assert.deepEqual(walked.active.map(shape), ['WALK']);
  assert.deepEqual((await run(fake({ routes: [] }))).active, []);
});

test('a failed first request is thrown, and cancelling stops the search', async () => {
  await assert.rejects(run({ plan: async () => { throw new Error('down'); } }), /down/);
  const stop = new AbortController();
  const provider = fake({ routes: [[bus(0, 5)]] });
  provider.walk = async () => { stop.abort(); throw new Error('aborted'); };
  await assert.rejects(run(provider, { to: station, signal: stop.signal }), /aborted/);
});
