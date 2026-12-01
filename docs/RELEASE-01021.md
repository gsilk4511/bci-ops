# BCI Operations v0.10.21 | Full source release

## Greg: deploy

1. Back up the active source and MariaDB. Extract the ZIP and use its one top-level `source/` folder as the app build context. Keep the real Compose and environment files, credentials, volume, database, hostname and network. Never reseed an existing database.
2. No new migration is needed for this update. If upgrading from before the guided Estimates release, verify the existing drawing-storage prerequisite in [v0.10.20 deployment notes](RELEASE-01020.md).
3. Set the app image tag to `bci-operations:0.10.21`. Rebuild and recreate only the app service, using the actual Compose filename and service name for your stack:

```sh
docker compose -f compose.bci-operations-fixed.yml config --quiet
docker compose -f compose.bci-operations-fixed.yml up -d --build --no-deps --force-recreate bci-operations
docker compose -f compose.bci-operations-fixed.yml exec -T bci-operations node -e "fetch('http://127.0.0.1:3100/api/health').then(r=>r.json()).then(console.log)"
```

4. Verify v0.10.21 in health and by the logo. On staging, use disposable accounts and periods to test staff entry, admin entry, unpaid reopening, paid lockout, and reapproval. Do not test on live payroll. For rollback, restore the prior app image without blindly restoring an older database. Reopened runs stay out of the active run list and remain archived in the app data.

## Randy and crew

- Click the **BCI logo** to refresh live data without leaving the current tab. Close or save an open form first.
- **Payroll → Approved pay periods → Reopen period**. Use this only if the approved payroll has not been submitted or paid in QuickBooks or elsewhere. Select the exact date range, enter a reason, confirm the checkbox, and type **REOPEN**. Correct the entry, then **Review period** and approve again. A paid run requires an adjustment, not reopening. BCI Operations does not cancel or change QuickBooks payroll.
- **My Time & Profile → Add Time Off or Shop Time**. Holiday, Vacation / PTO and Sick requests require approval. Shop / office time needs a note and goes directly to payroll without customer charges. For task-level tracking, use an internal work order instead and do not enter the same hours twice.
- **My Time & Profile → Team directory → expand employee → click profile photo → Add Time for Employee**. Admin entries use the employee's account. Recorded Vacation and Sick deduct from that employee's balance; Holiday does not. Previously approved leave and payroll records are preserved.
