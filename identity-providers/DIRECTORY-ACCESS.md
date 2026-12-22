# Directory integration — draft

Configure everything in Open Map Monitor's Backoffice → Security, including OAuth client IDs/secrets, directory credentials, tenant/customer identifiers and group mappings. No provider-specific environment variables. The host supplies separate read/write transports scoped to the saved connection, with credentials retrieved from its encrypted storage. The existing provider descriptors are not yet signed or installable; the adapter modules here are reviewed source previews, not executable catalogue entries.

## Microsoft Entra ID

Use dedicated, assigned, cloud-managed security groups for OMM Backoffice administrators and viewers. Search by group display name or paste the object UUID; store UUIDs. Search users by display/given/family name, mail or UPN; choose a concrete UUID from suggestions. The draft Graph adapter supports group search, user search, effective membership checking and direct membership add/remove requests. Search returns at most 20 suggestions; the host must debounce and rate-limit. Membership authorization uses the validated ID token's tenant ID and user object ID, not email or groups claim; query Graph for the mapped group IDs, including nested groups, so group-claim overage does not bypass policy. This is transitive membership: removing a direct membership may leave access via nesting or the other mapped group. Recheck effective access and display that distinction.

For an application/service principal using client credentials, request Microsoft Graph application permissions User.Read.All and GroupMember.Read.All for user lookup and group reads. For membership management only, separately opt in to GroupMember.ReadWrite.All (includes membership read); administrator consent is required. Check that the selected group metadata, including role assignability, can be read with the approved permissions; missing metadata must block a write, not be treated as safe. Do not request Directory.ReadWrite.All, User.ReadWrite.All or RoleManagement.ReadWrite.Directory. A separate service principal for writes is recommended; the permissions are not scoped to the two OMM groups at the provider, so restrict writes at the host and use dedicated groups. Dynamic, mail-enabled, role-assignable and on-premises-synchronized groups are not writable through this adapter. Validate group eligibility at configuration and immediately before each write. No delete-user API is used: the DELETE endpoint always ends in /$ref.

- https://learn.microsoft.com/en-us/graph/api/user-list?view=graph-rest-1.0
- https://learn.microsoft.com/en-us/graph/api/directoryobject-checkmembergroups?view=graph-rest-1.0
- https://learn.microsoft.com/en-us/graph/api/group-post-members?view=graph-rest-1.0
- https://learn.microsoft.com/en-us/graph/api/group-delete-members?view=graph-rest-1.0

## Google Workspace

The equivalent is Google Groups within a managed Google Workspace customer, not consumer Gmail. Configure an explicit customer ID, verified Workspace domain policy, OAuth login client ID/secret and a separate approved directory credential in Security settings. A service account with domain-wide delegation and a suitably limited delegated administrator is one supported design; the Workspace administrator must authorize it outside OMM. Read scopes: https://www.googleapis.com/auth/admin.directory.user.readonly and https://www.googleapis.com/auth/admin.directory.group.readonly (or group/member readonly where applicable). Group lookup by name/email returns immutable IDs. For direct ID input, the host must resolve the ID and verify customer ownership before persisting it. The draft read adapter searches users/groups and evaluates effective memberships via members.hasMember; nested checks across domains may fail and must deny access, not assume membership.

Bind the authenticated Google issuer/subject to a verified directory identity in the configured customer; require validated hosted-domain claims and check the stable directory ID against the authenticated subject using the reviewed host identity-binding implementation. Do not use email alone as an account-link key. Group membership must be checked for that verified ID. Plain Google consumer SSO can use manually provisioned local identities and local roles, not Workspace group administration; do not silently fall back to local roles when group authorization fails.

Google membership management can be added with Admin SDK members.insert and members.delete and the admin.directory.group.member scope, restricted to configured groups; it is not included in this draft. Additional validation is required for dynamic/managed groups and direct vs nested membership.

- https://developers.google.com/workspace/admin/directory/v1/guides/manage-groups
- https://developers.google.com/workspace/admin/directory/v1/guides/search-users
- https://developers.google.com/workspace/admin/directory/reference/rest/v1/members/hasMember
- https://developers.google.com/identity/protocols/oauth2/service-account

## Host integration remaining

Token acquisition, encrypted settings persistence, verified login-to-directory identity binding, API transport and error normalization, permission checks, audit, user/group listing with pagination, UI autocomplete, confirmation, revocation and tests against real tenants are not implemented. The host must authorize the actor before resolving directory credentials, enforce write opt-in and group allowlists, and re-check permissions before every write. Never auto-retry ambiguous membership mutations without reconciling actual state. Test with dedicated non-production groups.
