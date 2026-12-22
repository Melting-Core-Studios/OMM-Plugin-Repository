# Webhooks module

Development implementation for the two application profiles. All user configuration belongs in Backoffice → Plugin settings. No webhook-specific environment variables are required. The host retains its existing master encryption key and administrator authorization.

## Juniper Mist

The plugin receiver is `/api/plugins/ingress/juniper.mist`. The native/legacy receiver is `/api/mist/webhook`. Keep those integrations separate: native mode keeps its current settings and secret until an explicit, validated plugin cutover.

Configure the API connection and synchronize inventory first. In the plugin settings, generate a receiver secret, enable incoming webhooks and copy the HTTPS URL. In Mist, create an HTTP POST webhook, select **Device Up/Downs**, and put the same secret in its Advanced Settings. Keep TLS verification enabled. Other topics are ignored unless they identify a supported whole-device connectivity transition; a port/VPN event or generic alarm resolution is not a device recovery.

The adapter verifies `X-Mist-Signature-v2` (HMAC-SHA256 of the unmodified request bytes), checks the configured organization and site, matches MAC/UUID to the existing inventory ID, rejects stale transitions, and provides receive/reject/duplicate/normalized counters. Unknown or ambiguous devices wait for inventory reconciliation; health indicates when initial discovery is incomplete. Automatic refresh remains active independently with the existing minimum of five minutes. `disableWebhooks` defaults to false so an existing configured secret retains its behavior.

Official contract: https://www.juniper.net/documentation/us/en/software/mist/automation-integration/topics/task/webhooks-add-portal.html and https://www.juniper.net/documentation/us/en/software/mist/automation-integration/topics/concept/webhook-topics.html

## Custom module: generic.webhooks (Webhooks)

Install the signed package and open its settings. The receiver and sender are disabled by default. Generate distinct receiver/sender signing secrets (or enter the secret required by the destination). A receiver-only installation saves `destinationHost: "disabled.invalid"` to satisfy the existing v1 host permission contract without granting a real outbound destination. The updated settings UI fills this automatically. On older host UIs it must be entered manually.

Receiver URL: `/api/plugins/ingress/generic.webhooks`. A delivery is a JSON object with this shape (replace the timestamp with the actual current time):

```json
{
  "schema": "open-map-monitor.webhook/v1",
  "id": "unique-delivery-id",
  "timestamp": "2026-01-01T10:00:00.000Z",
  "type": "custom",
  "hops": 0,
  "data": {"events": [{"deviceId": "switch-1", "status": "offline"}]}
}
```

Send `X-Plugin-Signature: sha256=<hex HMAC-SHA256(receiver-secret, exact-body-bytes)>`. Do not parse and reserialize the body before verification. Maximum body 64 KiB; timestamps must be within five minutes (up to one minute future skew). Duplicate IDs with identical bytes are acknowledged without repeating effects; reuse with different bytes is rejected. The replay cache is bounded and in-memory.

Receiving does **not** change map status by default. Enable **Map received events to monitoring** and configure dot-separated paths: event array (default `data.events`), device ID (`deviceId`), status (`status`), timestamp (`timestamp`, falling back to the envelope). Optional JSON status translations map custom strings to `online`, `offline`, `degraded` or `unknown`. A whole batch (1–100 events) is validated before emission. No scripts or expressions are executed. Then use the existing device-to-branch mapper. A normalized-event count means submitted to the host, not a transactional persistence receipt; the current worker protocol does not acknowledge observation writes.

For sending, enter the exact public **Destination hostname** and full HTTPS **Destination URL**, sender signing secret, optional bearer token, and custom JSON object (up to 2048 characters). The object is sent in the envelope's `data` property, not as an arbitrary raw body. Select **Send configured webhook** to send it. This is not a subscription to every application status change. The optional **Relay received webhooks** setting forwards verified envelopes to the saved destination only; received JSON cannot select a URL. Relays preserve delivery ID and event timestamp, and stop after three hops.

The host broker permits only HTTPS port 443, exact approved hostnames, public DNS answers pinned to the connection, fixed safe headers, bounded responses and a 20-second total deadline. It does not follow redirects or access private/metadata/reserved addresses. Destination URL and bearer token are password-type fields because webhook URLs may themselves contain credentials. Response bodies are neither retained nor displayed.

### Delivery limits and operational guarantees

Maximum 100 pending sends, three attempts, 60/120-second retry spacing, and no retry after the five-minute validity window. Retry-After is respected when it fits inside that window; otherwise delivery is marked failed. A stable delivery ID is retained across retries: receivers must deduplicate because timeout outcomes can be ambiguous. Permanent HTTP errors and redirects fail without retries. Manual sends have a ten-second cooldown. Health shows sent, queued, failed/cancelled, last HTTP status, and safe error text.

**Pending sends and replay state are held in worker memory.** Restart/disable/configuration changes clear pending sends; this is a best-effort integration, not a durable message broker. There is no exactly-once guarantee. A host-owned durable outbox and persistent replay store would require a separate plugin storage contract; neither is falsely advertised here.

## Host integration and deployment

Use the existing administrator-only `/api/plugins/:id/config`, `/health`, and `/discover` APIs. `/discover` is the explicit send action for this module; it must not be presented as ordinary inventory synchronization. `poll()` only drains due queued deliveries; it does not generate periodic unsolicited messages. Keep the existing public ingress rate/body limits and raw-body handling. Exempt only the required ingress paths from upstream SSO; never `/api/*` or management paths. HMAC verification remains mandatory.

`secureWebhookPost(input, approvedHosts)` supplies the narrow signed-webhook broker path. The current application bridges it when a plugin request carries `X-Plugin-Signature`. The same broker files must be deployed to remote worker agents as well as the app host. Third-party runtimes need equivalent behavior; older brokers reject this header by design.

The settings component receives host callbacks; it does not persist credentials itself. The application stores password fields encrypted with its existing server secret store. Newly generated keys are displayed once for copying, then hidden; stored secret values are never fetched back to the UI.

## Release and verification

Source-only development release. Do not edit the signed `repo.json` or overwrite existing archives. Merge compatible host support first, add `generic.webhooks: utilities` to category metadata at publication time, and publish the new packages using the existing external Ed25519 publisher key. Update category-count tests alongside the signed catalogue. No private signing keys are included or created here.

Tests exercise signatures, replay, mappings, rate/queue bounds, delivery retries, Mist identity and event handling, SSRF policy, pinned DNS and a real loopback HTTP exchange between sender and receiver. Transport DNS/TLS policy tests use injected fixtures. No production Mist tenant, real external destination, full app build or browser end-to-end session was used.
