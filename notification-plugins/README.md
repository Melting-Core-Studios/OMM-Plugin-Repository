# Notification plugins

Open **Backoffice → Plugins → Notifications** (Open Map Monitor: **Settings → Plugins → Notifications**). Every provider is independent: install, configure, send a test notification, then enable. Multiple providers may be active at once. Administrators can select critical incidents, degraded locations and recoveries separately. Settings are persisted in `DATA_DIR/notification-plugins.enc` with AES-256-GCM using the existing `DATA_ENCRYPTION_KEY`. Credentials and webhook URLs remain write-only and are never included in the map/display API. Back up the data directory and retain the original encryption key.

## Provider setup

| Provider | Required settings | Optional settings |
|---|---|---|
| Pushover | Application API token, user or group key | Device name(s), sound, critical priority (low/normal/high) |
| ntfy | Server URL (default https://ntfy.sh), topic | Access token; strongly recommended for private topics |
| Gotify | Public HTTPS server URL, application token | — |
| Pushbullet | Account access token | Device identifier |
| Pushsafer | Private key | Device/group ID |
| Bark | Server URL (default https://api.day.app), device key | — |
| Telegram | Bot token, destination chat ID or channel username | Forum topic ID |
| Discord | Incoming webhook URL | Existing thread ID for a forum channel |
| Slack | Incoming webhook URL | — |
| Microsoft Teams | Teams Workflows signed webhook URL | — |
| Matrix | Homeserver URL, room ID, bot access token | — |
| Outbound Webhook | Receiver URL | Bearer or X-API-Key authentication, HMAC-SHA256 signing key |

Each plugin links to its provider documentation and includes a short setup explanation. Tests are real requests when you click **Send test notification**; no production provider credentials are included. A successful response means the provider accepted the request; it does not prove that the target phone or channel ultimately displayed it.

For Teams, create a workflow with the **When a Teams webhook request is received** trigger, the **Anyone** authentication mode (signed URL acts as the shared secret), and a post Adaptive Card action. If your tenant requires authenticated-only triggers, use a separately authorized relay or the generic webhook; this provider does not implement a Microsoft OAuth client. Matrix requires a joined, non-end-to-end-encrypted room; no Matrix crypto client is bundled. Pushover emergency priority 2 is intentionally excluded because it requires acknowledgement and retry settings; normal and high priority are supported.

All destinations must have a publicly reachable HTTPS hostname on port 443, with a trusted certificate. Private-IP or reserved-address destinations, embedded URL credentials, unapproved protocol/port combinations and redirects are rejected. DNS answers are validated and pinned on every connection. Expose self-hosted ntfy/Gotify/Matrix via a properly secured public HTTPS reverse proxy or use an external relay; do not make an otherwise private service anonymously accessible. Unprotected ntfy topics can expose incident names to others; use authenticated private topics. Do not share provider tokens, signed URLs or topic names.

## Incident policy and delivery

- Notification processing uses genuine location status after manual and scheduled warning suppression, not frontend TEST overrides.
- Critical and degraded transitions are configurable per service. A degraded incident may escalate to critical once; repeated identical snapshots, stale/unknown telemetry and application restarts do not create repeated alerts. Unknown is never considered a recovery.
- Recoveries are emitted only after a previously queued incident reaches known operational status. Suppressing a location cancels its pending notifications and ends its notification incident state; a still-unhealthy location can generate a new alert after suppression expires. Once an external service has accepted a message it cannot be recalled.
- Enabling a previously disabled integration takes a baseline without replaying all existing faults. Newly discovered unhealthy sites trigger on their first observed unhealthy status after activation.
- Changing configuration safely disables the integration, cancels pending delivery to the previous destination and requires explicit re-enable. Disable/uninstall also cancels pending delivery. Uninstall deletes credentials.
- No network calls are made while unconfigured or disabled, except an administrator's explicit test. Tests are rate-limited to one per provider per 15 seconds. The usual plugin administrator permission and same-origin mutation checks apply.
- The encrypted queue persists across restarts. One request per provider per second; a bounded batch of up to three providers can send concurrently. Transient transport errors, HTTP 408/425/429 and 5xx are retried with backoff; Retry-After is respected up to 24 hours. Attempts are limited to 5 and events expire after 24 hours. Queue limit: 500 pending events/provider, with dropped and failed counts visible. 10,000 observed location identities per provider.
- Remote delivery is at-least-once when a response is lost; some providers do not offer idempotency, so an ambiguous timeout can still cause a duplicate. Matrix uses its transaction ID, Pushbullet uses its GUID, and the generic receiver receives a stable event identifier on all retries. We persist attempts before sending.
- Delivery status exposes recent accepted/retry/failure results without retaining provider response bodies or echoing credential-bearing URLs. Refresh status from the Notifications section.
- The sender is background work and does not wait in the vendor webhook, telemetry or map request path.

## Generic webhook receiver

POST JSON with `schemaVersion: 1`, stable `eventId`, `eventType` (critical, degraded, recovery, test), `source`, UTC `occurredAt`, `location` (id, name, status, totalDevices, offlineDevices; null on tests), `title` and `message`. This intentionally excludes device inventories, addresses, credentials and coordinates.

Headers: `X-OMM-Event-Id` and `Idempotency-Key` contain the same stable ID. Optional authentication: `Authorization: Bearer ...` or `X-API-Key`. With an optional signing key (16+ characters), `X-OMM-Signature` equals `sha256=` followed by lowercase hexadecimal HMAC-SHA256 of the exact raw UTF-8 request body. Verify the signature before decoding, compare in constant time and deduplicate by event ID. The receiver should acknowledge accepted events promptly with 2xx. This plugin supports n8n and other automation platforms via their HTTPS webhook endpoints.

## Verification

The shared regression suite checks every adapter's request structure and response semantics, rejection of unsafe destinations, encrypted persistence, explicit enable/disable, transient retry, suppression, TEST exclusion, recovery and restart deduplication. Use the actual provider's test button after setup to verify your tenant/account/device configuration. No real service credentials are present in the test fixtures.
