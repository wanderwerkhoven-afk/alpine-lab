# Alpine Lab

Ski performance tracker PWA — sensor fusion, G-force analysis and ski technique insights.

## Goal

An original, installable iPhone-first Progressive Web App for recording ski sessions and analyzing skiing technique with phone sensors. Native iOS development is out of scope for now.

## Roadmap

1. Sensor recording: live acceleration, G-load, gyroscope, GPS, session storage and CSV export.
2. Physical analysis: calibration, sensor fusion, turn detection and estimated turn metrics.
3. AI Ski Coach: validated movement classification and personal progress insights.
4. Full PWA: offline functionality, installation, session history and route visualization.

See [the project roadmap](docs/Projectleidraad.md) for detailed scope and validation requirements.

## Planned architecture

- React, TypeScript and Vite frontend.
- Web Motion and Geolocation APIs for sensor acquisition.
- IndexedDB for local recordings.
- Web App Manifest and service worker for installability/offline use.
- Python for exploratory signal analysis and model research.

```text
src/
  components/
  pages/
  sensors/
  physics/
  analytics/
  storage/
  utils/
public/
research/
docs/
tests/
```

These directories are planned; the application scaffold is not implemented yet.

## Measurement principles

Preserve raw sensor data, units and timestamps. Separate measured quantities from estimates. A relaxed stationary phone measures roughly 1 g when using acceleration including gravity. Phone orientation is not necessarily ski edge angle. Reliable background recording while the screen is locked is not guaranteed by a PWA.

## Privacy

Keep recordings local by default. Never commit raw personal location traces, credentials, or device telemetry to the repository. Use synthetic or explicitly anonymized data for tests.
