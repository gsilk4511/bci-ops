# BCI Operations v0.10.33 | Invoice packet to office admin

Install the full source with the existing configuration and data volume. Verify v0.10.33 after rollout. No SQL migration. Existing QuickBooks-linked invoices are unchanged.

1. On a reviewed work order select **Create project invoice**, choose eligible work, layout and any deposit credit, then select **Create BCI Invoice**. The saved BCI reference is not a QuickBooks reference. The work orders stay reviewed and unbilled, and no deposit is applied yet.
2. From the saved packet or **Invoices → BCI invoices awaiting QuickBooks**, inspect the invoice PDF and each work-order PDF. **Email to Office Admin** shows the configured recipient and checklist before sending. It attaches one invoice PDF plus one PDF per included work order. If email is not configured, open or download each PDF and hand it off manually.
3. The office uses the invoice PDF to enter the billing details in QuickBooks and attaches the work-order PDFs in the QuickBooks invoice email section. In BCI Operations the office reopens the packet, enters the QuickBooks number once, and chooses **Record QuickBooks Number**. This links every included order and records any deposit credit. Nothing writes directly to QuickBooks.

## Outbound setup

Set `BCI_OFFICE_INVOICE_EMAIL` to the approved office recipient in the private deployment environment, plus the outbound settings and exact public origin described in [v0.10.32](RELEASE-01032.md). Do not commit the environment file. The address is server-configured, not entered on each send. SMTP acceptance is not a guarantee of inbox delivery. No automatic retries or duplicate sends; if acceptance is uncertain, check with the office. Changed work orders invalidate old packets. Before discarding and rebuilding a packet already sent, coordinate with the office to avoid duplicate QuickBooks work.

No new payment, billing or email happens merely by preparing or printing the packet.
