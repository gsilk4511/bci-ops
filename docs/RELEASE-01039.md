# BCI Operations v0.10.39 | Manage Records work order editor

Includes the v0.10.38 label fix. Go to **Work Orders → Manage Records → Edit**. The form shows billing client, project, name, optional tag and scope. Selecting another client narrows the project picker; it does not change the client assigned to the original project or its other work orders. A move preserves the order ID, assigns the next number at the destination, and reserves the old number on the original project. Custom names are retained unless edited and shown under the compact label.

Moves require an unapproved draft without activity or linked records and an open destination project. An incompatible pricing override must be removed before moving. Signed scope is handled through change orders; closed-out and billed orders allow tag-only edits. This does not change customer details or either project’s client assignment, reset approvals, or alter payroll, invoice or mail configuration. The only extra stored data is optional work-order metadata and a sequence high-water mark on the original project after a move; no SQL migration.

## Work order status

The **Invoice Staged** badge and filter show work orders in a prepared packet that the office email provider accepted for sending. Preparation alone, a rejected send, or an unconfirmed initial attempt does not stage an order. An unconfirmed resend cannot erase a prior accepted handoff. This is not a delivery receipt. The badge is visible to users with access to the billing packet. Linking the QuickBooks invoice changes the bucket to Invoiced or Paid as before; pricing and unbilled totals are unchanged.

Desktop and mobile show labeled colors for Awaiting Signoff, Released, Corrections Requested, Ready for Review, Reviewed, Invoice Staged, Invoiced, Paid and Closed. Status sorting uses the displayed stage.
