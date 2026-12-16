# Alpine Lab development guidelines

- Read `docs/Projectleidraad.md` before implementing significant changes.
- The current product target is an installable iPhone-first PWA, not a native application.
- Keep sensor acquisition, physical calculations, storage, analytics and presentation separate.
- Preserve raw measurements, units, timestamps and actual sampling intervals. Never silently substitute missing sensor values or simulated values.
- Explicitly label estimates, simulated data and unsupported sensors. Do not equate phone tilt with ski edge angle.
- Request motion/location permissions only after a clear user action; do not send recordings to the cloud by default.
- Identify recording interruptions and limitations due to screen locking or background execution. Test on a real iPhone before claiming reliable tracking.
- Use tests for physical calculations and synthetic or anonymized data. Do not commit credentials or personal traces.
- Prioritize the sensor-logging MVP before turn classifiers or AI feedback.
- Maintain an original visual design; do not copy Nieve's proprietary interface or assets.
