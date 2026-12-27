import test from 'node:test';
import assert from 'node:assert/strict';
import { kindOf } from '../src/modes.js';

test('every provider mode gets a sensible kind', () => {
  const names = (...modes) => modes.map((m) => kindOf(m).name);
  assert.deepEqual(names('WALK', 'BUS', 'COACH', 'TRAM', 'SUBWAY', 'FERRY'), ['Walk', 'Bus', 'Bus', 'Tram', 'Metro', 'Ferry']);
  assert.deepEqual(new Set(names('RAIL', 'REGIONAL_RAIL', 'HIGHSPEED_RAIL', 'NIGHT_RAIL', 'LONG_DISTANCE', 'SUBURBAN')), new Set(['Train']));
  assert.equal(kindOf('SOMETHING_NEW').name, 'Transport');
});
