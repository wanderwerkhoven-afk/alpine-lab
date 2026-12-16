# Alpine Performance — UI implementation

The installable PWA uses the dark Alpine Performance palette (charcoal, graphite, lime, cool blue). The original recorder, permission flow, pocket calibration, screen shield, wake lock, IndexedDB schema, and raw CSV/JSON exports are retained.

Navigation: Home, Analyse, Opnemen, Routes, Lab. Home shows locally recorded sessions and a latest-session summary. Analyse opens persisted samples, displays quality-filtered GPS distance and descent estimates consistent with the recorder, reported GPS speed, raw total specific force, elapsed sample time, and explicit pause markers. GPS route projection is drawn locally; there is no real map background or piste database. Chart segments break on measurement gaps. No example values are injected into real sessions.

Afdalingen, Bochten and Sprongen tabs are explicit empty states until algorithms and data are validated. Phone orientation is not a ski-edge-angle measurement. Time spent recording is not classified as ski/lift time.

Test coverage: existing physical calculations and new analytics tests using synthetic sample fixtures. Real iPhone testing, long-session storage/rendering performance, and visual inspection remain necessary. The current data pipeline reads one entire session from IndexedDB when displaying its analysis.

## Alpine Daylight theme
The header theme selector offers Donker, Licht and Systeem. Dark remains the default for existing users. The setting is stored locally, follows the OS only in system mode, and is applied without restarting the recorder. DOM and canvas chart colors use shared CSS tokens; the status-bar theme color changes with the selected appearance. The pocket recording shield deliberately remains dark. No measurement, storage, or analysis algorithms are changed.
