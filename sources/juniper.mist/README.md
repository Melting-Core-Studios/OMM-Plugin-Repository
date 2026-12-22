# Juniper Mist 1.1.0

Configure the API connection under Backoffice → Plugin settings and synchronize inventory first. In Webhook tools, generate/rotate the signing secret and enable the receiver. Register the displayed HTTPS URL in Mist, select Device Up/Downs, and use that secret. The host validates X-Mist-Signature-v2 over the raw body; never configure an unsigned webhook.

The plugin ingress is `/api/plugins/ingress/juniper.mist`. Native profiles retain `/api/mist/webhook` and their own secret until explicit cutover. No automatic upstream Mist configuration is performed.

Receive diagnostics include enabled/waiting-for-inventory, received, rejected, duplicate and normalized-event counts. Devices are matched to existing inventory IDs; unknown or ambiguous identities wait for the next sync. Port and VPN alerts are not whole-device outages.

Automatic refresh remains configurable in minutes/hours/days: default/minimum five minutes, maximum 365 days. Manual discovery remains immediate. Incoming webhooks do not delay the recovery timer.

See `docs/webhooks.md` at the catalogue root for protocol, deployment, tests and signing instructions. This source update is not an installable release until signed and published.
