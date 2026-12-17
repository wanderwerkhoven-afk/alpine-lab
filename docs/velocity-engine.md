# Velocity Engine — PWA prototype

Horizontal speed uses the browser's system-supplied `coords.speed` first. This
is distinct from position accuracy: even a fix rejected for route geometry may
contain usable system speed. The PWA has no speed-specific accuracy or raw
Doppler observations, so this is not a certified speed measurement.

A causal three-reading median reduces isolated spikes. When speed is unavailable
or implausible, a position-only estimate is allowed with accepted fixes,
2–6 s elapsed time and displacement greater than combined position uncertainty.
This estimate is explicitly labelled. Missing or stale data is not set to zero.
Live speed expires after 5 s; pauses and visibility changes reset the filter.
Session top speed requires consecutive same-source readings spanning at least
one second (up to three seconds apart). These thresholds are prototype choices.

Raw `speed_mps` remains untouched. GPS rows add `estimated_speed_mps` and
`speed_source`; historical sessions are reprocessed using the same engine.
Route, turn detection and altitude calculations are not changed by this module.

IMU-only velocity is deliberately not integrated yet: an unknown initial speed,
relative orientation, gravity/bias residuals and unknown phone-to-body alignment
can cause drift. Test outdoors against a reference speedometer before fusing
IMU and system velocity. Test start/stop, steady motion, accelerations,
poor GPS accuracy and interruptions on a real iPhone. Verify the raw and
derived CSV fields.

References: Apple CLLocation.speed; W3C Geolocation API speed attribute;
PLOS ONE 2025 DOI 10.1371/journal.pone.0327896.
