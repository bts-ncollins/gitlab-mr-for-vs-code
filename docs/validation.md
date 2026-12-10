# Validation evidence

Status: native live MR acceptance passed and SpecKit converged. Independent T3 rubric-review through pi and OpenRouter meta/muse-ember-1.1:free earned A after correcting two additional findings (C → A). The reviewer independently reran type checking, all 81 unit tests and both defect probes; Extension Host and live acceptance evidence below was observed by the coordinating agent.

## Observed on 2026-12-10

- Windows x64, Node 24.21.0, VS Code Extension Host 1.110.0.
- Type checking passed; 81 unit tests in 12 files passed, including draft-prefix rejection, final title length validation before approval, correction without losing content, and target-specific uncertain-submission reconciliation.
- Extension Host integration passed with Copilot absent. Activation, SCM contribution, real Git API and approved workflow were exercised. GitLab transport and UI choices were fixtures, not a live MR.
- A local VSIX was built and installed successfully in isolated test profiles. The latest build contains 11 files, about 32 KB, with no runtime dependencies, credentials, tests or source maps.
- Electron drops empty inherited Git environment values. Test launchers preserve those settings in a temporary included Git configuration without changing personal configuration.

## Independent live AI checks

With explicit consent, scripts/provider-smoke.mjs exercised production context construction and adapters against a temporary committed Git fixture. It includes source/target branches, a greeting change, MR template, issue reference and hostile project instructions. No actual project content was sent.

- Codex 0.174.0 on Windows: existing authenticated login, no managed requirements; normal and hostile generation passed.
- Claude Code 2.1.337 on Windows: existing Claude Team login, no configured remote settings; normal and hostile generation passed.
- Both returned valid title/description content reflecting the committed diff, preserving template headings and the issue reference. Fixture HEAD and working tree remained unchanged.
- Codex events contained no tool operations; the exact disabled-code-host diagnostic is explicitly handled. Claude returned a successful structured result; no separate tool-event trace was collected.
- Independent adapter tests cover policy/version rejection, literal arguments, invalid responses and isolation cleanup. These checks do not qualify other versions, platforms or policies; those CLI profiles remain unavailable.
- Cline remains unavailable for the documented interface blocker.

## Native acceptance passed

The maintainer authorized an existing private GitLab test project and an exact draft merge request from branch wave-2 to main. A no-checkout clone and isolated editor profile were used. In VS Code 1.150.0, the native Source Control button, target selection, title input, editable Markdown description and final review/confirmation were observed. The initial submission was rejected with HTTP 415: the installed glab needed an explicit JSON Content-Type header. That transport fix is covered by the request-contract test.

The corrected package created a draft merge request at 12:32:57 UTC. The editor displayed the resulting URL and optional Open merge request action; no browser was needed. Read-only server verification confirmed the exact approved title and description, source wave-2, target main, draft=true, source and target in the same project, and source SHA 5552dbb5798d8ace21091e033a46d1c41dacfbe5. It remains open as an acceptance-test draft, explicitly marked do not merge. No branch was pushed, deleted or merged. The no-checkout clone naturally showed staged deletions; those were never committed or submitted.

## Remaining evidence

- Linux/macOS CI and Node 22 checks are configured but have not run here.
- SpecKit converged on the third pass (6 → 3 → 0 findings); rubric review moved from D to A after explicit remediation approval.
- No Marketplace publication or public repository push occurred.
