import * as provider from './transitous.js';
import { search, walkingMs } from './rule.js';
import { kindOf } from './modes.js';

const $ = (id) => document.getElementById(id);
const MINUTE = 60_000;
const minutes = (ms) => Math.round(ms / MINUTE);
const duration = (ms) => {
  const min = minutes(ms), hours = Math.floor(min / 60);
  return [hours && `${hours} h`, (min % 60 || !hours) && `${min % 60} min`].filter(Boolean).join(' ');
};
const clock = (ms) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

// Provider text only ever reaches the page through here, as text and never as HTML.
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

// The app still plans routes if the map cannot load (for example, no WebGL).
const mapReady = import('./map.js').catch((error) => {
  console.error(error);
  $('map').textContent = 'The map could not be loaded.';
  return null;
});

// --- Settings, saved on this device ---
const defaults = { walkMin: 15, extraPct: 40 };
let saved = {};
try { saved = JSON.parse(localStorage.getItem('settings')) ?? {}; } catch { /* blocked or corrupt: use defaults */ }
for (const id of Object.keys(defaults)) $(id).value = saved[id] ?? defaults[id];

function readSettings() {
  const settings = { walkMin: $('walkMin').valueAsNumber, extraPct: $('extraPct').valueAsNumber };
  try { localStorage.setItem('settings', JSON.stringify(settings)); } catch { /* not saved */ }
  return settings;
}

// --- Place search ---
const chosen = {};

function setUpPlaceSearch(id) {
  const input = $(id), list = $(`${id}-places`);
  let timer, request, turn = 0;

  function choose(place) {
    chosen[id] = place;
    input.value = place.name;
    input.setCustomValidity('');
    list.replaceChildren();
  }
  // Forget the last choice and anything still being looked up.
  function clear() {
    turn++;
    chosen[id] = null;
    input.setCustomValidity('Choose a place from the list');
    clearTimeout(timer);
    request?.abort();
    list.replaceChildren();
  }

  $(`${id}-here`).addEventListener('click', () => {
    clear();
    input.value = '';
    const mine = turn;
    const say = (text) => { if (mine === turn) list.replaceChildren(el('li', {}, text)); };
    if (!navigator.geolocation) return say('This browser cannot share your location.');
    say('Finding your location...');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (mine === turn) choose({ name: 'Current location', lat: +coords.latitude.toFixed(5), lon: +coords.longitude.toFixed(5) });
      },
      (error) => say(error.code === error.PERMISSION_DENIED
        ? 'Location is blocked. Allow it for this site in your browser settings, or type a place.'
        : 'Your location could not be found. Try again, or type a place.'),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    );
  });

  input.addEventListener('input', () => {
    clear();
    const text = input.value.trim();
    if (text.length < 3) return;
    timer = setTimeout(async () => {
      request = new AbortController();
      const { signal } = request;
      try {
        const places = await provider.findPlaces(text, signal);
        if (signal.aborted) return;
        list.replaceChildren(...places.map((place) => {
          const button = el('button', { type: 'button' }, `${place.name} (${place.area})`);
          button.addEventListener('click', () => {
            choose(place);
            input.focus();
          });
          return el('li', {}, button);
        }));
        if (!places.length) list.append(el('li', {}, 'No places found'));
      } catch {
        if (!signal.aborted) list.replaceChildren(el('li', {}, 'Place search is not available. Type again to retry.'));
      }
    }, 400);
  });
}
setUpPlaceSearch('from');
setUpPlaceSearch('to');

// --- Results ---
// Compares the clock times shown, so the numbers on screen always add up.
function difference(end, fastest) {
  const min = Math.floor(end / MINUTE) - Math.floor(fastest / MINUTE);
  if (min === 0) return 'same arrival time';
  return min > 0 ? `+${min} min` : `${-min} min earlier`;
}

const icon = (kind) => el('span', { className: 'icon', ariaHidden: 'true' }, kind.icon);

function row(time, kind, ...text) {
  const item = el('li', {}, el('time', {}, time), icon(kind), el('div', {}, ...text));
  item.style.setProperty('--kind', kind.color);
  return item;
}

