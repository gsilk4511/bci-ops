# BCI Operations v0.10.35 | Office packet print parity

Built from Greg’s updated v0.10.34 source. No database migration or mail settings changes.

- Billing → Print detailed invoice PDF for a prepared invoice opens the actual PDF the office receives.
- The office email review links open the actual invoice and work-order attachments. The invoices retain the selected layout and use the regular print columns. Work orders retain the printed journal layout, scope, and billing summary.
- Existing SMTP and Microsoft 365 settings and the recipient confirmation remain unchanged. Validate with a synthetic work order rather than a previously sent invoice.
