# Juniper Mist

Mist org inventory, device connectivity, site address discovery and signed HMAC webhook receiver.

Configure via Backoffice → Plugin settings. All data access is performed server-side. No images are included.

## Automatic refresh timer (1.0.1)

Set **Automatic refresh timer** and **Automatic refresh unit** under plugin settings. Default: 5 minutes; select whole minutes, hours or days (5 minutes minimum, 365 days maximum). The host wakes the worker once a minute; the adapter only contacts Mist when the configured interval has elapsed. The first enabled worker poll reconciles immediately; manual Synchronize inventory runs immediately and resets the deadline. Failed refreshes also advance the deadline; overlapping calls are coalesced. Webhooks remain independent and immediate. A longer interval may exceed the application's freshness threshold and cause statuses to become unknown. The timer is persisted as plugin settings by the host; the adapter's last attempt is in memory and restarts can trigger an initial reconciliation. A host should enforce persisted retry/leader policy across worker restarts for strict cross-restart throttling.

This source update requires a signed release; do not install unsigned artifacts or edit the signed index manually.

## Inventory and signed events in 1.0.2

Discovery returns a complete `mistInventory` snapshot, including sites without devices, source coordinates, group IDs and device-to-site associations. A failed sites or devices page rejects the whole snapshot. Group access is optional and a host may supply groups itself using `groupsProvidedByHost`. The host can keep the previous group names if group access fails.

Configure one signing secret and send the raw request with its `X-Mist-Signature-v2` header. The receiver verifies the signature before normalizing connectivity changes, including MAC lists. Set `disableWebhooks` to pause delivery without erasing the secret. Discovery continues independently.

Open Map Monitor pins this repository as a submodule. The trusted companion in `host/juniper.mist.mjs` verifies the signed catalogue and the pinned 1.0.0 package, uses its existing discovery calls and webhook verifier, and applies the same normalization as the updated source. The companion is host code trusted through the pinned Git commit. It is separate from the signed archive. Updating this source does not publish a new package or alter an installed archive.

Run `node --test sources/juniper.mist/tests/*.test.mjs` and `node scripts/build-plugin.mjs juniper.mist` from the repository root.
