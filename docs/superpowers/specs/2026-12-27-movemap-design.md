# MoveMap v1 design

Date: 2026-12-27. Status: design approved, spec awaiting review.

## Purpose

A journey planner for Ireland and the UK that puts walking first when it costs an acceptable amount of extra time. Built for personal use first. It may become a public product and go global later.

## Decisions

- Walking only in v1. Own bike (whole trip, or as far as the station) is next.
- Routing and place search: Transitous (MOTIS API), called directly from the browser.
- Map: MapLibre GL with OpenFreeMap tiles.
- Plain HTML and JavaScript modules, no build step, no server, no API keys. Hosted on GitHub Pages.
- Public repo, MIT licence. Transitous requires open source, non-commercial, light use.

## Screen

- Inputs: from, to (both with place search), and depart time, defaulting to now.
- Settings, saved in the browser's local storage:
  - Always walk up to X minutes. Default 15.
  - Extra time limit P percent. Default 40.
- Results:
  - Active: up to 3 options, earliest arrival first, each showing its time difference and total walking minutes, e.g. "+8 min, 38 min walking".
  - Regular: the routes as returned by the provider, always shown.
- Selecting an option lists its steps and draws it on the map.
- Visible attribution: a link to https://transitous.org/sources/, OpenStreetMap attribution, and a link to this repo as the contact route.

## The rule

A stretch is a run of consecutive legs in one regular route containing at least one public transport leg. It can be the whole route. Its time runs from the start of its first leg to the end of its last leg, so walks and waits inside it count. Waiting before its first leg does not.

1. Fetch the regular routes for the requested time.
2. List every stretch of every route, and merge stretches with the same start and end points for walking lookups.
3. Discard a stretch if walking it in a straight line at 5 km/h would already exceed its allowance. The allowance is the larger of X and stretch time x (1 + P/100).
4. Look up the real walking time for the remaining stretches, shortest straight-line distance first, within the request budget.
5. Accept a stretch if its walking time is less than or equal to its allowance.
6. Build the option:
   - Keep the legs before the stretch unchanged.
   - Start the walk when the previous leg ends. If the stretch begins the trip, start at the requested departure time.
   - If public transport remains after the stretch, plan again from the end of the walk at its finish time, and use the earliest-arriving result. Otherwise append any remaining legs, shifted to follow the walk.
   - If the stretch begins the trip and public transport follows, move the walk later to remove any wait before the next leg.
7. Remove duplicates (same sequence of modes, services and stops) and any option already in the regular list.
8. Compare each option's arrival with the earliest-arriving regular route. That is the time difference shown. Sort by arrival and keep the first 3.

The percentage applies to the stretch, not the whole trip. A longer walk that misses an infrequent connection can still produce an option, shown with its full delay.

One stretch is replaced per option. Replacing two separate stretches in one route is out of scope for v1.

Example: Dublin Heuston to Trinity College is about 25 minutes by tram and 38 minutes on foot (+52%). At 40% the tram stays. At 55% the walk is offered.

## Request budget

At most 10 routing requests per search, including the first and any re-planning. Transitous asks projects above 720 requests a day to get in touch, so this allows about 70 searches a day. Place search waits for a pause in typing. If the budget runs out before every candidate is checked, the app says the active list may be incomplete.

## Errors

- Nothing active fits: say so, and show the regular routes.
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

Node's built-in test runner, with saved responses and no live requests. Cases: the Heuston example at 40% and 55%; a short walk accepted by X alone; a stretch exactly at its limit; a missed connection re-planned; duplicates removed; a failed lookup; the request budget reached.

Before release, check by hand on a phone-sized screen against the live service, using Cork to Trinity College and Taunton to Wells.

## Out of scope for v1

Cycling, "arrive by", live delays, turn-by-turn navigation, accounts, app stores, and trips between Ireland and Great Britain.
