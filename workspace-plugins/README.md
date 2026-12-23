# Workspace plugins

Optional host-bundled extensions share the [workspace catalogue](catalog.mjs) between Open Map Monitor and Live Map.

- **Icon Packs** (`appearance.icon-packs`): infrastructure and geometric vectors. Status colours, warning suppression, pulses, and normal map and External Display behavior are preserved. Disable to return to the original icon assignments.
- **Location Status Export** (`reports.location-export`): spreadsheet-ready UTF-8 CSV of the real location status, underlying suppressed status, monitored/offline device counts and mapping availability. Formula-like text is escaped.
- **Incident Summary** (`reports.incident-summary`): current critical and degraded locations as plain text, with unknown and suppressed totals reported separately. Synthetic test alarms are excluded.

The application owns the UI, data, authorization and installation state. Only administrators may generate reports or modify plugins; read-only displays receive only the non-secret visual configuration. No external API or worker is needed. The signed executable monitoring catalogue remains separate and unchanged.

The catalogue now also contains optional Operations and historical Reporting extensions. See [the operations guide](operations-guide.md). The reference modules here are reviewed, host-integrated source, not remotely executable packages.
