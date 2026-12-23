# Identity provider plugins

The current application hosts ship the reviewed profiles in [catalog.mjs](catalog.mjs). Each provider is independently installed, configured, verified, enabled, disabled and uninstalled within the Authentication section. These are declarative profiles using the hosts' shared OpenID Connect runtime, not executable network-monitoring adapters.

| Provider | ID | Issuer |
| --- | --- | --- |
| Microsoft Entra ID | auth.microsoft-entra | Single tenant UUID |
| Google / Google Workspace | auth.google | Fixed |
| Okta | auth.okta | Configured |
| Auth0 | auth.auth0 | Configured |
| Keycloak | auth.keycloak | Configured |
| authentik | auth.authentik | Configured |
| ZITADEL | auth.zitadel | Configured |
| Amazon Cognito | auth.cognito | Configured |
| OneLogin | auth.onelogin | Configured |
| JumpCloud | auth.jumpcloud | Fixed |
| PingOne | auth.pingone | Configured |
| GitLab | auth.gitlab | Configured |
| FusionAuth | auth.fusionauth | Configured |
| Cisco Duo SSO | auth.duo | Configured |
| IBM Verify | auth.ibm-verify | Configured |
| WSO2 Identity Server | auth.wso2 | Configured |
| Casdoor | auth.casdoor | Configured |
| Oracle IAM | auth.oracle | Configured |
| Salesforce | auth.salesforce | Configured |
| Ory Hydra / Ory Network | auth.ory | Configured |
| Generic OpenID Connect | auth.oidc | Configured |

Each `provider.json` uses `open-map-monitor.identity-provider/v1`. Its exact keys are `schema`, `id`, `name`, `protocol`, `issuer`, and `scopes`. The protocol is OIDC, and the scopes are openid/profile/email. Issuer modes are fixed, tenant-uuid, or configured. Configured profiles contain a non-authoritative HTTPS example in `hint`, not a usable credential or server permission. The actual issuer is chosen explicitly by the recovery administrator. Tenant-specific Entra additionally verifies the tenant claim.

The host uses a maintained OpenID Connect client, HTTPS public endpoint allowlisting, authorization code with PKCE S256, state, nonce and signed ID token checks, and explicit local administrator/viewer mappings by issuer and immutable subject. Valid unprovisioned sign-ins request access without receiving a session; recovery administrators must explicitly approve the identity. No linking by email or automatic group grants. Provider configuration is encrypted and separate from map monitoring. Local emergency administrator access always remains available.

Each provider requires a compatible confidential web client and correct callback URI. The host currently supports RS256, S256 PKCE, and client-secret POST or Basic authentication; provider-specific settings may vary. Private-network issuers, SAML, OAuth-only providers, and specialized client assertion or form-post flows are outside this OIDC profile contract. Test real login with the actual tenant before relying on a provider.

Existing Azure-hosted Live Map deployments retain their native Entra/Graph authorization compatibility mode until intentionally migrated. The standalone OIDC mode should not be enabled until recovery access and actual provider sign-in have been validated.

These profiles are **bundled with application releases** and are not downloaded from the signed telemetry index at runtime. The current Ed25519-signed `repo.json`, monitoring plugin transport, and trusted keys are unchanged. Do not copy identity descriptors into the executable monitoring sources tree. Never publish client secrets, real tenant IDs or private signing keys.

The legacy directory-provider source and [Directory access](DIRECTORY-ACCESS.md) are separate draft capabilities, not automatically enabled by sign-in plugins.

References:
- https://learn.microsoft.com/en-us/entra/identity-platform/v2-protocols-oidc
- https://developers.google.com/identity/openid-connect/reference
- https://developer.okta.com/docs/api/openapi/okta-oauth/guides/overview
- https://www.keycloak.org/securing-apps/oidc-layers
- https://docs.goauthentik.io/add-secure-apps/providers/oauth2/
- https://zitadel.com/docs/apis/openidoauth/endpoints
- https://docs.aws.amazon.com/cognito/latest/developerguide/federation-endpoints.html
- https://developers.onelogin.com/docs/openid-connect/
- https://jumpcloud.com/support/sso-with-oidc
- https://docs.pingidentity.com/pingone/integrations/p1_discovery_document_uri.html
- https://docs.gitlab.com/integration/openid_connect_provider/
- https://www.rfc-editor.org/rfc/rfc9700

- https://fusionauth.io/docs/apis/oauth/
- https://duo.com/docs/sso-oauth-server
- https://www.ibm.com/docs/en/security-verify?topic=applications-openid-connect
- https://is.docs.wso2.com/en/7.2.0/guides/authentication/oidc/discover-oidc-configs/
- https://casdoor.org/docs/
- https://docs.oracle.com/en-us/iaas/Content/Identity/api-getstarted/usingopenidconnect.htm
- https://help.salesforce.com/s/articleView?id=xcloud.remoteaccess_using_openid_discovery_endpoint.htm
- https://github.com/ory/hydra
