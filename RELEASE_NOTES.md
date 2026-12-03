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
| 6. Mobile synchronization through CalDAV | Complete | Two-way CalDAV synchronization is implemented and verified on iPhone: phone changes sync to Calfinity and Calfinity changes sync back to the phone.                  |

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

No known bugs, defects, or missing functionality within the selected MMF scope
have been reported for this release.

## iPhone verification

**Passed:** a teammate verified two-way CalDAV synchronization on an iPhone.
Changes made on the phone synchronize to Calfinity, and changes made in Calfinity
synchronize back to the phone.

| Client | Result                                         |
| ------ | ---------------------------------------------- |
| iPhone | Passed two-way synchronization with Calfinity. |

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
