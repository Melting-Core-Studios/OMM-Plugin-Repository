# Optional operations plugins

Open **Backoffice → Plugins → Workspace plugins** (Open Map Monitor: **Settings → Plugins**). Install only the extensions you need. They are host-bundled, independent of telemetry adapters and identity providers, and disabled until installed. Removing a plugin does not change Mist data or existing map settings.

| Plugin | Operation |
|---|---|
| Maintenance Windows | Schedule one-time, location-specific warning suppression with automatic start and end. |
| Audible Alerts | Opt in to a short sound in the current map/display browser session whenever a location newly becomes critical. |
| Incident History | Download the real observed status intervals, including operational, degraded, critical, unknown and suppressed states. Gaps between intervals are unobserved, not downtime. |
| Availability & SLA | Download per-location observed availability and operational percentage for the last 7, 30 or 90 days; configure a target. |
| Location Inventory Audit | Export missing coordinates, no monitored devices, and unknown location statuses. |
| GeoJSON Export | Export mapped points with location name, category, actual status and device counts for GIS. Invalid coordinates are excluded. |

## Maintenance and sound
Maintenance windows use the existing blue (or configured suppression colour) state, preventing critical/degraded focus and warnings while keeping polling and webhook delivery active. Actual telemetry remains unchanged. Manual Warning Suppression stays independent and is not removed when the maintenance ends. Windows use the browser's local time zone for entry and UTC timestamps internally; they are one-time, up to 30 days long, can be scheduled up to 90 days ahead, and are limited to 200 non-ended windows. End an active window early using **End now**. Disable to suspend all windows; uninstall clears the schedule. Expired windows may be retained for up to 90 days. No recurrence or calendar-provider integration is required.

The server projects suppression on every snapshot and signals live viewers at the next window boundary. Live Map's display revision token also includes currently active windows, so the OptiSigns revision fallback can see time-based changes. An active critical status becomes visible again when the window ends; if the host is not running, the next startup evaluates the actual current time.

Audible Alerts is separately enabled per browser session by clicking **Enable sound**. The first click plays a short preview, and subsequent transitions into critical play a single short tone per burst. Existing critical locations, TEST alerts, suppressed locations and repeated snapshots do not create an audio loop. Browser autoplay restrictions mean unattended signage needs a supported playback environment and a user gesture after each reload; visual alerts are independent of audio.

## Historical measurements
Recording starts only when Incident History or Availability & SLA is enabled, and it stops when both are disabled. History does not reconstruct historical incidents from current telemetry. The recorder samples on committed changes and at most one minute between periodic observations while enabled. Very rapid changes may coalesce. It persists a bounded set of status intervals in `DATA_DIR/workspace-operations.json` using atomic writes; this file also stores scheduled maintenance windows. On a service restart, the gap between last observation and first new observation is never inferred as uptime or downtime. Manual and scheduled suppression are reported as suppressed; TEST overrides are not recorded.

Retention is up to 90 days, 50,000 closed intervals, and 10,000 simultaneously tracked locations. A high-change deployment may reach the cap earlier. Reports reflect measured history only; gaps are unobserved. Availability is (online + degraded) / (online + degraded + offline), with operational percentage online / that same denominator. Unknown, suppressed, and unobserved durations are separate columns; a target result requires at least 95% of the selected period to have known observations. These are operational monitoring estimates, not a contractual SLA or device-level measurements.

All history and location reports require administrator access. The display endpoint gets only ordinary map data and public enabled settings, not the maintenance schedule, reason or history. Keep DATA_DIR on persistent storage; back it up as usual. These plugins perform no external notification delivery, and introduce no additional credentials, polling of vendor APIs or npm dependencies.