// One row per leg, with waits between them and the arrival at the end.
function timeline(legs) {
  const rows = [];
  legs.forEach((leg, i) => {
    const wait = i ? leg.start - legs[i - 1].end : 0;
    if (wait >= MINUTE) rows.push(el('li', { className: 'wait' }, `Wait ${duration(wait)}`));
    const kind = kindOf(leg.mode);
    const took = duration(leg.end - leg.start);
    rows.push(leg.mode === 'WALK'
      ? row(clock(leg.start), kind, el('strong', {}, `Walk ${took}`), `to ${leg.to.name}`)
      : row(clock(leg.start), kind,
        el('strong', {}, `${kind.name} ${leg.line}`, leg.headsign ? ` towards ${leg.headsign}` : ''),
        `${leg.from.name} to ${leg.to.name}`,
        el('small', {}, `${took}, arrives ${clock(leg.end)}`)));
  });
  rows.push(row(clock(legs.at(-1).end), { icon: '📍', color: 'transparent' }, el('strong', {}, `Arrive at ${legs.at(-1).to.name}`)));
  return rows;
}

function chip(leg) {
  const kind = kindOf(leg.mode);
  const label = leg.mode === 'WALK' ? `${minutes(leg.end - leg.start)} min` : leg.line || kind.name;
  const node = el('span', { className: 'chip', title: kind.name }, icon(kind), label);
  node.style.setProperty('--kind', kind.color);
  return node;
}

function option(legs, fastest, reason) {
  const start = legs[0].start, end = legs.at(-1).end;
  const walking = `${minutes(walkingMs(legs))} min walking`;
  const steps = el('ol', { className: 'steps', hidden: true }, ...timeline(legs));
  const button = el('button', { type: 'button', ariaExpanded: 'false' },
    el('strong', {}, `${clock(start)} to ${clock(end)}, ${duration(end - start)}`),
    el('span', {}, fastest === null ? walking : `${difference(end, fastest)}, ${walking}`),
    ...(reason ? [el('strong', { className: reason.over ? 'over' : '' }, reason.text)] : []),
    el('span', { className: 'chips' }, ...legs.map(chip)));
  button.addEventListener('click', async () => {
    const open = steps.hidden;
    for (const other of document.querySelectorAll('.options button')) other.ariaExpanded = 'false';
    for (const other of document.querySelectorAll('.steps')) other.hidden = true;
    steps.hidden = !open;
    button.ariaExpanded = String(open);
    button.scrollIntoView({ block: 'nearest' }); // closing a card above can push this one under the map
    if (open) (await mapReady)?.showRoute(legs);
  });
  return el('li', {}, button, steps);
}

// Why a fallback option is shown: { text, over }, where `over` means beyond a setting.
function explain(why, legs, settings) {
  if (why.kind === 'over') return { over: true, text: `Walk is ${why.pct}% longer, above your ${settings.extraPct}% limit` };
  const last = legs.at(-1), walk = last.end - last.start;
  return walk > settings.walkMin * MINUTE
    ? { over: true, text: `Get off early: ${duration(walk)} walk, above your ${settings.walkMin} min setting` }
    : { over: false, text: 'Get off early and walk the rest' };
}

function render({ regular, active, fallback, incomplete }, settings) {
  const fastest = regular.length ? Math.min(...regular.map((legs) => legs.at(-1).end)) : null;
  $('active').replaceChildren(...active.map((legs, i) => option(legs, fastest, fallback && explain(fallback[i], legs, settings))));
  $('regular').replaceChildren(...regular.map((legs) => option(legs, fastest)));
  const notes = [];
  if (!active.length) notes.push('No walk of under 4 hours could be found for this trip.');
  if (fallback) notes.push('No full swap fits your settings. The closest option with more walking:');
  if (incomplete) notes.push('Some walks could not be checked, so this list may be incomplete.');
  $('active-note').textContent = notes.join(' ');
  $('status').textContent = regular.length ? '' : active.length ? 'No public transport found.' : 'No route found.';
  $('results').hidden = !regular.length && !active.length;
  // Open the first route so the steps and map are there without having to find them.
  document.querySelector('.options button')?.click();
  $('results').scrollIntoView();
}

// --- Search ---
let current;

async function run() {
  current?.abort();
  current = new AbortController();
  const { signal } = current;
  const settings = readSettings();
  $('results').hidden = true;
  $('retry').hidden = true;
  $('status').textContent = 'Finding routes...';
  try {
    const result = await search({
      from: chosen.from,
      to: chosen.to,
      time: $('time').value ? new Date($('time').value).getTime() : Date.now(),
      settings,
      provider,
      signal,
    });
    if (!signal.aborted) render(result, settings);
  } catch {
    if (signal.aborted) return; // a newer search has taken over
    $('status').textContent = 'The route service is not responding.';
    $('retry').hidden = false;
  }
}

$('search').addEventListener('submit', (event) => {
  event.preventDefault();
  for (const id of ['from', 'to']) {
    if (!chosen[id]) {
      $(id).setCustomValidity('Choose a place from the list');
      $(id).reportValidity();
      return;
    }
  }
  run();
});
$('retry').addEventListener('click', () => $('search').requestSubmit());
