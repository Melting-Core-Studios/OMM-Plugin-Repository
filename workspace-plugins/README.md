# Workspace plugins

Optional host-bundled extensions share the [workspace catalogue](catalog.mjs) between Open Map Monitor and Live Map.

- **Icon packs** include 320 [map symbols](ICON-PACKS.md) across nine independent packs. Choose Font Awesome Free, Tabler Icons, Phosphor Icons, Heroicons, Google Material Symbols, Microsoft Fluent System Icons, Pictogrammers Material Design Icons, Bootstrap Icons or Lucide.
- **Diagnostics** includes Flapping Locations, Recovery Time and Monitoring Gaps. Each offers an administrator preview and CSV download from the shared history recorder.
- **Location Status Export** (`reports.location-export`): spreadsheet-ready UTF-8 CSV of the real location status, underlying suppressed status, monitored/offline device counts and mapping availability. Formula-like text is escaped.
- **Incident Summary** (`reports.incident-summary`): current critical and degraded locations as plain text, with unknown and suppressed totals reported separately. Synthetic test alarms are excluded.

The application owns the UI, data, authorization and installation state. Only administrators may generate reports or modify plugins; read-only displays receive only the non-secret visual configuration. No external API or worker is needed. The signed executable monitoring catalogue remains separate and unchanged.

The catalogue now also contains optional Operations and historical Reporting extensions. See [the operations guide](operations-guide.md). The reference modules here are reviewed, host-integrated source, not remotely executable packages.

## Plugin store

The hosts share the [store](plugin-store.mjs), [details view](plugin-details.mjs), [stylesheet](plugin-store.css) and [provider artwork](PLUGIN-ARTWORK.md). The store combines the built-in categories with adapters supplied by each host. Both views start with categories. Search filters the category choices until the user selects one. Cards expand inline with read-only information or the complete set of assignable icons. Install and Manage have separate controls. Installation, credentials and authorization stay with the host API. Brand images load on demand from the application. Unknown or custom plugins use initials, and manifests cannot specify image URLs.
