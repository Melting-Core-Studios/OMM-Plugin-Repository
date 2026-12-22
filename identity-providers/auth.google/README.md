# Google SSO

Development preview; requires the future core identity provider runtime.

1. Configure a Google Cloud OAuth consent screen and create an OAuth 2.0 client of type Web application.
2. Register the exact HTTPS callback URL presented by the future Open Map Monitor administrator interface.
3. Enter the client ID and client secret into the server-side provider configuration. Do not commit credentials.
4. Enable this provider only after the host verifies the artifact and issuer/endpoint policy.

Issuer: `https://accounts.google.com`. Discovery: `https://accounts.google.com/.well-known/openid-configuration`.

Use the validated issuer and subject to identify a user. An email address, even when verified, is not sufficient to automatically link a local account. Restrict Workspace access only through an explicitly configured and validated hosted-domain policy, if needed.

Official documentation: https://developers.google.com/identity/openid-connect/openid-connect
