# Microsoft Entra ID SSO

Development preview; requires the future core identity provider runtime.

1. In Microsoft Entra, register an application for accounts in the configured organizational directory (single tenant).
2. Add the exact HTTPS Web redirect URI presented by the future Open Map Monitor administrator interface.
3. Configure the directory (tenant) UUID, application (client) ID and client secret in protected server-side settings.
4. Enable this provider only after the host verifies the artifact and issuer/endpoint policy.

Issuer: `https://login.microsoftonline.com/{tenantId}/v2.0`. Use the tenant-specific discovery document at `https://login.microsoftonline.com/{tenantId}/v2.0/.well-known/openid-configuration`. The tenant ID is a UUID, not a domain, `common`, `organizations` or `consumers`. Validate the returned issuer, audience, subject and tenant claim. Do not map group or role claims to local admin privileges without an explicit authorized mapping policy.

Official documentation: https://learn.microsoft.com/en-us/entra/identity-platform/v2-protocols-oidc
