# Access Review

Quarterly user access review campaigns that match every account to a real person, flag the risky ones, and prove that revoked access is actually gone.

**Live demo:** https://afthab-access-review.vercel.app

![The ledger: campaign progress, open exposures and the revocation loop at a glance](docs/screenshots/ledger.png)

Cedarline Health is a fictional outpatient group: 9 clinics across the Carolinas, Tennessee and Virginia, a remote revenue-cycle team and 162 staff, covered by HIPAA and working toward SOC 2 Type II. Access Review is the tool its IT director uses to run the quarterly review of who can reach patient and financial systems. All people, vendors and data in it are invented.

## The problem

Every auditor asks the same question: show me that everyone with access to patient or financial data still needs it, and show me what you did about the ones who do not. Most small healthcare organisations answer it with a spreadsheet export per application, emailed to managers, and the review fails in predictable places:

1. **Accounts do not line up with people.** The EHR knows `mbell`, the phone system knows `x3117 "Patel, S."`, the claims portal knows `nce_jprice`, and nobody joins them to the HR roster. Leavers, shared logins and vendor accounts hide in the gaps.
2. **Reviewers rubber-stamp.** A manager gets 120 rows and clicks "approve all", including the admin role someone kept after a transfer.
3. **Nobody checks the revoke happened.** A ticket gets closed, the auditor samples it next year, and the account is still there.

## What it does

- **Identity correlation.** 738 accounts from 12 applications are matched to the HR roster (171 records, 162 active staff plus leavers and contractors) by exact email, former addresses, usernames and fuzzy name matching. Every match carries a confidence score and its reasons. Ambiguous matches, such as one phone extension that fits two people called Patel, are never auto-linked; a person confirms them, links them by hand, or marks the account as not a person.
- **Fourteen risk flags.** Leaver still active, used after leaving, contract ended, no owner in HR, outside domain, non-person with no owner, segregation of duties, kept after transfer, outside role baseline, dormant 90+ days, privileged, shared login, service account and match needs confirming. Each flag has a severity, a plain-English reason and the HIPAA and SOC 2 references it supports.
- **Segregation of duties across applications.** Five toxic combinations (for example creating vendors in Brightwater AP and approving payments, or administering ChartWell EHR and reviewing its audit log) are checked across every account a person holds, not one app at a time.
- **Campaigns.** Choose the applications and the scope (all accounts, or only privileged and flagged ones), preview the item count and who reviews what before launch, then launch. Managers review their department; app owners review privileged roles and non-person accounts; nobody is ever assigned their own access. Deadlines, reminder offsets, an at-risk forecast and a per-reviewer table show who is behind.
- **Reviewer inbox.** Certify, modify (remove specific roles) or revoke, riskiest items first. Privileged and high-risk items need a written reason, and certifying one is recorded as an exception. Bulk certify skips privileged and high-risk items and stops at 50; every decision can be undone until the ticket is actioned. Items can be delegated to another active person.
- **Closed-loop revocation.** Every revoke or modify opens a ticket for the app owner with an SLA (1 business day for leavers, 2 for privileged access, 5 otherwise). Marking a ticket done is not enough: the next nightly import has to show the account gone or the role removed. If it is still there, the ticket fails verification and goes back to the owner.
- **Evidence pack.** A signed statement per campaign: scope, per-application decisions, who reviewed and when, exceptions, open tickets and the reviewer list, with a SHA-256 digest of the CSV. Print it (save as PDF), or download the full decision log as CSV or JSON. A campaign cannot be closed while items are undecided.
- **Demo clock.** "Next day" moves the demo date forward so reminders, SLA breaches and at-risk forecasts can be seen changing. "Reset demo data" restores the seeded state.

| Reviewer inbox                                                                         | Correlation detail                                                                                        |
| :------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------- |
| ![Reviewer inbox with leaver accounts at the top](docs/screenshots/reviewer-inbox.png) | ![An ambiguous phone extension with two equally likely owners](docs/screenshots/identity-correlation.png) |

![Revocation tickets after an import: verified, failed and open](docs/screenshots/revocations.png)

## How it works

Everything runs in the browser. There is no server and no account. On first visit the app builds a deterministic dataset from a fixed seed, stores it in IndexedDB and recomputes correlation and findings from it on every change.

