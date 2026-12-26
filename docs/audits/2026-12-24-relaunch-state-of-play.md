# State of play before the relaunch (2026-12-24)

The watcher has been stopped since 2026-05-25, and restarting it as it was would still lose notifications: fix the parsing and the runtime first, then relaunch (issue #72).

## Scope and method

- Read: every tracked file at `dd1bcf5`, the open issues, draft PR #71, the unmerged branch `claude/workflow-notification-debug-z9b4cq`, and the n8n stack of `bb-homelab`.
- Run: `make validate`, shellcheck, markdownlint and gitleaks (81 commits), all green.
- Run: the real code of the `Parse Email` and `Stash Pending Callback` nodes, extracted from the workflow JSON, against sample emails shaped like a real one.
- Read-only look at the Kaggle launch emails of the last year in the owner's mailbox.
- Not done: no token read, no call to Telegram, no change to any running service. The Raspberry Pi refused SSH from this session, so its state comes from the `bb-homelab` repository and a public health check (HTTP 200).

## Current state

| Item | State |
|---|---|
| Last heartbeat | 2026-05-25 |
| n8n container and volume on the laptop | gone, so its workflows and credentials are gone too |
| Workflows in the homelab n8n | none of this project |
| Kaggle launch emails | still arriving: 5 found, from 2026-10-23 to 2026-12-17 |
| Telegram bot | kept, reserved for Kaggle; shows a message of 2026-10-24, five months after the stop, sender unknown (`bb-homelab` log) |
| Gmail access | to authorise again (see M4) |
| GitHub Actions | disabled on the repository, workflow file still present |

## Findings

### Must (before the relaunch; M6 before the buttons)

- **M1. Two emails in one poll give one notification.** The trigger polls once a day, but `Parse Email`, `Match Rule`, `Inject Chat ID` and `Stash Pending Callback` only read the first item. Test: 2 emails in, 1 out. The second is lost without an error.
- **M2. No link found means no notification.** `Stash Pending Callback` throws when the competition slug is empty, and it runs before `Send Telegram`. Test: the throw is reproduced. The fix (`d814199`, 2026-06-17) was never merged; write it again rather than merge it, as its message breaks the owner's commit rules.
- **M3. The link is found by luck.** In the email inspected in full (2026-12-17), the visible button is an opaque `c.gle` redirect. The Kaggle URL only appears in an HTML comment meant for Outlook. If Kaggle drops that comment, every slug is empty. The percent-decoding added by `d814199` cannot read a `c.gle` link; only its fallback helps.
- **M4. Every credential has to be set again.** The n8n volume is gone. Google also expires a refresh token unused for six months, and the last run was seven months ago. The Telegram token should be renewed now, not at the relaunch: the unexplained message of 2026-10-24 may mean that something still holds a working copy. The old ngrok webhook may also still be registered (not checked): delete it.
- **M5. n8n 2.14.2 is unsafe.** Five critical advisories cover it, fixed between 2.17.4 and 2.22.1; one is in the webhook XML body parser (GHSA-q5f4-99jv-pgg5). The ngrok tunnel exposed the whole n8n instance, editor included.
- **M6. The callback webhook trusts anyone.** It checks neither the Telegram secret header (#57) nor the sender. Required before the buttons come back, not for plain notifications.
- **M7. The workflows do not run as they are on the homelab n8n.** They read `/data/rules` and `/data/state`, which are not mounted there, and need `fs` and `crypto` in Code nodes, which n8n blocks by default. Allowing `fs` on an instance shared with another project would weaken it: use n8n Data tables instead, and make the short callback id without `crypto` in a Code node.
- **M8. The homelab n8n has two gaps to close first.** Its tunnel publishes the whole instance, editor included, behind the n8n login only (`bb-homelab` #274). Version 2.50.19 is merged there but its deployment is not confirmed (`bb-homelab` #371); the last version logged as running is 2.47.2.

### Should (soon after)

- **S1. The heartbeat proves little.** It says "Kaggle watcher active" but never tests Gmail. A dead Gmail access would still give a green message every morning. Whether a failed poll reaches the Error Handler is not verified.
- **S2. The alerts share the fate of what they watch.** Error Handler and Heartbeat run in the same n8n with the same bot; an outside check is needed. Draft PR #71 moves the laptop watchdog, now obsolete, and part of its work is uncommitted in the main checkout.
- **S3. Names can break the message.** Values go into Telegram Markdown without escaping, so a name with `_`, `*` or `[` can make Telegram refuse it. The Error Handler already escapes them.
- **S4. The buttons promise more than they do.** "Joining…" and "Skipping…" only answer the click; nothing follows (#46, #28 open). They are fixed in `Send Telegram`, so they must be removed for the first relaunch.
- **S5. No test on the logic.** Checks cover JSON syntax and one schema. The code inside the four workflows has none, which is how M1 and M2 went through.
- **S6. The track can be wrong.** Keywords match inside words: "imaging" contains "agi" and gives AI/ML. How often is not measured.
- **S7. Behind the owner's current rules.** No `justfile`, git hooks, pinned tools or gate attestation; the GitHub Actions file, its README section and badge remain, and so does an active Copilot review ruleset; no diagrams or decision records. `make lint` skips `docs/`.
- **S8. The Gmail guide does not fit the relaunch.** Its redirect address only works on the laptop. It also leaves out that a new OAuth app must be published "In production", otherwise access expires after 7 days; the existing app was published on 2026-04-13.

### Nice

- **N1.** Double `=` prefix on the message text (#68).
- **N2.** Link to the failed run in error alerts (#63), simple once the public name is stable.
- **N3.** A corrupt callback file is silently replaced by an empty list.
- **N4.** #70 (SonarLint) assumes a private repository; it is public now.
- **N5.** `docker/.env` still sits on the laptop with loose permissions (mode 664); the home directory blocks other accounts.
- **N6.** The README still describes the stack as running.

## Open issues

| Issues | Proposal |
|---|---|
| #72 | records the decision |
| #37 | relaunch on the homelab: rewrite its scope to match the decision |
| #57 | keep, required before the buttons return |
| #68, #63 | keep, small |
| #45, #46, #32 | keep, after the relaunch |
| #28, #29, #33, #34, #35, #48, #49 | keep, later: repository creation and AI analysis |
| #70 | rewrite with the local gate |
| #2, #3, #26 | not reviewed in depth, no link with the relaunch |

## Relaunch paths

- **A**: the homelab n8n behind its named tunnel, editor closed to the public first, workflows adapted (Data tables, no file access).
- **B**: the laptop with ngrok, as before, with a newer n8n.
- **C**: a second n8n on the Raspberry Pi, only for Kaggle.
- **D**: no n8n, a small scheduled script on the Raspberry Pi.

| Criterion (weight) | A | B | C | D |
|---|---|---|---|---|
| Runs every day (25) | **5**: always on | **1**: stops with the laptop | **5**: always on | **5**: always on |
| Security (20) | **4**: editor closed and n8n 2.50.19 first, shared instance | **1**: whole n8n exposed by ngrok | **3**: second instance to patch and expose | **5**: nothing exposed |
| Upkeep (20) | **5**: updates and backups already handled | **2**: own stack to maintain | **2**: second stack to maintain | **3**: small, but its own deployment |
| Relaunch effort (15, estimate) | **3**: file access to replace | **3**: credentials and upgrade | **3**: stack, port and route | **2**: full rewrite |
| Fit with the buttons and next features (15) | **5**: stable public name | **2**: address changes at each start | **5**: stable name possible | **2**: all to build |
| Isolation (5) | **2**: shared with Impropedia | **5**: alone | **4**: same machine | **4**: same machine |
| **Total /500** | **435** | 185 | 365 | 365 |

- Sensitivity, security at 40: A 426, D 399, C 349, B 164.
- Sensitivity, effort at 30: A 411, C 354, D 336, B 205.
- Sensitivity, isolation at 25: A 386, C 372, D 372, B 251.
- A stays first in the three cases, but only with the editor closed. Left public, its security drops to 2: A 395, then 346 with security at 40 (behind D and C) and 354 with isolation at 25 (behind C and D).
- C and D tie. C is the fallback because it reuses the same workflows.

## Decision (owner, 2026-12-24)

- **A is chosen, with the editor closed first** (435/500), weights accepted: the homelab n8n behind its named tunnel. Fallback: C.
- The first matrix shown to the owner missed the public editor; the owner confirmed A again on the corrected one.
- Plain notifications come back first, with no new public address for this project. The buttons return only once the webhook is protected (M6).
- The bot stays reserved for Kaggle, with a single webhook or poller.
- Nothing changes in production before the owner approves the relaunch step (#37).

## Plan

| Step | Work | Findings |
|---|---|---|
| 0 | Owner: renew the Telegram token | M4 |
| 1 | Local gate, GitHub Actions file removed (#73) | S7, N4 |
| 2 | Tests on the code of the workflow nodes (#74) | S5 |
| 3 | Every launch email gives a readable notification (#75) | M1, M2, M3, S3, S6, N1 |
| 4 | Workflows without file access, buttons removed, diagrams first (#76) | M7, S4, N3 |
| 5 | Relaunch on the homelab n8n, new credentials, Gmail guide (#37); needs `bb-homelab` #274 and #371 | M4, M5, M8, S8 |
| 6 | Heartbeat that tests Gmail, and an outside check (#77); link to the failed run (#63) | S1, S2, N2 |
| 7 | Protected webhook (#57), then the buttons (#46) | M6, S4 |
| 8 | Laptop and ngrok setup removed, guides updated (#78) | N5, N6 |

## Sources

- [Google OAuth token expiry](https://developers.google.com/identity/protocols/oauth2)
- [Telegram `setWebhook`](https://core.telegram.org/bots/api#setwebhook)
- [n8n security advisories](https://github.com/n8n-io/n8n/security/advisories)
- [n8n modules in the Code node](https://github.com/n8n-io/n8n-docs/blob/main/docs/deploy/host-n8n/configure-n8n/basic-configuration/configuration-examples/enable-modules-in-code-node.md)
