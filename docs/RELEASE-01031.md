# BCI Operations v0.10.31 | Journal-first work orders

Back up and update using the full source, existing configuration, and data volume. Confirm v0.10.31 in the version badge or /api/health. No migration.

- Open a work order: Original field journal first, Approved scope above Receipts, primary contact and Open project inside scope. The drawn signature is not shown on screen; approval remains on file and the standalone work-order print retains its previous layout. Empty Change Orders disappear; create one in Actions when applicable.
- Actions → Edit Time: staff can correct their own labor or travel hours and notes. The inline note-only editor does not change frozen payroll or invoice data. Payroll hours cannot be changed by staff while the period is locked.
- Actions → Edit Work Order (admin): edit permitted details and journal rows. Signed scope still uses a change order. Review is required again after changes to reviewed time. Invoiced orders remain protected.
- From an affected row: Unlock Payroll, enter a reason, and confirm that payroll hasn't been submitted or paid outside BCI Operations. The prior approval remains in audit history. Edit the entry, then select Review & Relock Payroll, check the regenerated totals and confirm overtime before approving. Confirmed-paid payroll uses a separate adjustment. Nothing in this flow submits or updates QuickBooks.
