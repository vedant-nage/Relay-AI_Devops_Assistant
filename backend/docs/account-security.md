# Account verification and recovery

Relay uses its existing scrypt password authentication and server-side sessions.
There is no external identity-provider subscription.

## SMTP setup

Email is disabled for local development unless SMTP is configured. A public
configuration (`PUBLIC_ORIGIN`) or configured SMTP requires verification by
default; explicitly setting `REQUIRE_EMAIL_VERIFICATION=false` disables the
verification gate for a private development deployment. If verification is
required and SMTP is absent, the API refuses to start instead of silently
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
and TLS SMTP. It does not persist queued jobs through a restart; failed or
dropped emails can be requested again. Durable delivery, retry backoff and
incident email notifications are planned for Phase 5C. An accepted reset request
is not a guarantee of email delivery. For a public launch configure provider-side
quota, deliverability (sender verification, SPF/DKIM), monitoring and abuse controls.

Run `npm --prefix backend test` to test verification, expiry, replay,
concurrent redemption, session invalidation, account isolation and email
configuration with simulated delivery. The SMTP provider itself must still
be configured and tested before public use.

## Live SMTP smoke test (your own inbox)

From the repository's backend directory, with Node 24+, install dependencies
with `npm ci`, set the private SMTP variables above in `.env`, then run
`npm run verify:account-email`. It sends test emails only to your configured
MAIL_FROM inbox and uses a disposable in-memory account/database, no external
infrastructure, no AI, and no production data. Copy fresh verification and reset
links from the inbox into the local terminal when prompted (do not share them
or click them). Confirm the final password-change alert. The script checks
login gating, both one-time links, password rotation and session revocation.
It exits nonzero if any check fails or a prompt times out; no credentials are
printed by the script. The localhost link is intentionally for copying only.
