# Microsoft 365 email intake and phone notifications

## Mailbox setup

Create a dedicated Exchange Online mailbox and a single-tenant Microsoft
Entra application with a client secret. Have your Microsoft 365 administrator
grant the application the Exchange Online RBAC role **Application Mail.Read**
scoped to that one mailbox. Use the Object ID of the enterprise application's
service principal. An organization-wide Entra Mail.Read grant is additive
and would bypass the mailbox restriction.

After connecting to Exchange Online PowerShell, an administrator can set
the scope using a unique alias for the intake mailbox:

```powershell
New-ServicePrincipal -AppId "<application-client-id>" -ObjectId "<enterprise-app-object-id>" -DisplayName "BCI Operations Intake"
New-ManagementScope -Name "BCI Operations Intake Mailbox" -RecipientRestrictionFilter "Alias -eq 'bci-intake'"
New-ManagementRoleAssignment -App "<enterprise-app-object-id>" -Role "Application Mail.Read" -CustomResourceScope "BCI Operations Intake Mailbox"
Test-ServicePrincipalAuthorization -Identity "<enterprise-app-object-id>" -Resource "<intake-mailbox-address>"
```

Check the intake mailbox is in scope and a different mailbox is out of scope.
Use the actual unique alias in the filter. Confirm the service principal has
no separate broad Microsoft Graph mail grants.

Add these values to the existing deployment environment file:

```dotenv
BCI_MAIL_TENANT_ID=
BCI_MAIL_CLIENT_ID=
BCI_MAIL_CLIENT_SECRET=
BCI_MAIL_ADDRESS=
# Optional ISO timestamp. Default is the first successful sync's startup time.
# BCI_MAIL_START_AT=2026-11-01T00:00:00Z
```

The application reads the dedicated mailbox Inbox. Use its sign-in address for
BCI_MAIL_ADDRESS. The container needs outbound HTTPS to Microsoft login and
Graph. After rebuilding and restarting the container, go to **Tickets →
Email intake → Sync now**. The screen and Team administration show the mailbox,
last successful sync, and error status.

Forward a test email to the mailbox. Forwarded messages and uncertain matches
appear in **Unassigned intake**. Confirm a suggestion or choose a billing
client. If necessary, create a client from the intake screen and then assign
the email. A unique direct sender match creates a ticket automatically.
Replies with the same Graph conversation ID join a single open ticket for that
client. Ambiguous threads create a separate ticket or go to intake.

The application records the sender, recipients, subject, received time,
and up to 100,000 characters of plain-text body. It retains up to eight
non-inline file attachments per email, up to 250 KB each. The original email
and larger attachments are available in Microsoft 365. Sync runs each minute,
with up to four Graph pages per run. The stored cursor and message IDs prevent
repeat import, including after a message's ticket is deleted.

Grant **Triage intake email**, **Tickets View**, and **Create tickets** for
manual assignment. **Read imported ticket email** governs email contents and
attachment downloads after assignment, together with ticket scope.

Microsoft reference
https://learn.microsoft.com/en-us/exchange/permissions-exo/application-rbac

## Outbound work orders and invoice packets with Microsoft 365

Work-order PDFs and office invoice packets can use Microsoft Graph instead of
SMTP. Use a dedicated Exchange Online mailbox and a separate single-tenant
Entra application. Scope **Application Mail.Send** in Exchange Online
Application RBAC to the outgoing mailbox only. Do not additionally grant an
organization-wide Microsoft Graph Mail.Send permission in Entra, because the
permissions are additive. This integration does not need Mail.Read or
Mail.ReadWrite. It is independent of intake and email sign-in codes.

Use the service principal's enterprise application Object ID, not the app
registration's Object ID. For example, in Exchange Online PowerShell (replace
the example alias and IDs):

```powershell
New-ServicePrincipal -AppId "<application-client-id>" -ObjectId "<enterprise-app-object-id>" -DisplayName "BCI Operations Outbound"
New-ManagementScope -Name "BCI Operations Outbound Mailbox" -RecipientRestrictionFilter "Alias -eq 'bci-outbound'"
New-ManagementRoleAssignment -App "<enterprise-app-object-id>" -Role "Application Mail.Send" -CustomResourceScope "BCI Operations Outbound Mailbox"
Test-ServicePrincipalAuthorization -Identity "<enterprise-app-object-id>" -Resource "<outbound-mailbox-address>"
```

Check that the sending mailbox is in scope and an unrelated mailbox is out of
scope, and separately check that the Enterprise Application has no broad
Entra mail grants. Set these values in the deployment's protected environment file:

```dotenv
BCI_WORK_ORDER_EMAIL_PROVIDER=microsoft365
BCI_WORK_ORDER_GRAPH_TENANT_ID=
BCI_WORK_ORDER_GRAPH_CLIENT_ID=
BCI_WORK_ORDER_GRAPH_CLIENT_SECRET_FILE=/run/secrets/bci_outbound_graph_secret
BCI_DOCUMENT_EMAIL_SETTINGS=on
BCI_DOCUMENT_EMAIL_ALLOWED_SENDERS=bci-outbound@example.com
BCI_DOCUMENT_EMAIL_ALLOWED_OFFICES=billing@example.com
```

