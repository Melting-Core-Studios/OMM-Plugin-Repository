# Open Map Monitor plugin store

Browse monitoring adapters below. Choose a card to open its setup guide. In a compatible host, go to **Plugins → Available plugins** to install an adapter. Use **Installed plugins → Manage** to configure it.

[Icon packs, reports and operations](workspace-plugins/README.md) · [Notifications](notification-plugins/README.md) · [Sign-in providers](identity-providers/README.md) · [Artwork sources](workspace-plugins/PLUGIN-ARTWORK.md)

## Monitoring adapters

<table>
<tr>
<td width="33%" align="center" valign="top">
<a href="sources/juniper.mist/README.md"><img src="workspace-plugins/artwork/juniper.mist.svg" width="64" height="64" alt=""><br><strong>Juniper Mist</strong></a><br>
Discover sites and devices and receive signed connectivity events.
</td>
<td width="33%" align="center" valign="top">
<a href="sources/fortinet.fortigate/README.md"><img src="workspace-plugins/artwork/fortinet.svg" width="64" height="64" alt=""><br><strong>Fortinet FortiGate</strong></a><br>
Check FortiOS reachability and interface health.
</td>
<td width="33%" align="center" valign="top">
<a href="sources/fortinet.fortimanager/README.md"><img src="workspace-plugins/artwork/fortinet.svg" width="64" height="64" alt=""><br><strong>Fortinet FortiManager</strong></a><br>
Track inventory and connection state for managed devices.
</td>
</tr>
<tr>
<td width="33%" align="center" valign="top">
<a href="sources/cisco.meraki/README.md"><img src="workspace-plugins/artwork/cisco.meraki.svg" width="64" height="64" alt=""><br><strong>Cisco Meraki</strong></a><br>
Poll network and device status in Meraki Dashboard.
</td>
<td width="33%" align="center" valign="top">
<a href="sources/extreme.cloudiq/README.md"><img src="workspace-plugins/artwork/extreme.cloudiq.svg" width="64" height="64" alt=""><br><strong>ExtremeCloud IQ</strong></a><br>
Discover site addresses and monitor device status.
</td>
<td width="33%" align="center" valign="top">
<a href="sources/ubiquiti.unifi/README.md"><img src="workspace-plugins/artwork/ubiquiti.unifi.svg" width="64" height="64" alt=""><br><strong>UniFi Site Manager</strong></a><br>
Follow cloud site inventory and device connectivity.
</td>
</tr>
<tr>
<td width="33%" align="center" valign="top">
<a href="sources/mikrotik.routeros/README.md"><img src="workspace-plugins/artwork/mikrotik.routeros.svg" width="64" height="64" alt=""><br><strong>MikroTik RouterOS</strong></a><br>
Monitor a RouterOS v7 router through its HTTPS API.
</td>
<td width="33%" align="center" valign="top">
<a href="sources/librenms.devices/README.md"><img src="workspace-plugins/artwork/librenms.devices.svg" width="64" height="64" alt=""><br><strong>LibreNMS</strong></a><br>
Import device connectivity and location information.
</td>
<td width="33%" align="center" valign="top">
<a href="sources/prometheus.alertmanager/README.md"><img src="workspace-plugins/artwork/prometheus.alertmanager.svg" width="64" height="64" alt=""><br><strong>Prometheus Alertmanager</strong></a><br>
Receive firing and resolved alerts via webhook.
</td>
</tr>
<tr>
<td width="33%" align="center" valign="top">
<a href="sources/zabbix.webhook/README.md"><img src="workspace-plugins/artwork/zabbix.webhook.svg" width="64" height="64" alt=""><br><strong>Zabbix Alert Webhook</strong></a><br>
Track host problems, recoveries and severity.
</td>
<td width="33%" align="center" valign="top">
<a href="sources/generic.signed-webhook/README.md"><img src="workspace-plugins/artwork/generic.signed-webhook.svg" width="64" height="64" alt=""><br><strong>Signed JSON Webhook</strong></a><br>
Connect a custom monitoring source with signed events.
</td>
<td width="33%" align="center" valign="top">
<a href="sources/example.synthetic/README.md"><img src="workspace-plugins/artwork/example.synthetic.svg" width="64" height="64" alt=""><br><strong>Synthetic Reference Monitor</strong></a><br>
Test installation and rollback offline. For development only.
</td>
</tr>
</table>

Vendor authentication details and configuration are available in the respective `sources/<plugin-id>/README.md` files. API-based plugins may require an account subscription, appropriate permissions or compatible device firmware. Integrations not providing verified addresses can still be linked to branches manually.

