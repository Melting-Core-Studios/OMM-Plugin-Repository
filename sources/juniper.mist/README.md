# Juniper Mist

Mist org inventory, device connectivity, site address discovery and signed HMAC webhook receiver.

Configure via Backoffice → Plugin settings. All data access is performed server-side. No images are included.

## Automatic refresh timer (1.0.1)

Set **Automatic refresh timer** and **Automatic refresh unit** under plugin settings. Default: 5 minutes; select whole minutes, hours or days (5 minutes minimum, 365 days maximum). The host wakes the worker once a minute; the adapter only contacts Mist when the configured interval has elapsed. The first enabled worker poll reconciles immediately; manual Synchronize inventory runs immediately and resets the deadline. Failed refreshes also advance the deadline; overlapping calls are coalesced. Webhooks remain independent and immediate. A longer interval may exceed the application's freshness threshold and cause statuses to become unknown. The timer is persisted as plugin settings by the host; the adapter's last attempt is in memory and restarts can trigger an initial reconciliation. A host should enforce persisted retry/leader policy across worker restarts for strict cross-restart throttling.

This source update requires a signed release; do not install unsigned artifacts or edit the signed index manually.
