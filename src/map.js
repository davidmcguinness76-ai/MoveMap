import * as maplibre from '../vendor/maplibre/maplibre-gl.mjs';
import { kindOf } from './modes.js';

const map = new maplibre.Map({
  container: 'map',
  style: 'https://tiles.openfreemap.org/styles/liberty',
  center: [-5.5, 53.3],
  zoom: 5,
});
const ready = new Promise((done) => map.once('load', done));
let latest = null;

export async function showRoute(legs) {
  latest = legs;
  await ready;
  if (latest !== legs) return; // another route was chosen while the map loaded
  const feature = (type, coordinates, properties) => ({ type: 'Feature', properties, geometry: { type, coordinates } });
  const data = {
    type: 'FeatureCollection',
    features: [
      ...legs.filter((leg) => leg.path.length > 1).map((leg) =>
        feature('LineString', leg.path, { walk: leg.mode === 'WALK', color: kindOf(leg.mode).color })),
      // A dot where each segment starts, and one at the end.
      ...legs.map((leg) => feature('Point', [leg.from.lon, leg.from.lat], { color: kindOf(leg.mode).color })),
      feature('Point', [legs.at(-1).to.lon, legs.at(-1).to.lat], { color: '#18211c' }),
    ],
  };
  if (map.getSource('route')) {
    map.getSource('route').setData(data);
  } else {
    const line = (id, filter, paint) => map.addLayer({
      id, type: 'line', source: 'route', filter: ['all', ['==', ['geometry-type'], 'LineString'], filter],
      layout: { 'line-join': 'round' }, paint,
    });
    map.addSource('route', { type: 'geojson', data });
    line('outline', true, { 'line-color': '#fff', 'line-width': 9 });
    line('ride', ['!', ['get', 'walk']], { 'line-color': ['get', 'color'], 'line-width': 5 });
    line('walk', ['get', 'walk'], { 'line-color': ['get', 'color'], 'line-width': 5, 'line-dasharray': [1, 0.6] });
    map.addLayer({
      id: 'stops', type: 'circle', source: 'route', filter: ['==', ['geometry-type'], 'Point'],
      paint: { 'circle-radius': 6, 'circle-color': '#fff', 'circle-stroke-width': 3, 'circle-stroke-color': ['get', 'color'] },
    });
  }
  const bounds = new maplibre.LngLatBounds();
  for (const leg of legs) {
    bounds.extend([leg.from.lon, leg.from.lat]).extend([leg.to.lon, leg.to.lat]);
    for (const point of leg.path) bounds.extend(point);
  }
  map.fitBounds(bounds, { padding: { top: 30, right: 30, bottom: 70, left: 30 }, maxZoom: 16 });
}