```mermaid
flowchart LR
  HR["HR roster<br/>171 records"] --> C
  Apps["12 application<br/>account exports"] --> C
  C["correlate.ts<br/>email, alias, handle,<br/>fuzzy name"] --> F["flags.ts + sod.ts<br/>14 flags, 5 SoD rules"]
  F --> Camp["campaign.ts<br/>scope + reviewer chain"]
  Camp --> Dec["decisions.ts<br/>reasons, bulk guardrails"]
  Dec --> T["revocation.ts<br/>ticket + SLA"]
  T --> Imp["next import"]
  Imp -->|"account gone"| V["Verified"]
  Imp -->|"still present"| X["Failed, back to owner"]
  X --> T
  Dec --> E["evidence.ts<br/>statement, CSV, SHA-256"]
  V --> E
```

### The rules

**Matching.** In order: a reviewer's manual link; non-person patterns (service and shared accounts by name); exact email (confidence 1.0); a former or alternate address on the HR record (0.97); then fuzzy matching. Fuzzy matching normalises "Last, First", accents and common nicknames (Bob to Robert, Kate to Katherine), then scores names with Jaro-Winkler (first name 40%, surname 60%) and usernames against the patterns each person could plausibly have (`rokafor`, `robert.okafor`, `rokafor2`). Confidence of 0.90 or more links automatically. 0.75 to 0.90 links but raises "match needs confirming". If the top two candidates are within 0.03 of each other, the score is cut by 0.2 and nothing is linked.

**Dormant.** No sign-in for more than 90 days. Dormant privileged access is high severity; dormant ordinary access is medium.

**Reviewer assignment.** Privileged roles and non-person accounts go to the application owner. Everything else goes to the person's manager, then the department head, then the app owner. If a candidate is inactive or would be reviewing their own access, the next one in the chain takes it, ending at the compliance lead and then the CEO.

**Progress.** Percentage reviewed is floored, never rounded up to 100. A campaign is at risk when the share decided trails the share of the review window used by more than 15 points, and overdue after its due date. Reminders fire at the configured days before the due date (7, 3, 1 and 0 by default) and once when overdue, each at most once per reviewer.

**Verification.** On each import, a ticket that was marked done is checked against the new export. Directory-provisioned (SCIM) applications apply the change immediately. Manually administered applications sometimes do not, which is exactly why the loop exists; the demo makes that happen predictably so the failure path can be seen.

### Project layout

```
src/
  domain/   pure logic: names, correlate, flags, sod, analysis, campaign, decisions, progress, revocation, evidence, csv, dates
  data/     seeded dataset (HR roster, 12 apps, planted cases, an in-flight Q4 campaign), Dexie schema, repository
  app/      store, shell, hooks
  pages/    one file per screen, lazy loaded
  ui/       shared components
e2e/        Playwright smoke tests and the README screenshot script
```

## Framework mapping

| Requirement                                                                                                    | What in Access Review supports it                                                                                               |
| :------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------ |
| SOC 2 CC6.2: register and authorise users before access, remove access when no longer needed                   | HR correlation, leaver and contract-ended flags, orphan and unowned account flags, revocation tickets                           |
| SOC 2 CC6.3: authorise, modify or remove access based on roles and least privilege, with segregation of duties | Role baselines per department, transfer creep, privileged review by app owners, cross-app SoD rules, modify decisions           |
| HIPAA 164.308(a)(3)(ii)(C): termination procedures                                                             | Leaver still active and used-after-leaving flags, 1 business day SLA on leaver tickets, verification by import                  |
| HIPAA 164.308(a)(4): information access management, including (ii)(C) access establishment and modification    | Campaign scoping, manager and app-owner certification, mandatory reasons for privileged access, exceptions in the evidence pack |
| HIPAA 164.312(a)(2)(i): unique user identification                                                             | Shared login flag on generic accounts such as `frontdesk2` and shared mailboxes                                                 |
| ISO/IEC 27001:2022 A.5.18: access rights review                                                                | The campaign, the decision log and the signed evidence pack                                                                     |

Mappings are a reasonable professional reading of each framework, of the kind a compliance lead would defend to an auditor. They are not an official crosswalk from AICPA, HHS or ISO.

## Run it locally

Requires Node 22 and pnpm.

```bash
PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 pnpm install
pnpm dev            # http://localhost:5401
```

