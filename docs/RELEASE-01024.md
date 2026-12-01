# BCI Operations v0.10.24 | Work-hours import on regular work orders

Deploy the full source folder with the current configuration and database volumes. Back up first, then verify v0.10.24 by the logo and in /api/health. No new SQL migration from v0.10.23. Prior prerequisites and release details are in RELEASE-01023.md; this release supersedes its internal-order requirement.

Open an ordinary released work order and choose **Actions → Import Work Hours** as a payroll administrator. Upload the existing Work Hours JSON, preview it, type IMPORT, and save. No new order or project is required. The selected order must be open and not invoiced. Trial/practice mode cannot import.

Import cost comes from the selected hourly service (or the predefined $42/hr App Development and App Testing activities), not a sell price from the file. Imported entries appear in the app’s journal and Direct job cost. They do not add client charges or show up in client-facing labor summaries, invoices, or printed work orders. Normal billable entries are unaffected. Estimated entries and entries dated in locked payroll periods do not enter payroll exports. No duplicates are introduced by reuploading the same file. Do not roll back to an older app against data containing imports to regular work orders; restore a pre-import backup if an older build is required.
