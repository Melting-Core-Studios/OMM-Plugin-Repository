# Identity provider plugins (development preview)

These are declarative OpenID Connect provider descriptors, not executable monitoring adapters. They are **not currently installable** from the signed monitoring catalogue. The application must implement and verify the identity provider contract before publishing or enabling these providers.

| Provider | ID | Required administrator configuration |
| --- | --- | --- |
| Google | `auth.google` | OAuth web application client ID and secret |
| Microsoft Entra ID | `auth.microsoft-entra` | Application (client) ID, client secret and directory (tenant) UUID |

Each `provider.json` uses `open-map-monitor.identity-provider/v1`. Its exact keys are `schema`, `id`, `name`, `protocol`, `issuer`, and `scopes`. The protocol is `oidc`; the scopes are `openid`, `profile`, and `email`. The issuer is either `{"mode":"fixed","url":"https://id.example.invalid"}` or `{"mode":"tenant-uuid","template":"https://id.example.invalid/{tenantId}/v2.0"}`. The latter accepts only a tenant UUID. Client IDs and tenant IDs are supplied by administrators at runtime; secrets remain in protected server-side configuration.

The host must authenticate provider artifacts and independently authorize issuer and endpoint hosts; a descriptor alone is not trust. Core must own OIDC discovery, authorization code with PKCE S256, state, nonce, token validation, account linking, session issuance, MFA policy and local authorization. A provider must never grant local privileges or create sessions. Identify external users by validated issuer and subject, not email; never silently link accounts by email. For tenant-specific Entra, additionally verify the tenant claim. No automatic provisioning by default.

Future providers such as Okta, Keycloak, Authentik and other standards-compliant OIDC providers may follow this contract, subject to issuer/endpoint validation and a review of provider-specific claims. Private-network IdPs require a separately designed egress policy.

The current `open-map-monitor.plugin/v1` runtime and Ed25519-signed `repo.json` are unchanged. Do not copy these descriptors into the executable monitoring `sources/` tree or publish them with the monitoring publisher. No private signing keys, OAuth client secrets or real tenant IDs belong in this repository.

Tests: `node --test tests/identity-providers.test.mjs` (also included by `npm test`).

Protocol references: https://openid.net/specs/openid-connect-core-1_0.html and https://www.rfc-editor.org/rfc/rfc9700.

For Backoffice-managed settings, group authorization and directory permissions, see [Directory access](DIRECTORY-ACCESS.md). The Entra directory adapter supports controlled membership writes; the Workspace adapter is read-only in this draft.