Other scripts:

```bash
pnpm build          # typecheck and production build into dist/
pnpm preview        # serve dist/ on port 5401 with the production security headers
pnpm lint           # ESLint, zero warnings allowed
pnpm typecheck      # TypeScript strict mode
pnpm test           # Vitest unit and repository tests
pnpm test:e2e       # Playwright smoke tests against the production build (uses installed Google Chrome)
pnpm screenshots    # regenerate docs/screenshots at 1440x900
```

Things to try:

1. In the Reviewer inbox as Gloria Benítez (front desk manager), revoke Marcus Bell's ChartWell EHR account. He left on 31 October and signed in four days later.
2. Select every pending item and choose "Certify selected". The leaver and other high-risk items are refused with a reason.
3. On Revocations, mark that ticket done, then "Run next import". Watch some tickets verify and one manual application fail.
4. On Identities, filter Confidence to "Medium" and confirm or reject each match. Search for `Patel, S.` to see an ambiguous one.
5. Launch a small campaign on one application, decide every item, close it with a signed statement, and open the evidence pack.
6. Press "Next day" a few times and watch reminders and SLA breaches appear.

## Tests

- **Unit and repository tests (Vitest), `src/**/*.test.ts`: 135 tests in 12 files.**
  - `names` (13): nickname and "Last, First" normalisation, Jaro-Winkler, handle derivation, email normalisation.
  - `correlate` (19): exact email, former address, nickname and hyphenated-surname matches, confidence bands, the ambiguity penalty, shared and service classification, orphans, manual overrides.
  - `flags` (13): every flag code and its severity rules, including dormant boundaries and transfer creep versus out-of-role.
  - `sod` (7): conflicts across applications, inactive accounts ignored, resolution options.
  - `campaign` (13): scope, the reviewer chain, never self-review, delegation guardrails.
  - `decisions` (13): mandatory reasons, exceptions, bulk certify skipping privileged and high-risk items, the 50 item cap, undo rules.
  - `progress` (14): floored percentage, at-risk and overdue states, required pace, reminders fired once per offset.
  - `revocation` (14): SLA business days, ticket lifecycle, verification by import, failed checks and retry.
  - `evidence` (9): per-app counts, exceptions, CSV columns and formula-injection guard, digest stability, close blockers.
  - `dates` (4), `data/seed` (7): determinism, counts, `.example` domains only, every planted case detected.
  - `data/repo` (9): against an in-memory IndexedDB. The full closed loop with a failed check and retry, wrong-reviewer refusal, undo, bulk guardrails, manual links changing the campaign preview, close blocked until every item is decided, reset, and an atomic demo clock.
- **End-to-end (Playwright), `e2e/smoke.spec.ts`: 10 tests** against the production build, served with the same security headers as production: the ledger and its Start here panel, confirming a medium match, linking an ambiguous account, revoking a leaver and the bulk guardrail, a privileged certify needing a reason, the closed loop, a focused campaign from launch to signed evidence pack and CSV download, reminders driven by the demo clock, mobile navigation at 375 px with no horizontal scroll, and a pass through every page asserting the CSP header and no console errors or CSP violations.

## Security notes

- **No data leaves the browser.** No backend, no analytics, no third-party requests, no cookies. Everything is in this browser's IndexedDB; "Reset demo data" or clearing site data removes it.
- **Strict headers** (see `vercel.json`):
  - `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; ... object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`. No inline scripts or styles and no `unsafe-eval`.
  - `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`
  - `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`
  - `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`
  - `Permissions-Policy` disabling camera, microphone, geolocation, payment, USB and similar features.
- **CSV export guards against formula injection**: cells starting with `=`, `+`, `-`, `@`, tab or carriage return are prefixed so spreadsheet apps treat them as text.
- **Fonts are self-hosted** (Cormorant Garamond and Public Sans via Fontsource). No font CDN.
- **Honest limits.** "Reviewing as" is a demo of how assignment works, not authentication: anyone with the page can act as any reviewer. The data layer still refuses a decision from anyone other than the assigned reviewer or their delegate. The evidence digest proves the CSV matches the statement it was printed with; a real deployment would sign it with a key held outside the browser.

## Built by

Built by [Syed Afthab](https://afthab-in.github.io/).

MIT licensed. See [LICENSE](LICENSE).
