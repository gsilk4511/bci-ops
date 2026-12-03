# BCI Operations v0.10.37 | Work order tags

Built on the verified v0.10.36 release. No database migration, new permissions, or deployment settings required.

- **New Work Order → Work order tag (optional):** Choose Audio, Access Control, Security, Cameras or Relabel, or type a short custom tag (up to 32 characters).
- **Actions → Edit Work Order Tag:** Administrators with work order editing access can change the tag, even after closeout or invoicing. Save it blank to remove it.
- The current project abbreviation and work order number remain in place, e.g. `24-048 : TCWILLISTON : WO3 - Relabel`. Work Orders, work order details and the work order links on Projects and Dashboard display the tag. Untagged records look the same.
- The tag is internal display metadata. Signed scope, work order IDs and titles, print and email PDFs, invoices, and payroll are unaffected. Existing Microsoft 365/SMTP and deployment configuration are unchanged.