Use the sending mailbox's actual sign-in address. Mount the Entra secret
**value** in a read-only file outside the repository; see [Secret files](#secret-files).
For a new in-app setup, leave `BCI_WORK_ORDER_EMAIL_ENABLED`,
`BCI_WORK_ORDER_EMAIL_FROM`, and `BCI_OFFICE_INVOICE_EMAIL` unset. Sign in to
User Security, select the approved sender and office recipient, and enable
sending. Choices are saved in the security database.

For an existing setup, verify the three in-app choices were saved before
removing the corresponding environment defaults. Include the sender and
office recipient in the approved lists before removal. If no in-app settings
are saved and no env defaults are supplied, document email is off. The older
environment-only setup remains supported. Switching back to an existing SMTP
setup requires its SMTP settings and its fixed server-side From address.

An incomplete Graph setup disables document email rather than falling back
unexpectedly. The same origin, access checks and user confirmation remain
in place. This sends as the selected mailbox, not the signed-in BCI user. It
starts a new message rather than replying to an imported Outlook conversation.

Graph keeps a copy in that mailbox's Sent Items. Graph's acceptance does not
confirm delivery. Definitive rejections can be retried manually once corrected;
for timeouts or uncertain outcomes, check Sent Items or Exchange message trace
before trying again. BCI Ops does not resend in the background. Graph mode
limits inline attachments to under 3 MB each and a smaller combined request
after base64 encoding. If a packet exceeds the limit, download the PDFs and
send through Outlook. The app does not request additional mailbox permissions
for upload-session drafts.

On staging, use a known internal recipient and confirm the visible From mailbox,
exact PDF attachments, Sent Items copy and accepted status. Keep production
unchanged until that test passes.

- [Microsoft Graph sendMail](https://learn.microsoft.com/en-us/graph/api/user-sendmail?view=graph-rest-1.0)
- [Exchange Online Application RBAC](https://learn.microsoft.com/en-us/exchange/permissions-exo/application-rbac)

## Edit document email in BCI Ops

Set `BCI_DOCUMENT_EMAIL_SETTINGS=on` to opt in after verifying User Security
and the protected administrator's authenticator in staging. Open **User
Security → Document email settings** after a fresh authenticator check.
Only protected administrators listed in `BCI_ADMIN_EMAILS` with a successful
TOTP check in the last ten minutes can read or save these settings. Email
codes or recovery sessions alone do not qualify.

Choose an approved From mailbox and an approved invoice office recipient, or
turn document emailing off. Settings take effect on the next request and are
stored with the security data. Saves get a security audit entry. Existing
env defaults still work without this option. For additional choices, the
server administrator can set `BCI_DOCUMENT_EMAIL_ALLOWED_SENDERS` and
`BCI_DOCUMENT_EMAIL_ALLOWED_OFFICES` to comma-separated addresses. The
configured default addresses are included automatically. Extra senders
are Microsoft 365 only and must be in the Exchange application's assigned
mailbox scope. Removing an address from the server-approved set invalidates
a saved choice; the app will not silently send using another address.

Provider, Entra IDs and secrets, and SMTP credentials stay server-side.
These settings do not affect intake or sign-in codes. In **Email to Office
Admin**, review the fixed office recipient and attachments, then edit the
prefilled subject and message for that send. The app still requires an
explicit confirmation and never sends when saving settings. Refresh any
open email preview if the settings change. Set the settings flag back to
`off` and restart to return to the deployed defaults; saved choices are
retained and will return if you re-enable in-app settings.

## Secret files

The app accepts `BCI_WORK_ORDER_GRAPH_CLIENT_SECRET_FILE` and
`BCI_MFA_ENCRYPTION_KEY_FILE` as absolute paths **inside** the container.
Mount protected files into the app container read-only. Keep the files
outside the repo and image build context, readable only by the deployment
administrator and as needed by the app's container user. Each file contains
just its existing value (a final newline is allowed). For example, a local
Compose override for the app service can mount them like this:

```yaml
services:
  bci-operations:
    volumes:
      - /secure/path/bci_mfa_key:/run/secrets/bci_mfa_key:ro
      - /secure/path/bci_outbound_graph_secret:/run/secrets/bci_outbound_graph_secret:ro
```

Set the path variables in the app environment and remove the corresponding
inline values. Do not set both sources for the same secret. **Copy the exact
existing MFA key; do not rotate it during this move.** Verify the mounted
paths and file permissions in staging, then recreate the app container.
Missing or invalid MFA keys prevent User Security from starting. A missing
or conflicting mail secret disables outbound Microsoft 365 mail without
disabling app sign-in. Keep a separate encrypted backup of the MFA key.

## Phone setup

Install the application dependencies and generate one persistent VAPID key
pair for the deployment:

```sh
npm install
npx web-push generate-vapid-keys --json
```

Keep the private key in the environment file. Use the same key pair across
rebuilds so registered devices continue to work.

```dotenv
BCI_PUSH_PUBLIC_KEY=
BCI_PUSH_PRIVATE_KEY=
BCI_PUSH_SUBJECT=mailto:ops@example.com
```

Set the subject to a monitored contact email. Push delivery uses HTTPS and
requires outbound access to the browser's push service. The application
itself must be served over HTTPS. On iOS or iPadOS 16.4 or later, add BCI Ops
to the Home Screen, open it from there, and sign in. Open **Notifications →
Enable on this device**, then choose **Send test notification**. The test
goes to the device where you tap the button. You can register up to eight
devices per account. Notification settings cover assignment, overdue tickets,
review, and unassigned intake, plus quiet hours in your chosen time zone.

The inbox is available with the **Notifications View** grant. Phone alerts
contain generic text and open an authenticated ticket, intake, or notification
view. Users can mark an alert read. An overdue alert is sent once for a
ticket's current due date. Delivery checks run every 30 seconds and retain
per-device receipts. An offline device is subject to its provider's delivery
limits. Alerts are only shown while their source remains visible and relevant.

Apple reference
https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/

## Verification

Run npm run check and npm test. Automated tests use a simulated Microsoft
Graph response and push sender. On staging, verify that the scoped mailbox
can sync, a forwarded message can be assigned, and an actual registered
phone receives the test notification. The release uses the existing state
storage and requires no SQL schema migration.
