# MoveMap v1 design

Date: 2026-12-27. Status: approved. Steps 4 and 7, the request budget and the map position were refined after testing against the live service.

## Purpose

A journey planner for Ireland and the UK that puts walking first when it costs an acceptable amount of extra time. Built for personal use first. It may become a public product and go global later.

## Decisions

- Walking only in v1. Own bike (whole trip, or as far as the station) is next.
- Routing and place search: Transitous (MOTIS API), called directly from the browser.
- Map: MapLibre GL with OpenFreeMap tiles.
- Plain HTML and JavaScript modules, no build step, no server, no API keys. Hosted on GitHub Pages.
- Public repo, MIT licence. Transitous requires open source, non-commercial, light use.

## Screen

- Inputs: from, to (both with place search and a "Use my location" button), and depart time, defaulting to now.
- Settings, saved in the browser's local storage:
  - Always walk up to X minutes. Default 15.
  - Extra time limit P percent. Default 40.
- Results:
  - Active: up to 3 options, always including the one with the most walking, listed earliest arrival first. Each shows its time difference and total walking minutes, e.g. "+8 min, 38 min walking".
  - Regular: the routes as returned by the provider, always shown.
- Selecting an option lists its steps and draws it on the map. On phones the map stays pinned at the top.
- Visible attribution: a link to https://transitous.org/sources/, OpenStreetMap attribution, and a link to this repo as the contact route.

## The rule

A stretch is one or more consecutive public transport legs in a route, together with the walks directly before, between and after them. It can be the whole route. Its time runs from the start of its first leg to the end of its last leg, so walks and waits inside it count. Waiting before its first leg does not.

A route can have several stretches replaced, for example walking to the station at one end and from the station at the other. Each stretch is judged on its own against the settings.

1. Fetch the regular routes for the requested time.
2. List every stretch of every route.
3. Discard a stretch if walking it in a straight line at 5 km/h would already exceed its allowance. The allowance is the larger of X and stretch time x (1 + P/100).
4. Look up the real walking time for the remaining stretches as they are needed, earliest start first and longest first. Reuse a lookup whenever the start and end points match.
5. Accept a stretch if its walking time is less than or equal to its allowance.
6. For each accepted stretch, build an option by replacing it:
   - Keep the legs before the stretch unchanged.
   - Start the walk when the previous leg ends. If the stretch begins the trip, start at the requested departure time.
   - If public transport remains after the stretch, plan again from the end of the walk at its finish time, and use the earliest-arriving result. Otherwise the option is complete.
   - If the stretch begins the trip and public transport follows, move the walk later to remove any wait before the next leg.
7. Repeat steps 2 to 6 on the part of the option after the walk, replacing the earliest accepted stretch each time (the longest, if several start together), until none is left. Keep the option after each replacement. Walks that end up next to each other become one direct walk. So a trip that is walkable at both ends gives three options: both ends, start only, and end only.
8. Remove duplicates (same sequence of modes, services and stops) and any option already in the regular list.
9. Compare each option's arrival with the earliest-arriving regular route. That is the time difference shown.
10. Show up to 3 options. Always include the one with the most walking, fill the other places with the earliest arrivals, and list them earliest arrival first.

The percentage applies to each stretch, not the whole trip, so extra time from several walks adds up. A longer walk that misses an infrequent connection can still produce an option. The full delay is always shown.

Example, one stretch: Dublin Heuston to Trinity College is about 25 minutes by tram and 38 minutes on foot (+52%). At 40% the walk is only shown as a fallback, marked over the limit. At 55% the walk is offered.

Example, both ends: bus to the station, train, then tram. If both the bus and tram stretches are within their allowances, the main option is walk, train, walk.

## When nothing fits

There should always be an active option with more walking, even if it is not a good one.

1. Get off early: stay on the last service but leave at an earlier stop and walk the rest. Use the stop whose walk is nearest to X minutes without going over. If X is below 15, up to 15 minutes is used, with a red note.
2. Closest swap: shown if there is no early stop, or as a second option if the walk is at most twice as long as the ride. Of the swaps nearest to their limits, use the earliest arrival. A red label gives the real percentage, for example "80% longer, above your 40% limit".

Walks over 4 hours are never offered, so a trip with no usable stops and only long legs can still have no active option.

## Request budget

At most 15 routing requests per search, including the first and any re-planning. A request that is refused, dropped or times out is tried once more after a second. Transitous asks projects above 720 requests a day to get in touch, so this allows about 48 searches a day. Requests go first to completing options with every accepted stretch replaced, then to the single-replacement ones. Requests are sent one at a time, because Transitous refuses bursts. No new requests start more than 15 seconds into a search. Place search waits for a pause in typing. If the budget or time runs out before every candidate is checked, the app says the active list may be incomplete.

## Errors

- Nothing active fits: use the fallback below. If that finds nothing either, say so and show the regular routes.
- A walking or re-planning request fails: drop that option and say the active list may be incomplete.
- No regular routes, but a direct walk exists: show the walk.
- No route at all: say so.
- Transitous unavailable: show a clear error and a retry button.
- Text from the provider is always inserted as text, never as HTML.

## Code structure

- Provider: the only part that knows about Transitous. Place search, plan, and walking time, returning the app's own route shape.
- Rule: takes regular routes, settings and the provider's functions, and returns the active options. No screen or network code of its own.
- Screen: inputs, settings, results and map.

## Testing

Node's built-in test runner, with saved responses and no live requests. Cases: the Heuston example at 40% and 55%; a short walk accepted by X alone; a stretch exactly at its limit; walking at both ends of a train trip, including when the first walk changes the train caught; the most-walking option kept when three others arrive earlier; a missed connection re-planned; duplicates removed; a failed lookup; the request budget reached.

Before release, check by hand on a phone-sized screen against the live service, using Cork to Trinity College and Taunton to Wells.

## Known data gaps

Checked 2026-12-27: Northern Ireland trains are missing (a rail-only Belfast to Derry search returned nothing). The only live feed listed for Great Britain is FlixBus, so rail and local bus delays are not reflected.

## Out of scope for v1

Cycling, "arrive by", live delays, turn-by-turn navigation, accounts, app stores, and trips between Ireland and Great Britain.
