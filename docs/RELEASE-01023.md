# BCI Operations v0.10.23 | Staging release

Upgrade with the complete `source` folder. Keep the deployed environment configuration, storage and database credentials, and back up staging before replacing the build. Use a new image tag and confirm v0.10.23 in the header and `/api/health`. No new SQL migration is required if already on v0.10.22. If jumping from an older release, apply any pre-existing migrations it requires, including estimate drawing storage. The old build does not understand every new record flag; do not point an older build at data that contains imported hours without restoring the pre-import backup.

## Release acceptance

- BCI logo: refresh reloads the whole document; the same user returns to the selected accessible view. An open form or payroll draft prompts before discarding. The push worker does not cache app pages.
- Mobile Work Orders: collapsed one-line rows, notes on tap, Open Work Order inside. Desktop layout unchanged.
- Project Abbreviation: required in new project entry flows; edit or fill it in from Project Details for older projects. New in-app display is `26-042 : BETA : WO1`; without an abbreviation, `26-042 : WO1`. Original IDs, stored titles and issued documents are preserved.
- Pricing: Update from Defaults previews catalog-driven changes; explicit custom overrides are retained unless selected. Neither this action nor editing one catalog default from Log Materials rewrites previously logged charges or issued invoices. Material filters and draft remain when opening the focused price dialog.
- Staff: My pay period shows live totals and dated supporting rows and offers earlier periods and a custom date range. Locked periods use their saved approvals. If the current window cannot be taken from a saved period, the app labels its estimate and allows the dates to be changed. The five-week overview remains.

## Import Work Hours

1. Under My Time & Profile choose **New Internal Work Order** in the existing BCI ELITE ADMIN project. Use a scope like “BCI Operations development and testing.”
2. Open the released internal order, then **Actions → Import Work Hours**. Choose the separate hours JSON and click **Preview import**.
3. Activity-tagged files select the services from the file. Otherwise pick the applicable hourly service. The preview lists hours, duplicate rows, payroll disposition and any services it will create. Type `IMPORT` once and press **Import hours**.

The importer requires a payroll administrator with work-order, staff, entry and payroll permissions. Setup of the two predefined services requires catalog create permission. Existing matching services are reused if configured at $42/hr; unrelated or differently priced services are never overwritten. The client charge is always $0 for imported time; $42 is the internal service cost for the predefined activities, not an employee wage override.

JSON format is `bci-work-hours-v1`: a stable `batchId`, one `employeeEmail`, a `basis` of `estimate` or `actual`, and 1–250 entries with stable `id`, Eastern `date` (YYYY-MM-DD), whole `minutes`, and a short `note`. For the App Development/App Testing mapping use `activity: "development"` or `"testing"` on every row. Do not recycle a saved row ID for different time.

Estimated hours stay in the internal journal and project-cost views, not payroll calculation. Verified actual hours in open periods can enter payroll; records dated inside approved or paid periods are journal addenda and do not amend, reopen or pay the prior period. Payroll corrections are separate. A file reupload does not create a second copy of the same entries, including entries on another retained order. The source package contains no personal import data.
