# BCI Operations v0.10.30 | Edit and reopen work orders

Update using the full source and existing configuration and data volume. Back up first. Confirm v0.10.30 in /api/health or the version badge. No migration.

- **Work Orders → open a work order → Actions → Edit Work Order** shows edit controls beside eligible journal entries and an **Edit Work Order Details** button when the office account has edit permission. Order details remain editable before any journal entries exist. Original signed scope remains read-only; use a change order.
- **Actions → Undo Closeout** is available directly on eligible submitted or reviewed work orders for administrators. Enter a reason and confirm to return the order to Released. The prior submission stays in history, and current time, materials, signatures and receipts stay attached.
- Recorded invoices and approved payroll retain their existing protections. The existing Ticket correction workflow remains available under its existing permissions.
