# BCI Operations native sign-in design

Status: opt-in staging pilot; not approved for production cutover. The existing
Cloudflare Access flow stays in place until its replacement passes the cutover
checks. Microsoft, Cloudflare Access, email codes, and public self-registration
are not dependencies of the proposed staff login. Cloudflare Tunnel may remain
a transport if desired; it is not an identity provider in native mode.

## Staff and administrator flow

1. An administrator authorizes the person and their existing role in Team,
   then issues an expiring, one-time enrollment invitation tied to that
   specific account. Deliver a one-time link to the verified staff mailbox through the configured invoice mail
   provider; the login flow never sends login codes. No sign-in or URL log contains
   the invitation secret.
2. The invitee creates a passphrase and pairs a time-based authenticator.
   Display the QR and the same raw Base32 key below it with a **Copy setup key**
   button and manual text selection. Verify a current six-digit code before
   enabling login. Show the key during enrollment only. Keep it out of status
   and profile responses, browser storage, caches, audit records and logs.
3. Everyday login is email and passphrase, then a fresh authenticator code.
   Only completing both steps creates an operational session. No email OTP,
   legacy cookie, password-only mode, or standing bypass for administrators.
4. If someone loses their authenticator, an authorized administrator verifies
   their identity outside the app, then initiates a limited re-enrollment.
   A recovery code, if retained, cannot open the app: it may only authorize
   re-enrollment under the defined recovery policy. Invalidate old sessions,
   pending challenges and the old key during recovery. Staff must verify the
   replacement authenticator before regaining access. Protect privileged
   changes, including account recovery and document email settings, with
   a recent fresh TOTP check.
5. Sign out of BCI Ops only. Removing or disabling someone in Team revokes
   access immediately, including active sessions; retain their work and audit
   history.

## Server and migration boundaries

- Add a separate, explicit native browser authentication mode. Do not accept
  proxy identity headers or an incoming Cloudflare identity in that mode.
  Expose only the sign-in, enrollment and recovery entry points before
  authentication. Enforce an active Team role on protected reads and writes.
- Link credentials to a stable internal staff identifier. Audit any
  normalized duplicate email or ambiguous binding before enrollment; never
  auto-link an unverified login to an existing staff account by typed email.
  Existing Cloudflare-bound password/TOTP records and signed cookies are not
  portable by changing an environment flag. Keep them intact for rollback
  and enroll on the new identity path rather than copying credential secrets.
- Reuse the verified password-hashing and authenticated encryption primitives
  where applicable. Give password, pre-authentication and signed-in sessions
  separate purposes and cookies. Store opaque session and invitation
  digests, encrypt TOTP keys, use HTTPS-only HttpOnly cookies, validate request
  origin, and use generic login failures. Bound password hashing, throttle
  by account and source without trusting an unconfigured proxy header, and
  consume accepted TOTP counters and invitations atomically.
- Bootstrap two named administrators from the trusted deployment console
  with short-lived, one-use enrollment tokens; never publish a bootstrap
  route or provision a default password. Rehearse recovery before cutover.
  Protect the encryption key and a database backup independently.
- Keep Calendar Sync's private service authentication, outbound email,
  team/record permissions, and operational data unchanged. Keep the optional
  machine agent on its separately protected perimeter until it has its own
  replacement, or disable that feature explicitly if it is not required.
  Disable any unnecessary Cloudflare roster sync in the pilot only after
  checking the deployment and optional workloads.

## Cutover checks

Use an isolated staging instance and disposable data. Test mobile and desktop
enrollment with QR and manual key, app login, expiry, offboarding, and recovery
with both admin and crew roles. Verify that a wrong or replayed code, expired
invite, password alone, guessed identity, disabled account, and old browser
session cannot read or mutate an operational record. Validate that the private
Calendar Sync connection continues working and that sensitive settings still
require recent verification. Verify the real HTTPS proxy boundary and
sign-out, including a reopened tab. Back up before migration and rehearse
restoring the old deployment and Access gate before switching production.

## Staging pilot configuration

On an isolated MariaDB-backed staging copy, apply the existing User Security
migration. Back up the database and configuration first; retain the old
deployment and Cloudflare Access gate as rollback. Configure:

```dotenv
APP_AUTH_MODE=native
BCI_USER_SECURITY=required
BCI_APP_SIGNIN=off
BCI_ADMIN_EMAILS=first-admin@example.org,second-admin@example.org
PUBLIC_ORIGIN=https://your-exact-staging-origin.example.org
BCI_MFA_ENCRYPTION_KEY=<existing encrypted-state key, or new 32-byte key on a fresh database>
```

Leave the existing invoice mail provider and credentials unchanged. Native
account email shares the approved invoice **sender** and works with either
`BCI_WORK_ORDER_EMAIL_PROVIDER=microsoft365` (Microsoft Graph) or `smtp`.
If an approved sender is selected in User Security, account email uses that
selection. Office invoice recipients are never copied on account emails;
each message goes only to the selected Team address. No new mail credentials,
Entra application, or Microsoft sign-in are needed. A mail configuration
problem prevents invitations and resets from sending but does not block
startup or password-plus-authenticator sign-in for enrolled users.
`BCI_WORK_ORDER_EMAIL_ENABLED` still controls document sending only.
Keep `BCI_SIGNIN_EMAIL` off: native sign-in does not send login codes. Only use this mode
over HTTPS with the origin restricted to the intended proxy. The private
BCI calendar listener remains on its existing dedicated Docker network.

From the trusted deployment console, in the container with the configured
environment, run the bootstrap command for each of the two named deployment
admins, replacing this example address:

```sh
node scripts/invite-native-admin.js first-admin@example.org "INVITE first-admin@example.org"
```

Complete both enrollments before attempting to sign in. The invite expires
after 24 hours and sets both the password and TOTP. Enroll existing Team
accounts individually rather than moving Cloudflare credentials into native
mode. **Team → Teammates → Send setup invite** is available after the
teammate is added and active. Once enrolled the row shows **Reset password**
and **Reset authenticator**. Reset links expire after 30 minutes. Password
reset still requires the current authenticator; authenticator reset still
requires the current passphrase. Successful reset revokes that account’s
sessions and pending links. A fresh authenticator setup replaces recovery
codes; password-only resets leave the existing codes and authenticator
unchanged. A signed-in user can regenerate recovery codes in User Security
after proving a fresh authenticator code. If both factors are lost, use a separately verified admin recovery
procedure rather than chaining the resets to bypass both factors.

Do not switch the live host or remove its Access policy until the staging
checks above pass with the actual TLS proxy, mail provider and MariaDB.
