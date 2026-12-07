# Private dispatch calendar sync

BCI Operations 0.10.41 adds an opt-in service for [GCC Calendar Sync](https://github.com/gsilk4511/gcc-calender-sync/blob/main/BCI-DISPATCH.md). The normal browser API, Cloudflare sign-in and database connection are unchanged.

1. Back up BCI Ops and the bridge database/key. On one Portainer Docker endpoint, create a dedicated bridge network and attach only the BCI app and the calendar bridge web/worker containers. Keep their existing networks. Use a unique network alias such as `bci-calendar` for BCI. Do **not** publish the calendar service port or attach Cloudflare Tunnel to this new network.
2. Create a long service token with a cryptographic generator (for example `openssl rand -hex 32`). Store its original value in your password vault for the bridge. Hash the exact token bytes with SHA-256, without a trailing newline. Only the digest goes in BCI's private environment.
3. Add these values to the BCI application's private environment, not to the MariaDB service or tracked Compose file:

   ```dotenv
   BCI_CALENDAR_SYNC=on
   BCI_CALENDAR_SYNC_HOST=0.0.0.0
   BCI_CALENDAR_SYNC_PORT=3110
   BCI_CALENDAR_SYNC_ID=dispatch-pilot
   BCI_CALENDAR_SYNC_ACTOR=<active BCI dispatcher account email>
   BCI_CALENDAR_SYNC_TOKEN_SHA256=<64-character lowercase SHA-256 digest>
   BCI_CALENDAR_SYNC_SCOPE=all
   BCI_CALENDAR_SYNC_ORDERS=<comma-separated BCI work-order record IDs>
   BCI_CALENDAR_SYNC_APPOINTMENTS=<comma-separated existing BCI appointment record IDs>
   ```

   Three-source Calendar Sync groups include all actor-visible scheduled work-order visits and one-time appointments by default. This can include unshared BCI appointments visible to the service account. Turn on three-source mode only if both external calendar audiences are authorized to see that data. Old pilot groups still use the two lists. Set `BCI_CALENDAR_SYNC_SCOPE=allowlist` to require explicit IDs even in three-source mode. Explicitly allowlist pilot work-order records (not their display numbers) and existing appointments. Appointments imported by the connector are tracked automatically. Use an approved BCI administrator if creating/editing appointments is needed; the browser's existing role rules for appointments still apply. The operator must be active in BCI Team and have the relevant access. Work-order record scope is still checked.
4. Restart BCI and test the bridge connection privately before creating a Dispatch group. Test an appointment, a cross-day visit move, and a crew conflict. In BCI's Work Order Schedule, use **Move a saved booking** to move the original visit; unbooking one day and creating a new day intentionally creates a different visit.
5. Leave live writes off until the pilot is verified. Stop the sync worker and remove/disable `BCI_CALENDAR_SYNC` to stop the integration. Appointments already created are not automatically reverted.

The connector cannot reassign crew, change due dates, or create/delete a work order. It can add or remove a scheduled visit on an authorized work order that already has a crew. Calendar records with repeating appointments or unsupported times are held out of this first version. Deletes use a version check and an explicit removal record; disappearing from a time window is not a removal. Keep the shared network isolated: private Docker HTTP does not encrypt traffic.
