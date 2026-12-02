# BCI Operations v0.10.25 | Work Orders sorting and status filters

Replace the app source after backing up the current build and database. Preserve the active Compose configuration, secrets and database volume. Rebuild the app and verify v0.10.25 in /api/health. No database migration from v0.10.24.

Open Work Orders. A fresh app load starts on Active (Released only) and sorts by ascending project number and ascending work order number inside each project. Reversing project order keeps WO1 above WO2 inside the group. All shows every work order your account can see, including drafts and work awaiting review; unpaid invoices are under Invoiced and paid or closed work is under Closed / paid. The filters and sort controls work in both desktop and compact mobile views. No records are changed.
