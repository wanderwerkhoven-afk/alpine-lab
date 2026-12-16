# iPhone — v0.1 field-test protocol

Status: physical iPhone validation pending. Use a trusted HTTPS deployment, Safari and optionally installed PWA. Perform tests safely before skiing.

| Test | Procedure | Acceptance |
|---|---|---|
| Permission | Start motion session after pressing the button | Permission dialog or clear state; no fabricated data |
| Rest | Place phone flat for 30 s, then change its resting orientation | Mean magnitude close to 1 g; quantify bias and variance |
| Rotation | Rotate each phone axis slowly while remaining stationary | Orientation/rotation change; magnitude near 1 g |
| Sampling | Record 60 s and inspect actual_delta_ms | Report observed rate, distribution and gaps, not nominal frequency |
| Pause | Pause, wait 5 s, resume and stop | Pause/resume markers; no motion samples during pause |
| GPS | Enable GPS and walk a known route | Accuracy, measured speed and estimated distance; compare reference |
| Screen lock | Record, lock for 20 s, unlock and stop | Quantify missing samples; verify gap/visibility markers where available |
| Persistence | Stop and reload; export CSV and JSON | Session and samples present; correct timestamps, null rather than zero |
| Offline | Load production app online once, then disconnect and reload | App shell opens; motion capture if supported; GPS availability may vary |
| Installation | Safari Share → Add to Home Screen | Icon and standalone launch; redo permission and offline tests |

Use phone position and OS version as test metadata. Do not interpret phone tilt as ski edge angle. Use a comparison instrument for skiing validation.
