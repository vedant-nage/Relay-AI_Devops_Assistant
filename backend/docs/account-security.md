# Account verification and recovery

Relay uses its existing scrypt password authentication and server-side sessions.
There is no external identity-provider subscription.

## Email provider setup

Email is disabled for local development unless an email provider is configured. A public
configuration (`PUBLIC_ORIGIN`) or a configured email provider requires verification by
default; explicitly setting `REQUIRE_EMAIL_VERIFICATION=false` disables the
verification gate for a private development deployment. If verification is
required and email delivery is absent, the API refuses to start instead of silently
allowing new unverified accounts.

Set these server-side values in the private environment (never commit .env):

```dotenv
SMTP_HOST=smtp.example.invalid
SMTP_PORT=587
SMTP_USER=
SMTP_PASSWORD=
MAIL_FROM=relay@example.invalid
MAIL_LINK_ORIGIN=https://relay.example.invalid
REQUIRE_EMAIL_VERIFICATION=true
```


### Brevo HTTPS option

On hosts with restricted outbound SMTP ports, configure the transactional email
API instead. Create a Brevo API key (not an SMTP password) and enter it only in
the server's secret environment. Use an existing verified sender and trusted
Relay URL.

```dotenv
MAIL_PROVIDER=brevo
BREVO_API_KEY=
MAIL_FROM=relay@example.invalid
MAIL_LINK_ORIGIN=https://relay.example.invalid
```

The default remains `MAIL_PROVIDER=smtp`. Brevo uses the fixed HTTPS endpoint
with a bounded request timeout and no redirects. Provider acceptance does not
prove inbox delivery. Verify both account verification and password reset with
your own inbox before enabling mandatory verification or removing INVITE_CODE.
Do not share the API key or password-reset links.

### SMTP option

Use your own sender and SMTP provider. Port 465 uses implicit TLS; other ports
require STARTTLS and certificate validation. MAIL_LINK_ORIGIN must be a trusted
origin, not a request header. For Vite development use
`http://127.0.0.1:5173` and for the local built app use
`http://127.0.0.1:5000`. The SMTP account must be authorized to send from
MAIL_FROM. No provider is configured automatically; no real email is sent
by the test suite.

## User flows

- New registrations in verification mode are pending. The email link opens a
  verification form where mailbox owners set and confirm their password.
  Verification does not simply activate a third party's preselected password.
- Previously active unverified workspaces require both the original password
  and control of the mailbox before verification. They cannot use email-only
  recovery until verified. Plan migration and notify existing users before
  enabling verification; forgotten legacy passwords need separate administrator
  identity verification, not an insecure bypass.
- Forgot Password returns the same accepted response for known and unknown
  addresses. Only accounts with a verified mailbox receive a reset link.
  Resend Verification is available without signing in. Mail requests have a
  per-IP rate limit and a persistent one-minute per-account, per-purpose cooldown.
- Reset links expire in 15 minutes; verification links expire in one hour.
  Only the hash of each random purpose-specific token is stored. The browser
  receives the secret in a URL fragment, clears it from the address bar and
  submits it by POST. A GET by a mail scanner does not redeem a token.
- Successful verification or password reset changes the credential version
  atomically; all older login sessions and outstanding account links are rejected
  on subsequent use. The new password is salted and hashed. The user must log in
  again. Relay attempts to email an account-change alert.
- Docker connector pairing tokens are separate from login sessions; disconnect
  suspect connectors and review infrastructure access after account recovery.

The current shared mail service uses a bounded, best-effort in-memory queue
and either TLS SMTP or Brevo HTTPS. It does not persist queued jobs through a restart; failed or
dropped emails can be requested again. Durable delivery, retry backoff and
incident email notifications are planned for Phase 5C. An accepted reset request
is not a guarantee of email delivery. For a public launch configure provider-side
quota, deliverability (sender verification, SPF/DKIM), monitoring and abuse controls.

Run `npm --prefix backend test` to test verification, expiry, replay,
concurrent redemption, session invalidation, account isolation and email
configuration with simulated delivery. The selected email provider itself must still
be configured and tested before public use.

## Live email smoke test (your own inbox)

From the repository's backend directory, with Node 24+, install dependencies
with `npm ci`, set the private variables for the selected provider above in `.env`, then run
`npm run verify:account-email`. It sends test emails only to your configured
MAIL_FROM inbox and uses a disposable in-memory account/database, no external
infrastructure, no AI, and no production data. Copy fresh verification and reset
links from the inbox into the local terminal when prompted (do not share them
or click them). Confirm the final password-change alert. The script checks
login gating, both one-time links, password rotation and session revocation.
It exits nonzero if any check fails or a prompt times out; no credentials are
printed by the script. The localhost link is intentionally for copying only.

## Signed-in password change (Phase 5B)

Open **Settings → Change password** in a real account, enter the current
password, and enter and confirm a different new password (10–256 characters).
The API derives the account from its authenticated session, not a supplied
email. Demo and signed-out callers cannot change passwords. Attempts are
rate limited per IP, and the account update uses the storage revision to
prevent concurrent credential changes from overwriting each other.

Successful changes replace the salted password digest and credential
version atomically; all old sign-in sessions and outstanding account links
become unusable, including the current session. Sign in again with the
new password. If SMTP is configured and the account has a verified email,
Relay queues a best-effort security notification. Email delivery is not
required to change a password; no password or reset token is included in
the notification. Existing infrastructure connections are unchanged.

## Account settings (Phase 5B)

In Settings, real account owners can edit an optional display name and
organization label. The email address and verification status are read-only;
organization is a profile label, not membership or an authorization claim.
The server permits only those two profile fields, validates their lengths
and plain-text content, and derives account identity from the signed-in
session. Profile changes are reflected in subsequent session requests and
do not change the user's login identity, password or workspace access.
Saving requires no model provider or email service.
