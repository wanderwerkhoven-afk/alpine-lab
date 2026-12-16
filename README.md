# Alpine Lab

Ski performance tracker PWA — sensor fusion, G-force analysis and ski technique insights.

## Goal
An original iPhone-first Progressive Web App, with local sessions and experimentally validated ski metrics. Native iOS development is out of scope. See [the project roadmap](docs/Projectleidraad.md).

## v0.1 — Sensor Lab
- Motion/linear acceleration, gyroscope, device orientation and optional GPS, with permission handling.
- Live total G-load, unfiltered peak, measured event frequency, recent trace and rough GPS distance/descent.
- Start, pause, resume, stop; IndexedDB session data with CSV and JSON export.
- Visibility markers and sampling-gap detection. Missing sensor values remain null.
- Production PWA manifest, icons and versioned offline shell precache.

## Development
Requires Node.js 24 and npm.

```sh
npm ci
npm test
npm run dev -- --host 127.0.0.1
npm run build
npm run preview -- --host 127.0.0.1
```

Local development on localhost is supported; to test actual iPhone sensors, serve the contents of `dist/` on a trusted HTTPS origin. On iPhone, open the deployed URL in Safari and use Share → Add to Home Screen. Open online once to initialize the offline cache. Do not expect the browser to continue recording with the screen locked; turn off auto-lock only when safe to do so and do not interact with the phone while skiing.

## Architecture
- `src/sensors/`: sensor types and acquisition lifecycle.
- `src/physics/`: G-load, sampling and GPS distance calculations.
- `src/storage/`: IndexedDB and CSV/JSON export.
- `src/components/`: independent graph component.
- `public/` and `scripts/build-sw.mjs`: installability and offline app shell.
- `tests/`: automated physical calculations and export format checks.

## Validation and privacy
Read [the iPhone test protocol](docs/iPhone-testprotocol.md) before relying on any field measurement. The app is experimental. The GPS-derived distance and descent may be biased by noise and sampling; they are indicative only. G-load is measured at the phone; the peak is unfiltered and not an injury/technique assessment. Local stored data can be removed by the browser or by the user; export important recordings. Only completed IndexedDB batches are durable.

Recordings remain in local storage by default. Never commit personal traces, credentials, or raw device telemetry. Use synthetic or anonymized test data.

## v0.2 — Pocket Mode
The default Tracker assumes an upright phone in the right trouser pocket, screen towards the leg. After permission, a 10-second placement window precedes a 5-second stationary reference. The reference checks stability and whether the long axis is vertical; it does not independently verify which pocket or screen direction. The recorded raw values are not modified by the reference.

- Separate Tracker and Sensor Lab views; two-tap in-app screen shield and best-effort screen wake lock (not a system lock).
- Causal first-order 6 Hz smoothing, separate raw tracking peak, gravity-relative vertical projection and horizontal acceleration magnitude. Vertical sign follows the browser gravity estimate. Neither is ski edge angle or GPS-relative lateral acceleration.
- Record raw reported interval and inferred seconds/milliseconds, actual inter-event timing, sample phase, GPS quality and fix age.
- Keep rejected raw GPS fixes in the export while excluding them from accepted aggregates.
- GPS remains opt-in. Test on a real iPhone using [the v0.2 protocol](docs/v0.2-pocket-test.md). No background-recording guarantee.
