# BCI Operations v0.10.32 | Email work-order PDF

Use the full source and existing server configuration and data volume. Verify v0.10.32 on the version badge or /api/health. The build adds PDFKit to npm dependencies; ordinary npm ci or Docker build installs it. No DB migration or server browser needed.

## Send a work order

As an admin, open a customer work order → Actions → Print work order → Email PDF. Use View PDF to check the actual attachment, enter one recipient, review the subject and message, check the confirmation, then Send email with PDF. With outbound email off, View PDF and Download PDF still work. The printable work order remains separate from invoices and approved payroll printouts.

The attachment uses the client-facing journal, including later journal-note corrections, charges, scope, signoff and change orders. It excludes internal cost-only hours and internal financials. The attachment’s PDF layout is generated separately from the browser print layout. The same bytes reviewed in View PDF are attached, and if the work order changes after review, the send is refused until it is reviewed again. Internal work orders and permission preview cannot use the email route. SMTP acceptance does not confirm inbox delivery. Nothing marks the work order billed or paid.

## Optional one-time outbound setup

Set `PUBLIC_ORIGIN` to the exact public HTTPS origin, without a trailing slash. Set `BCI_WORK_ORDER_EMAIL_ENABLED=YES`, `BCI_WORK_ORDER_EMAIL_FROM`, and `BCI_WORK_ORDER_SMTP_HOST`, `BCI_WORK_ORDER_SMTP_PORT` (587 with STARTTLS or 465 with TLS), `BCI_WORK_ORDER_SMTP_USER` and `BCI_WORK_ORDER_SMTP_PASSWORD` in the deployed service’s private environment. Use a dedicated sender or approved relay that supports authenticated SMTP over TLS. These settings do not use the Microsoft 365 intake connector or email-authenticator configuration. Do not commit or share the private env file. Restart the service after setup; test with a synthetic work order and a recipient you own before real customer use. For multiple app replicas, keep requests sticky to one replica: short-lived reviewed PDF copies are stored in that process only.

An uncertain send does not retry automatically. Check the mail server first. The app records acceptance when the provider confirms it.
