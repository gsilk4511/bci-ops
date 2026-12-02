# BCI Operations v0.10.36 | Office email and Profile intake

Built on v0.10.35 and Greg’s backend update. No database migration or mailbox settings changes.

- Billing always shows the office email action. Open it for the remaining requirements or review the recipient and matching PDFs. A previously accepted send can be explicitly re-sent before linking a QuickBooks number; its message identifies it as a copy. Pending and unconfirmed sends are blocked to prevent duplicates.
- Service Desk navigation, the desk workspace, and desk-only dashboard cards and alerts are retired. The Dashboard’s review queue stays and review alerts open the work order directly. Existing records and server-side mail linkage are not deleted.
- My Time & Profile shows Microsoft 365 intake status, queued mail, sync, and billing-client assignment for authorized users. This is the existing intake connection, not the outbound document mailbox. RSS is not included.
