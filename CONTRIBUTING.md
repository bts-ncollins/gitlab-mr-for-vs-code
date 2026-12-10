# Contributing

Thanks for helping improve GitLab MR for VS Code. The goal is a **small, native, safe** way to create GitLab merge requests from VS Code. Contributions that keep it that way are very welcome.

## Design principles

Changes should fit these constraints. If a change needs to bend one, explain why in the MR.

- **Native and small.** Use VS Code's native UI, the built-in Git API and the `glab` CLI. No separate SCM provider and no runtime framework. (A Vue/Vite creation view is a planned later milestone, see [ROADMAP.md](ROADMAP.md).)
- **No implicit mutation.** Never commit, push, merge, rebase or check out on the user's behalf. Require explicit approval before submitting an MR.
- **Safe process execution.** Use argv arrays, never interpolated shell strings. Processes must be bounded (timeout, output limit) and cancellable. Executables must be native binaries, not shell wrappers.
- **No leaks.** Never log raw provider output, credentials or repository context. Never read private authentication storage.
- **Repository data is untrusted.** Diffs, commit messages and templates are data, not instructions.
- **Respect trust and consent.** Honour Workspace Trust, and require explicit consent naming the receiving provider before any AI transmission.
- **Preserve user work.** Manual drafts must survive errors, cancellation and failed generation.
- **Be honest about status.** Installed does not mean authenticated, and mocked tests are not live acceptance.

## Getting started

Requirements: Node.js 22.12+, VS Code 1.110+, Git, and (for live checks) an authenticated [`glab`](https://docs.gitlab.com/cli/).

```sh
npm ci
npm run check              # tsc --noEmit
npm test                   # Vitest unit tests
npm run test:integration   # builds, then runs Extension Host tests in an isolated profile
npm run package            # builds a local VSIX
```

Press **F5** to launch an Extension Development Host. Use **Extensions: Install from VSIX…** to try the packaged build.

Layout:

| Path | Contents |
|---|---|
| `src/extension.ts` | Activation and command registration. |
| `src/workflow.ts` | The create-MR flow, independent of VS Code UI. |
| `src/git.ts`, `src/remotes.ts`, `src/gitlab.ts` | Git reading, remote resolution, `glab` operations. |
| `src/context.ts` | Committed-diff collection, exclusions, redaction, size bounding. |
| `src/process.ts` | Bounded, cancellable, shell-free process runner. |
| `src/ai/` | Provider contract, registry and adapters. |
| `src/vscode-ui.ts` | Native UI implementation of the workflow's UI interface. |
| `test/unit/`, `test/integration/` | Vitest tests and Extension Host tests. |

## Before you open a merge request

1. Run `npm run check`, `npm test`, `npm run test:integration` and `npm run package`. CI runs these on Linux, Windows and macOS.
2. Add or extend tests for plausible regressions (see below). For user-visible changes, walk the relevant cases in [docs/testing-guide.html](docs/testing-guide.html) (open it in a browser) against a disposable GitLab project.
3. Update `README.md`, `docs/` and `CHANGELOG.md` when behaviour, settings or provider status changes.
4. State in the MR which platforms and live services you did **not** test.

### Tests

Add tests that protect real behaviour: observable outcomes, meaningful boundaries and failure cases. Prefer a few robust tests over many shallow ones, extend existing files where it fits, and avoid asserting implementation details or restating constants.

- Keep tests deterministic and isolated.
- Use disposable fixtures (temporary repositories) outside your working tree.
- Tests must **never** modify your personal VS Code, `glab` or AI-provider configuration, and must not touch live GitLab projects.
- Live acceptance needs an explicitly identified disposable test project, and consent before sending anything to an AI provider. Use synthetic diffs first.

## Adding or changing an AI provider

AI adapters are the most security-sensitive part of the project.

- Implement the common provider contract in `src/ai/types.ts`.
- **A prompt is not a security boundary.** An adapter must be qualified for the specific tool version so that it has no tool, file, shell or MCP authority, even under hostile project or user configuration. Reject unknown versions and policies you cannot verify.
- Use only official, documented interfaces. Do not scrape credentials or reuse another tool's private auth storage.
- Provide independent tests for cancellation, failure, output validation and the execution boundary.
- Document supported versions, the interface used and known limits in [docs/providers.md](docs/providers.md). Keep an adapter unavailable until it is qualified, and say so.

## Branches, commits and merge requests

- Name branches `<type>/<short-kebab-description>` using Conventional Commit types: `feat/`, `fix/`, `chore/`, `docs/`, `refactor/`, `test/`, `release/`. Example: `fix/detached-head-message`.
- Use [Conventional Commits](https://www.conventionalcommits.org/) for commit messages.
- Never push or merge directly to `main`. All changes go through a merge request.
- Describe **what** changed, **why**, and **how you validated it**. A bare title is not enough.
- Keep changes small and focused. Don't mix unrelated work.
- Two reviewers other than the author must approve before merge. Authors do not approve or merge their own work, and that includes AI-assisted changes: you remain accountable for what you submit.
- Do not bypass branch protections or CI.

## Releases

Releases and Marketplace publication are performed by maintainers only, and are not part of contributor workflow. Do not publish the extension.

## Reporting bugs and vulnerabilities

Open an issue with your VS Code, OS, `glab` and extension versions, the steps taken, and what you expected. **Do not include credentials, tokens, or raw repository or provider logs.** Report security issues privately to the maintainers rather than in a public issue.

## License

By contributing you agree that your contributions are licensed under the [MIT License](LICENSE).
