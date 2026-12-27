import * as maplibre from '../vendor/maplibre/maplibre-gl.mjs';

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
  const data = {
    type: 'FeatureCollection',
    features: legs.filter((leg) => leg.path.length > 1).map((leg) => ({
      type: 'Feature',
      properties: { walk: leg.mode === 'WALK' },
      geometry: { type: 'LineString', coordinates: leg.path },
    })),
  };
  if (map.getSource('route')) {
    map.getSource('route').setData(data);
  } else {
    map.addSource('route', { type: 'geojson', data });
    map.addLayer({ id: 'ride', type: 'line', source: 'route', filter: ['!', ['get', 'walk']], paint: { 'line-color': '#1f4fa3', 'line-width': 5 } });
    map.addLayer({ id: 'walk', type: 'line', source: 'route', filter: ['get', 'walk'], paint: { 'line-color': '#17693a', 'line-width': 5, 'line-dasharray': [1, 1] } });
  }
  const bounds = new maplibre.LngLatBounds();
  for (const leg of legs) {
    bounds.extend([leg.from.lon, leg.from.lat]).extend([leg.to.lon, leg.to.lat]);
    for (const point of leg.path) bounds.extend(point);
  }
  map.fitBounds(bounds, { padding: { top: 30, right: 30, bottom: 70, left: 30 }, maxZoom: 16 });
}
