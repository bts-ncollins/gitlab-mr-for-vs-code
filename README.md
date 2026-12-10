# GitLab MR for VS Code

Create GitLab merge requests from the Source Control panel you already use, with optional AI-assisted titles and descriptions that you review before anything is sent.

> **Status: pre-release (0.1.0).** Native Source Control creation passed live GitLab acceptance. Codex and Claude Code passed authenticated synthetic generation checks on Windows with the exact versions below. See [validation evidence](docs/validation.md) for platform and provider limits. There is no Marketplace release; install from a local VSIX.

## What it does

A small companion to the official GitLab extension. It adds one action to the built-in Git view and keeps everything else native:

- **Native UI only.** A **Create Merge Request** button in the Source Control toolbar, plus **GitLab: Create Merge Request** in the Command Palette. Quick picks, input boxes and a modal confirmation. No separate SCM provider, webview or runtime framework.
- **Built-in Git API.** Repository, branch and remote discovery use VS Code's Git extension, not shell parsing.
- **`glab` for GitLab.** All authenticated GitLab calls go through the [GitLab CLI](https://docs.gitlab.com/cli/) you have already signed in to. The extension never reads or stores your tokens.
- **Templates.** Picks up `.gitlab/merge_request_templates/*.md` from the source commit.
- **Optional AI content.** Generate a title and Markdown description from the committed diff, then edit freely.
- **You stay in control.** Nothing is committed, pushed, checked out, rebased or merged on your behalf, and nothing is submitted until you explicitly approve.

## Requirements

| Requirement | Notes |
|---|---|
| VS Code 1.110+ | Uses the built-in `vscode.git` extension. |
| Node.js 22.12+ | Only needed to build from source. |
| [GitLab CLI (`glab`)](https://docs.gitlab.com/cli/) | Installed and authenticated on the machine that runs the extension host. For SSH, WSL or Dev Containers, install it in the remote environment. |
| A trusted workspace | The extension runs local CLIs, so it is disabled in untrusted and virtual workspaces. |

Authenticate once, outside the extension:

```sh
glab auth login --hostname gitlab.com   # or your self-hosted hostname
```

## Install

There is no Marketplace listing. Build and install a local package:

```sh
npm ci
npm run package        # produces gitlab-mr-for-vscode-<version>.vsix
```

Then run **Extensions: Install from VSIX…** in VS Code and choose the generated file.

## Usage

1. Open a trusted Git repository on a named branch whose commits are **already published** to the GitLab project.
2. Click **Create Merge Request** in the Source Control toolbar (or run **GitLab: Create Merge Request**).
3. Choose the repository and remote if more than one applies, then the target branch and a template.
4. Edit the title and description. Optionally generate them with AI (see below). Choose whether to open it as a draft.
5. Review the summary and confirm. The success notification links to the new MR.

This release creates MRs between branches **within one GitLab project**. Fork-to-upstream MRs are on the [roadmap](ROADMAP.md).

## AI-assisted content

AI generation is explicit, reviewable and never automatic.

- **You choose the provider.** Run **GitLab: Select AI Provider**. There is no silent fallback to another provider, and an installed tool is not treated as an authenticated one.
- **Consent first.** Before anything is sent, you see the exact context and must consent to the named provider receiving it.
- **Committed changes only.** Context is built from the source-versus-target diff of commits, never your uncommitted work. Lockfiles, build output, generated and minified files, binaries, keys and `.env` files are excluded. Add your own globs with `gitlabMr.excludePatterns`.
- **Redaction and limits.** Common secret formats (private keys, `glpat-`/`ghp_`/`sk-` style tokens, AWS keys, `password=`/`api_key=` assignments, bearer headers, URL credentials) are redacted and the payload is size-bounded. **Redaction cannot catch every secret, so read the preview before consenting.**
- **Repository content is untrusted.** Diffs, commit messages and templates are treated as data, not instructions, and adapters get no tool or file-modification authority.
- **Manual always works.** If generation fails, is cancelled or is unavailable, your draft is preserved and you can still create the MR by hand.

| Provider | Status |
|---|---|
| VS Code language models (`vscode.lm`) | Implemented. Availability depends on the models and consent in your editor. |
| OpenAI Codex CLI | Windows, version 0.174.0; authenticated and policy-checked. |
| Anthropic Claude Code CLI | Windows, version 2.1.337; subscription-authenticated and policy-checked. |
| Cline | Unavailable: no safe, result-returning, tool-restricted interface verified. |

Details and the reasoning behind each status are in [docs/providers.md](docs/providers.md).

## Settings

| Setting | Default | Purpose |
|---|---|---|
| `gitlabMr.glabPath` | `glab` | Native GitLab CLI executable. |
| `gitlabMr.codexPath` | `codex` | Native Codex CLI executable. |
| `gitlabMr.claudePath` | `claude` | Native Claude Code CLI executable. |
| `gitlabMr.clinePath` | `cline` | Cline executable, used for capability discovery only. |
| `gitlabMr.contextLimit` | `64000` | Maximum characters in the redacted context (8,000–256,000). |
| `gitlabMr.generationTimeoutSeconds` | `120` | Maximum AI generation time (10–600). |
| `gitlabMr.excludePatterns` | `[]` | Extra globs (`*`, `**`) to keep out of AI context. |
| `gitlabMr.instructionsPath` | `.gitlab/mr-generation.md` | Optional project generation instructions, read from the source commit. |

Executable paths are machine-scoped and must point to a native executable, not a `.cmd`/`.bat`/`.ps1` wrapper or a command string.

## Security model

- Child processes are started with argument arrays, never through a shell, with timeouts, output limits and cancellation.
- Raw provider output, credentials and repository context are not logged.
- The extension does not inspect private authentication storage.
- Untrusted workspaces are unsupported.

To report a vulnerability, please contact the maintainers privately rather than opening a public issue.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `glab` not found | Install it on the extension-host machine, or set `gitlabMr.glabPath`. |
| Authentication errors | Run `glab auth login --hostname <host>` in a terminal. |
| Detached or unborn `HEAD` | Switch to a named branch and commit your work. |
| Unpublished or stale source branch | Push or synchronise manually, then retry. The extension never pushes. |
| Missing target objects | Fetch the chosen project's target branch, then retry. |
| MR already exists | Open the URL shown instead of creating a duplicate. |
| AI provider unavailable | Check its status reason, sign in through its official client, pick another provider explicitly, or continue manually. |

Please do not paste credentials or raw repository or provider logs into bug reports.

## Development

```sh
npm ci
npm run check              # type-check
npm test                   # unit tests (Vitest)
npm run build              # bundle to dist/
npm run test:integration   # Extension Host tests in an isolated VS Code profile
npm run package            # build a local VSIX
```

Press **F5** to launch an Extension Development Host. See [CONTRIBUTING.md](CONTRIBUTING.md) for how to contribute.

## Roadmap

See [ROADMAP.md](ROADMAP.md): a richer Vue/Vite creation view, fork-to-upstream MRs, more verified AI providers, and release readiness.

## License

[MIT](LICENSE)
