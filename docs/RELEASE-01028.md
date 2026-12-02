# BCI Operations v0.10.28 | Calendar appointments

Deploy the full source with the existing configuration and database volume. Back up first; check v0.10.28 in /api/health and beside the logo. No SQL migration is needed. Existing appointments display as non-recurring Business Appointments.

- Calendar → + Appointment requires an event type and defaults to Business Appointment.
- Repeat daily, weekdays, weekly, biweekly, monthly, or yearly through a date up to two years out. Booking times stay Eastern; monthly dates clamp to the last available day, then return to their original day number when possible.
- One click opens the notes preview, a second click (or Open details) opens the complete appointment. Project, vehicle, and work-order links keep their current behavior.
- Administrators can add notes and PDF, PNG or JPEG files (five files, 2 MB total per appointment; 4 MB total for the workspace). Notes and files follow appointment visibility: admins, assigned crew, and Dashboard users only if the appointment is shared. Files come down as private downloads and aren't copied into Outlook drafts.
- Repeating appointments are edited or removed as a series. Existing crew overlap checks cover all occurrences; project and work order schedules still work independently. No Outlook sync, automatic invitations, or notification changes.
