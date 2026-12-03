# Project 2 Release Notes

Prepared December 2, 2026. This describes the Project 2 release candidate, including
the UI refresh and system-test milestone. It is not a claim that every feature has
been accepted on the deployed service. No release tag is assigned by this PR.

## New features and MMF status

The six entries below follow the team's Topic/MMF document. **Complete** means the
feature is implemented with automated coverage; production acceptance is separate.
**Partial** means a required capability or verification step remains outstanding.

| MMF                                      | Status   | Current behavior                                                                                                                                                     |
| ---------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Personal calendars                    | Complete | Create, view, rename, recolor, and delete an owned calendar; enforce one active personal calendar per user.                                                          |
| 2. Shared calendars and ACLs             | Complete | Group calendars, owner/editor/viewer roles, email-based invitations, acceptance/declining, membership management, and leaving. API permission checks enforce access. |
| 3. One-time and all-day events           | Complete | Create, read, edit, and delete timed/all-day events with field validation, time zones, and conflict handling.                                                        |
| 4. Recurring events                      | Complete | Preview and save daily, weekly, selected-weekday, and monthly series; stop by count or inclusive end date; edit/delete the whole series.                             |
| 5. Non-Gregorian events and recurrence   | Complete | Gregorian, Umm al-Qura Hijri, and Malayalam source-date inputs; preserve source dates and expand occurrences into Gregorian time for display.                        |
| 6. Mobile synchronization through CalDAV | Partial  | Setup controls and two-way protocol are implemented. iPhone two-way sync is confirmed. **PENDING:** Android/DAVx5 tests and remaining device verification.           |

Additional features include a Fluent UI calendar workspace with day/week/month/
schedule views, theme and reduced-motion preferences, ICS downloads, read-only
subscription links, sign-out, token refresh, and session recovery after reload.

## Bug fixes since earlier Project 2 milestones

- Preserve non-Gregorian source dates while editing; keep saved-series expansion
  consistent with recurrence preview and handle short months/year rollover.
- Highlight the selected calendar view immediately, including while hovered.
- Show member emails rather than internal user IDs and keep those emails after
  membership changes.
- Confirm leaving/declining before changing membership and clear an obsolete
  decline confirmation if the recipient accepts instead.
- Preserve drafts on failed saves and token refresh, prevent duplicate submissions,
  and ignore canceled or obsolete requests.
- Recover expired access tokens, clear saved credentials on sign-out, and retain
  local sign-out even if provider revocation fails.
- Stabilize browser tests around Fluent UI dialogs, calendar loading, event edits,
  and rerenders; exercise the built application against the real local stack.

## Known bugs, defects, and missing functionality

- **CalDAV acceptance remains incomplete.** A teammate confirmed successful
  iPhone-to-Calfinity and Calfinity-to-iPhone synchronization. Android/DAVx5
  verification and the remaining device checklist are still pending.
- The calendar grid uses Gregorian dates. Hebrew display/conversion from some
  testing-plan examples is not implemented; those cases are documented as gaps in
  the backend [test-plan mapping](https://github.com/bp4k/calfinity-backend/blob/main/TEST-PLAN.md).
- Recurrence is bounded (500 occurrences by default). Single-occurrence edits,
  exceptions, arbitrary RRULEs, and unbounded series are unsupported.
- Non-Gregorian recurring events are projected to CalDAV using Gregorian RDATEs;
  their date/metadata edits must be made as whole series in the web app.
- Malayalam conversion uses Time4J's Malayali variant and may differ from printed
  almanacs by a day; Hijri uses Umm al-Qura rather than every Islamic variant.
- Frontend calendar settings are owner-only, while the backend permits editors to
  update a calendar's name/color. This permission-policy difference is unresolved.
- Sessions are saved in localStorage. Sign out on shared devices. Application
  sign-out does not guarantee termination of the identity provider's browser SSO
  session; existing access JWTs remain valid until expiry.
- Google Calendar API sync and an AI scheduling assistant are not implemented and
  are outside the six selected MMFs, despite appearing in early planning material.

## PENDING DEVICE VERIFICATION - fill in before final release

A teammate has confirmed that changes made on an iPhone synchronize to Calfinity
and changes made in Calfinity synchronize back to the iPhone. This records the
reported successful two-way sync test; the device/OS/app versions, tester, test
date, and screenshots have not yet been supplied. **Android/DAVx5 is not tested.**

The remaining checklist covers discovery, create/edit/delete in both directions,
whole-series edits, projected non-Gregorian events, viewer restrictions, stale
writes, revoked app passwords, and persistence after reopening. Record detailed
results for scenarios not covered by the reported sync test, and list any failures
as known defects above.

| Client                | Device / OS / app version | Tester and date | Results / evidence                                       | Final status |
| --------------------- | ------------------------- | --------------- | -------------------------------------------------------- | ------------ |
| iPhone Apple Calendar | **TO FILL IN**            | **TO FILL IN**  | Phone-to-Calfinity and Calfinity-to-phone sync passed    | Sync passed  |
| Android with DAVx5    | **TO FILL IN**            | **TO FILL IN**  | **TO FILL IN:** both sync directions and scenarios above | Not tested   |

Change MMF 6 to Complete only after both clients pass and evidence is linked. Copy
actual results into the [Project 2 Report](https://bp4k.github.io/calfinity-backend/).

## Validation and release links

Component/API-client tests use Vitest and React Testing Library. Seven Selenium
system cases cover valid/invalid login, event creation/persistence/edit/deletion,
and five loads of 100 stored events. These do not establish phone compatibility.
Run commands are in the [Install Guide](INSTALL_GUIDE.md). Use the current
[GitHub Actions results](https://github.com/bp4k/calfinity-frontend/actions) for actual
pass/fail evidence; this document does not invent measurements or test outcomes.

[Live app](https://calfinity-frontend-760370691478.us-east1.run.app) |
[Project 2 Report](https://bp4k.github.io/calfinity-backend/) |
[Backend release notes](https://github.com/bp4k/calfinity-backend/blob/main/RELEASE_NOTES.md)