## Installing a plugin

1. Sign in to a host that supports signed adapters as an administrator and open **Plugins → Available plugins**.
2. Choose a plugin and select **Install**. The server downloads and verifies its signed package.
3. Open **Installed plugins → Manage → Plugin settings** and configure the required credentials or webhook secret. The server keeps saved credentials private.
4. Enable the plugin and run discovery/connection diagnostics, then map any unmatched devices to branches.
5. Monitor plugin health and update availability from **Plugins**. You can disable, update, roll back or uninstall an adapter without removing unrelated branch data.

### Manual location mapping

The application owns the branch database and mappings. Import your workbook or create branches in the existing branch management interface; do not maintain a second location list inside a plugin. After enabling a polling adapter, choose **Synchronize inventory** in its plugin settings, then **Refresh devices** in **Device-to-branch mapping**. For webhook adapters, first send an authenticated observation with a stable device ID. Select an existing branch for each device. Several devices can share one branch. Saved assignments persist across polls and compatible plugin updates when the device ID is unchanged.

FortiGate, FortiManager, RouterOS, Alertmanager and Zabbix use manual assignments for physical locations. Meraki, ExtremeCloud IQ, LibreNMS, UniFi and the signed JSON gateway also support **Manual branch mapping only** starting with their 1.0.1 releases: when enabled, future observations omit location hints, while retaining identity, status and logical site IDs. Existing assignments are not automatically cleared or changed; review them in the native mapper. The default preserves provider-supplied location data.

Alertmanager and Zabbix do not enumerate every host. Hosts appear after their first accepted firing/problem observation; test a problem and its matching recovery in a controlled environment before relying on the map. The generic JSON gateway can accept a real initial observation with `status: unknown` where appropriate, but must not replace an existing live status with an invented discovery event.

### Using the GitHub-hosted catalogue

The repository can be hosted publicly on GitHub without an additional application or GitHub access token. Configure the application's `PLUGIN_REPOSITORY_URL` to the raw HTTPS URL of this repository's `repo.json`, for example:

```text
https://raw.githubusercontent.com/OWNER/REPOSITORY/main/repo.json
```

The directory structure must stay intact: `repo.json` at the root and ZIP archives under `packages/`. Publish immutable package files before updating the signed index. The application must also trust the repository publisher public key IDs through `PLUGIN_TRUSTED_KEYS`; a public GitHub directory alone does **not** establish trust.

## Signed releases

`repo.json` contains release versions, package locations, capabilities, permissions, compatibility and cryptographic metadata. Every listed ZIP is checked using SHA-256 and a detached Ed25519 signature before extraction or execution. Old release archives remain accessible for rollback. No archives contain images, vendor logos or signing private keys.

A trusted catalogue may use more than one public key during publisher-key rotation: one key verifies the index, while each ZIP is verified with its recorded key ID. The `keys/trusted-keys.json` file contains public keys only. Applications must pin the expected keys in their own environment; downloading a public key from GitHub is not sufficient to establish trust.

## Repository administration

To verify all published packages, run:

```sh
node scripts/validate-repo.mjs
npm test
```

The repository publisher uses a private Ed25519 signing key, stored **outside the public repository**. Publishing a new plugin or version automatically builds and tests the adapter, checks its package contents, creates an immutable release ZIP and atomically updates `repo.json` without losing prior plugins or rollback versions:

```sh
PLUGIN_SIGNING_PRIVATE_KEY_FILE=/secure/publisher.pem PLUGIN_SIGNING_KEY_ID=community-2026-11 \
  node scripts/publish-plugin.mjs ubiquiti.unifi
```

Consult `keys/PUBLISHING.md` for publisher key rotation and deployment ordering. Never commit private signing keys, tenant credentials, `.env` files, or customer data to this public repository.

## Compatibility and support

These adapters use `open-map-monitor.plugin/v1` and require a compatible Open Map Monitor plugin engine. The contained tests use documented, simulated vendor responses. They do **not** constitute certification against a live vendor account, local hardware, production Azure deployment or the monitoring screen. Confirm status mappings, API rate limits, alert recoveries and branch associations before relying on any adapter for production incidents.

This catalogue contains community integrations. The vendors do not endorse or maintain these packages.

The trusted Mist host companion normalizes the documented abbreviated AP, SW and GW connectivity transitions after the immutable signed package has verified the delivery. Restart reports alone are informational. Applications using the pinned host companion must update their submodule to pick up host normalization changes; published signed archive bytes and trust keys are not modified by these host fixes.
