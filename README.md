# Abfahrt

Live departures for every train, tram, bus and boat stop in Switzerland, in English, German, French and Italian.

- **Live departure board**: delays, expected times, platform changes and occupancy from the national real-time feed, refreshed every 30 seconds while the page is visible.
- **Where are they now?**: a map of the vehicles that left a station in the last 30 minutes. Switzerland publishes no open GPS positions, so each position is estimated from the timetable and the live delay and drawn on a straight line between stops. The page says so.
- **Search** by name or by your location; the search text stays in the URL.

## Tech

- Angular 22: standalone components, signals, zoneless change detection, `rxResource`, lazy routes, router input binding.
- Leaflet with OpenStreetMap tiles, loaded only on the station page. Markers are moved in place between ticks, so open popups stay open.
- Translations without a library: the language is a signal and every text updates when it changes.
- Every field from the API is type-checked and length-capped before use. Popup text is set as text, never as HTML.
- Unit tests with Vitest (`npm test`): API parsing, Swiss time handling, position estimates, translations.
- End-to-end tests with Playwright (`npm run e2e`) against the production build, with the timetable API answered from fixtures: search, live board, type filter, errors, language switch, axe WCAG 2.2 AA checks in both themes, and six phone sizes down to a phone zoomed to 200%.

## Data

Timetable and real-time data from [transport.opendata.ch](https://transport.opendata.ch), based on [opentransportdata.swiss](https://opentransportdata.swiss). It needs no key. The app keeps its request rate within the service's fair-use guidance: one board request every 30 seconds and one map request every 60 seconds, paused while the tab is hidden. Map data © OpenStreetMap contributors.

## Run it

```bash
npm install
npm start          # http://localhost:4200
npm test
npm run e2e        # uses the installed Edge locally; CI installs Chromium
npm run build      # output in dist/abfahrt
```
