# S3-UIX-04 — HR high-fidelity specification and developer handoff

**Issue:** [#87](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/87)

**Fidelity:** High-resolution PNG screen board, an SVG vector board, and this field and interaction contract; static design artifacts, not implemented UI. No Figma file is included.
**Coverage:** Departments, Jobs, Employee fields, separation status, Standard User, and `view_job_history` states. Includes role-based active/retained-deleted history visibility, Status/Stamp metadata, and conditional Restore. Add/Edit/Delete remain independently gated.

## Viewable high-fidelity board

[Open the HR high-fidelity SVG board](./s3-issue-87-hr-hifi-board.svg).

[Open the HR high-fidelity PNG board](./s3-issue-87-hr-hifi-board.png).

![HR high-fidelity screen set](./s3-issue-87-hr-hifi-board.png)

## Source and visual direction

**Current checkout:** No Department, Job, or Employee route is present in `app/`; PR #206 contributes a static design board and handoff only. These artifacts specify a proposed experience, not shipped behavior.

**Visual direction:** Follow the Hope UI tokens documented in [s1-uix-04-hifi-handoff.md](./s1-uix-04-hifi-handoff.md): warm off-white page and surfaces, ink text, purple actions/focus, muted dividers, DM Sans body, and Cormorant Garamond headings. Fields and filters are 46px high; every actionable target is at least 44px; keyboard focus uses the existing 3px ring; status is written as text. No FiveStack assets are used. The Student Guide PDF is not in this checkout; this revision follows the owner-supplied §2.3 p.4 and §3.8 p.16 role/permission rules.

## Screen and component contract

| Screen | Proposed hierarchy | Key controls / fields |
|---|---|---|
| Departments | Breadcrumb → title/Add → search/status filter → result count → table/cards | Department Code, Name, Status; Add/Edit/Archive/Restore by right |
| Jobs | Same catalog template | Job Code, Description, Status; same action rules |
| Employees | Breadcrumb → title/Add → search/gender/status filters → list | Employee No., Name, Current Job, Department; Admin status/actions differ from User view |
| Employee form | Add/Edit dialog or mobile sheet | Employee No., Last Name, First Name, Gender, Birth Date, Hire Date, Separation Date |
| Employee profile | Back → identity/status → employment and personal sections → current assignment → history access | Birth date is sensitive; `sepDate` communicates separated/not separated; separate View Job History control |
| Job History | Employee context → Current assignment → Past assignments newest-first → Add/Edit affordances | Effective date, job, department, and salary fields; viewing history and saved salary values both require `view_job_history` |

### Data-field contract

The field names and constraints below come from [`20261118_hope_base_tables_and_sample_data.sql`](../../supabase/migrations/20261118_hope_base_tables_and_sample_data.sql). They describe the checked-in database schema; any stricter product validation needs an explicit business rule.

| Screen | Field | Type / schema constraint | Design treatment |
|---|---|---|---|
| Employee | Employee No. (`empno`) | `VARCHAR(5)`, required primary key | Required text field on create; read-only on edit. |
| Employee | Last Name (`lastname`) | `VARCHAR(15)`, nullable | Text field; schema does not define requiredness. |
| Employee | First Name (`firstname`) | `VARCHAR(15)`, nullable | Text field; schema does not define requiredness. |
| Employee | Gender (`gender`) | `CHAR(1)`, nullable; `M` or `F` when supplied | Labeled select with the two schema values. |
| Employee | Birth Date (`birthdate`) | Nullable `DATE` | Date field; sensitive and omitted unless authorized. |
| Employee | Hire Date (`hiredate`) | Nullable `DATE` | Date field. |
| Employee | Separation Date (`sepDate`) | Nullable `DATE` | Blank means “Not separated”; a date means “Separated” with the date shown. This is separate from archive/delete state. |
| Job History | Employee No. (`empNo`) | Required foreign key to Employee | Derived from employee context; not editable in the history form. |
| Job History | Job (`jobCode`) | `VARCHAR(4)`, required foreign key | Labeled job selector. |
| Job History | Effective Date (`effDate`) | Required `DATE` | Labeled date input; duplicate `(empNo, jobCode, effDate)` is invalid under the primary key. |
| Job History | Department (`deptCode`) | Nullable `VARCHAR(4)` foreign key | Labeled department selector. |
| Job History | Salary (`salary`) | Nullable `DECIMAL(10,2)`, minimum `0` | Two-decimal numeric input only on an authorized Add/Edit action. Reading saved values requires `view_job_history`; currency is not defined in the schema. |

Schema requiredness is not a complete product validation spec. In particular, the schema permits empty names and dates; confirm any stricter requirements before implementation.

## Visible role and permission states

- **Admin/Superadmin with `view_job_history`:** Show active and retained soft-deleted history rows, with Status and Stamp metadata.
- **Restore:** Show Restore for a retained archived row only when `delete_job_history` is granted. This is a mutation right and does not grant read access.
- **Board action example:** The Admin/Superadmin screenshot heading lists `view_job_history`, `add_job_history`, and `delete_job_history` for this example; hide Add entry or Restore when its corresponding right is absent.
- **Standard User with `view_job_history`:** Show active history only, including saved salary values allowed by the view right. Omit archived rows, Status/Stamp metadata, and Restore.
- **Standard User with profile view:** Active-only directory, visible “View” actions, and no status-scope or lifecycle controls unless the matching right exists.
- **Standard User without profile view:** Omit “View” and deny the profile route; do not expose profile fields through a hidden control.
- **`view_job_history` granted:** This right governs all history and saved-salary reads. Admin/Superadmin can see retained deleted rows; Standard Users see active rows only. Add/Edit/Delete remain separate mutation rights.
- **`view_job_history` absent:** Return no history rows or saved salary values through the UI, API, profile, or aggregate payloads. Add/Edit/Delete rights do not grant read access.

The seeded HR rights include `view_job_history`, `add_job_history`, `edit_job_history`, and `delete_job_history`, with no separate salary-view right. Issue #100 applies the history-view rule to salary queries as well. A write right, including `delete_job_history`, does not permit fetching existing history or salary. The seed has no independent employee-profile read right; this design does not define a new one.

**Form treatment:** use a titled dialog with persistent labels, required markers plus text, immutable codes/IDs on edit, Cancel, and a descriptive primary action. On mobile, use a full-height sheet or page. Do not prefill a saved salary without `view_job_history`; a corresponding write right governs whether Add/Edit is available. Confirm destructive archive/delete in a named dialog with the employee or record identity and reversible-state language; never use separation date to represent deletion.

## Interaction, roles, inactive/error/empty

- Default lists to Active. Show Active / Inactive / All only with the matching right; Standard Users see active-only data. Hide unauthorized controls and data, and enforce access in the trusted API and RLS.
- Row actions: Profile/View if permitted; Edit and Archive on active rows with matching rights. Restore on a retained archived history row requires `delete_job_history`. Status and Stamp are visible only in the Admin/Superadmin history view.
- Loading: card/table skeleton and live status. Empty dataset: explanatory text and conditionally permitted Add action. No matches: clear search/filter. Fetch error: inline alert and Retry. Save errors remain in the open form; success uses an announced status and refreshed list.
- Invalid values are marked at field level and in a concise form summary. For employees, distinguish optional separation date from archive/deletion; never equate a separated employee with a deleted row.
- History panel: loading, no entries, access denied, and API error states are distinct. Without `view_job_history`, return and show no history rows or salary values. With view access, Admin/Superadmin see retained deleted rows; Standard Users see Active rows only. Do not show guessed content in a failure state.
- On dialog open, move focus inside; keep Tab/Shift+Tab within it; Escape or Cancel closes a clean form and returns focus to its opener. If edits are dirty, ask before discarding. Keep destructive actions separate from the primary save action.
- Use action labels that state the result (“Save employee”, “Save history entry”, “Archive employee”). Keep keyboard order aligned with visual order; Enter activates the primary form action and Space/Enter activate buttons.

## Privacy and accessibility

Employee birth date and job-history salary are sensitive. Keep them out of list summaries, incidental previews, browser titles, URLs, telemetry and printed surfaces unless the applicable view right permits disclosure. Redaction must happen before data reaches the client; hiding a column is insufficient.

Use semantic landmarks and heading order, persistent labels, captions/scoped table headers, at least 4.5:1 text contrast, non-color status labels, visible unobscured focus, keyboard-only operation, field errors linked with `aria-describedby`/`aria-invalid`, and polite status announcements. Inputs and filters are 46px high; every link, button, tab, and row action has a hit area of at least 44×44px. The PNG shows a 3px focus ring. Respect reduced motion. At 320px, stack filters and profile fields, wrap action groups, and switch dense tables to labeled cards or a contained horizontal-scroll region; never force body-level horizontal scrolling.

Apply the related dialog findings from the [S1-UIX-05 usability review](../ui/s1-uix-05-usability-review.md): contain keyboard focus, support Escape/Tab handling, confirm before discarding unsaved changes, show clear success/error feedback, and keep destructive actions visibly separate. The original review covered adjacent product surfaces; it is a pattern reference, not evidence that HR screens were tested.

## Developer handoff

**Implementing issues:** [#77](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/77), [#80](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/80), [#84](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/84), [#88](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/88), [#91](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/91), [#93](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/93), [#96](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/96), [#100](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/100).

This is a proposed UI contract, not an implementation or permission grant. The PNG is a static review artifact; the SVG is the editable vector source. No Figma file or implemented screen is included.
