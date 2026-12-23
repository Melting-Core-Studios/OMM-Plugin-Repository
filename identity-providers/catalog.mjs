/** Distinct installable provider profiles for the host's shared OIDC runtime.
 * Issuers are either fixed, tenant-specific, or explicitly configured by an
 * administrator. No provider profile can grant local permissions. */
export const IDENTITY_PLUGINS=Object.freeze([
 {id:'auth.microsoft-entra',name:'Microsoft Entra ID',issuerMode:'tenant',hint:'Single-tenant Microsoft Entra application registration'},
 {id:'auth.google',name:'Google / Google Workspace',issuerMode:'fixed',issuer:'https://accounts.google.com',hosts:['oauth2.googleapis.com','www.googleapis.com','openidconnect.googleapis.com']},
 {id:'auth.okta',name:'Okta',issuerMode:'configured',hint:'https://your-org.okta.com/oauth2/default'},
 {id:'auth.auth0',name:'Auth0',issuerMode:'configured',hint:'https://your-tenant.auth0.com/'},
 {id:'auth.keycloak',name:'Keycloak',issuerMode:'configured',hint:'https://identity.example.com/realms/your-realm'},
 {id:'auth.authentik',name:'authentik',issuerMode:'configured',hint:'https://identity.example.com/application/o/your-app/'},
 {id:'auth.zitadel',name:'ZITADEL',issuerMode:'configured',hint:'https://your-instance.zitadel.cloud'},
 {id:'auth.cognito',name:'Amazon Cognito',issuerMode:'configured',hint:'https://cognito-idp.region.amazonaws.com/user-pool-id'},
 {id:'auth.onelogin',name:'OneLogin',issuerMode:'configured',hint:'https://your-org.onelogin.com/oidc/2'},
 {id:'auth.jumpcloud',name:'JumpCloud',issuerMode:'fixed',issuer:'https://oauth.id.jumpcloud.com'},
 {id:'auth.pingone',name:'PingOne',issuerMode:'configured',hint:'https://auth.pingone.com/environment-id/as'},
 {id:'auth.gitlab',name:'GitLab',issuerMode:'configured',hint:'https://gitlab.com'},
 {id:'auth.fusionauth',name:'FusionAuth',issuerMode:'configured',hint:'https://identity.example.com'},
 {id:'auth.duo',name:'Cisco Duo SSO',issuerMode:'configured',hint:'https://your-sso-domain.example.com'},
 {id:'auth.ibm-verify',name:'IBM Verify',issuerMode:'configured',hint:'https://your-tenant.verify.ibm.com/oauth2'},
 {id:'auth.wso2',name:'WSO2 Identity Server',issuerMode:'configured',hint:'https://identity.example.com/oauth2/token'},
 {id:'auth.casdoor',name:'Casdoor',issuerMode:'configured',hint:'https://identity.example.com'},
 {id:'auth.oracle',name:'Oracle IAM',issuerMode:'configured',hint:'https://your-identity-domain.example.com'},
 {id:'auth.salesforce',name:'Salesforce',issuerMode:'configured',hint:'https://your-domain.my.salesforce.com'},
 {id:'auth.ory',name:'Ory Hydra / Ory Network',issuerMode:'configured',hint:'https://identity.example.com'},
 {id:'auth.oidc',name:'Generic OpenID Connect',issuerMode:'configured',hint:'https://identity.example.com'}
].map(p=>Object.freeze({...p,...(p.hosts?{hosts:Object.freeze(p.hosts)}:{})})));
export const identityPlugin=id=>IDENTITY_PLUGINS.find(provider=>provider.id===id);
