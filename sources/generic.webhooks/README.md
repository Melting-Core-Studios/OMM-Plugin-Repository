# Webhooks 1.0.0

Signed custom receiver, configurable JSON sender and opt-in relay. Configure in Backoffice → Plugin settings → Webhooks. Sender and receiver are disabled by default.

Use the Webhook tools to generate secrets and copy the receiver URL. In receiver-only mode the updated host fills the required destination hostname with `disabled.invalid`; no outbound permission is granted to a real destination. Enable sending only after providing an approved public hostname, HTTPS URL and signing secret.

The custom JSON object is wrapped in `open-map-monitor.webhook/v1`. Receipt does not alter the map unless field mapping is enabled. Outgoing delivery is an explicit Send action or opt-in relay, not a global status-change subscription.

The bounded retry queue and replay cache are **in memory**, not durable. Worker restart or reconfiguration clears pending sends. See `docs/webhooks.md` at the repository root for the exact envelope, signatures, field mapping, limits and host compatibility.

A compatible signed-webhook egress broker is required for sending; legacy host brokers reject X-Plugin-Signature. No unsigned release or replacement of old archives is permitted.
