# MoveMap

A journey planner for Ireland and the UK that prefers walking when it costs an acceptable amount of extra time.

Use it at https://davidmcguinness76-ai.github.io/MoveMap/

- **Always walk up to:** walks this short are offered however quick the bus is.
- **Extra time limit:** longer walks are offered if they take at most this much longer than the part of the trip they replace.

Run it locally with `python serve.py`. Run the tests with `npm test` (Node 24).

Routes come from [Transitous](https://transitous.org/sources/) and maps from [OpenFreeMap](https://openfreemap.org/), with data from OpenStreetMap contributors. Timetables can be wrong or incomplete, so check with the operator before you travel.

Questions or problems: please open an issue.
