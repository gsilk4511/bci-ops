# BCI Operations v0.10.23 | Combined build prompt

Start from the v0.10.22 full source release. Keep existing stored IDs, permissions, approved payroll, and issued invoices intact. Ship a complete source ZIP and a separate private time-import JSON.

1. Make the BCI logo perform a full browser reload. Restore the tab and accessible open work order, project or customer portal. Warn before discarding open edits.
2. Make the mobile Work Orders list a one-line summary per record. Show notes and an Open Work Order action when the row is tapped, leaving desktop behavior in place.
3. Add Update from Defaults to pricing profiles with a preview, support for refreshing default-derived prices, and the option to explicitly reset custom prices. Never overwrite existing journal and invoice prices as a side effect.
4. Put filters first in Log Materials; move search into that area and remove redundant top controls. Give permitted users a targeted Edit Price action for the applicable assigned profile or catalog default. Keep draft state and filters while they edit.
5. Add employee Payroll Preview and Work History by pay period, defaulting to the inferred current period with a date selector and lookback. Show matching payroll totals, underlying entries and scoped work-order links. Keep the five-week view and respect locked snapshots.
6. Require a short project abbreviation for new manually created projects and allow adding it to existing projects. In-app work-order labels use **26-042 : BETA : WO1**, or **26-042 : WO1** before backfill. Preserve stored titles, identifiers and issued documents.
7. Add Actions → Import Work Hours for payroll administrators on open internal work orders. Preview, confirm and add dated journal rows without doubling an import. Preserve approved or paid payroll; show locked dates as journal addenda and keep estimates out of all pay runs. The private upload names Randy as the employee, uses reconstructed dates and short changelog notes, and assigns the six hours he reported for November 30 instead of the previous estimate. Split time by App Development and App Testing at $42/hr internal cost; never bill this internal work.
