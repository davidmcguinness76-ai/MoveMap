// How each kind of transport looks, in the list and on the map.
const kinds = {
  walk: { icon: '🚶', name: 'Walk', color: '#17693a' },
  bus: { icon: '🚌', name: 'Bus', color: '#a84300' },
  train: { icon: '🚆', name: 'Train', color: '#1f4fa3' },
  tram: { icon: '🚊', name: 'Tram', color: '#7a2a8c' },
  metro: { icon: '🚇', name: 'Metro', color: '#7a2a8c' },
  ferry: { icon: '⛴️', name: 'Ferry', color: '#0b6b78' },
  other: { icon: '🚏', name: 'Transport', color: '#4d5a53' },
};
const byMode = { WALK: 'walk', BUS: 'bus', COACH: 'bus', TRAM: 'tram', SUBWAY: 'metro', FERRY: 'ferry' };

export const kindOf = (mode) =>
  kinds[byMode[mode] ?? (/RAIL|LONG_DISTANCE|SUBURBAN/.test(mode) ? 'train' : 'other')];
