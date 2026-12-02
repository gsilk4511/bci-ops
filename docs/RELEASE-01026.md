# BCI Operations v0.10.26 | Inline field journal notes

Deploy the full source folder with the current server configuration and database volume. Back up first. Verify v0.10.26 next to the logo and in /api/health. No new SQL migrations.

In a released work order, use **Actions → Edit Notes**, change a note, and save it beside the text box. Choose **Actions → Done Editing** to leave. Only the author can use this notes-only action; legacy entries without an author fall back to the recorded account. The existing separate Edit Work Order permissions remain unchanged. Corrections show up in the journal and newly printed work orders, without changing an existing invoice, payroll or closeout snapshot. On conflict, copy the draft if needed, undo the unsaved edit, then refresh and review the current note before trying again.
