# Marketplace submission preparation

Checked on 2026-12-10. **Not published; final user approval is required before any upload or publish.**

## Proposed listing

- Publisher ID: `ncollins` (configured; ownership and permissions not yet verified).
- Extension ID: `ncollins.gitlab-mr-for-vscode`.
- Display name: GitLab MR for VS Code.
- Version/channel: `0.1.0`, Marketplace pre-release, with the Preview label.
- MIT licence; free; minimum VS Code 1.110.0; desktop/remote extension host, not a web extension.
- Same-project MRs through glab. Native LM generation plus qualified Windows Codex/Claude CLI versions. Cline unavailable as documented. No Copilot dependency.

## Package checks

Required manifest fields, entry point, licence, README, changelog, repository and issue links are present. There are no SVG images or badges to violate Marketplace image restrictions. No runtime dependencies or bundled native executables are needed. The package allowlist excludes tests, source maps, credentials, SpecKit tooling, node_modules and development configuration. `.gitignore` excludes VSIX/build artifacts from source control.

`npm run package` now marks the VSIX as a pre-release, derives its filename from the manifest, and retains the repository validation instead of allowing a missing repository. This command only packages locally; it does not publish, tag or change the version. `preview: true` controls the listing label; the package's pre-release flag controls the release channel.

Local preparation checks passed: type checking, 81 unit tests, VS Code 1.110 Extension Host integration, and both package builds. The inspected candidate `gitlab-mr-for-vscode-0.1.0-marketplace-preview.vsix` contains 11 files (approximately 32.5 KB). Its manifest identifies `ncollins.gitlab-mr-for-vscode` version `0.1.0`, has `GalleryFlags=Public Preview` and `Microsoft.VisualStudio.Code.PreRelease=true`, and declares no proposed APIs. "Public" is a manifest flag, not evidence of publication.

Candidate SHA-256: `BE6224DBD06B3301DAAB97F1D8808BFC0102C14B2F43C7E859409718D1D2D967`.

The candidate was built using the installed vsce CLI with `package --pre-release --no-dependencies --githubBranch feat/create-merge-request --out gitlab-mr-for-vscode-0.1.0-marketplace-preview.vsix`. Its rewritten README links target the existing public feature branch; the providers page was checked successfully. The regular `npm run package` output retains the default main-branch links and remains subject to the release-source gate below. Both VSIX files remain ignored and uncommitted.

Optional presentation improvements: an original PNG icon (at least 128×128) and a screenshot of the native workflow. Neither is a prerequisite to package this extension. Do not use GitLab branding in a way that implies endorsement.

## Publisher/account checks

- The Marketplace management page redirected to Microsoft sign-in in this session. Membership, permissions, display name and publisher existence remain unverified; a configured string is not proof of ownership.
- `vsce ls-publishers` returned no saved publishers. No credentials were read or printed.
- The public `vsce show ncollins.gitlab-mr-for-vscode` lookup reported extension not found. This is not proof that the publisher ID or display name is available to register.
- Sign in at [Manage publishers](https://marketplace.visualstudio.com/manage) and confirm that the intended account controls `ncollins` with publish rights. If it does not exist, its owner must create it and accept any applicable terms. If another party owns it, select an owned publisher ID and rebuild before approval.

For a first release, the management portal supports manual VSIX upload after approval. For later automation, Microsoft recommends GitHub Actions Trusted Publishing (OIDC), with a policy tied to the exact repository/workflow and optionally a protected environment. Current documentation says global Azure DevOps PATs retired on 2026-12-01; do not create a global PAT as part of this preparation. No publishing workflow, identity policy, credentials or account settings have been created or changed.

## Release gates still open

1. Verify publisher ownership/access while signed in. Domain verification is an optional badge, not a prerequisite for a first publication.
2. Complete the existing pull-request review process with two human reviewers and have an authorized human merge the source and these packaging changes. At the time checked, public `main` contained only the starter README. `vsce` rewrites relative documentation links against `main`, so the default release package's links will not work until those files are there. A candidate may use `--githubBranch feat/create-merge-request` for inspection, but rebuild against the final public release source before approval.
3. Re-run CI on these preparation changes. The [existing three-job run](https://github.com/bts-ncollins/gitlab-mr-for-vs-code/actions/runs/48560032184) passed on commit `226396e`; that is evidence for the earlier source, not for uncommitted packaging edits. Live AI qualification remains limited to the exact Windows versions documented in providers.md.
4. Rebuild the final VSIX; inspect its embedded pre-release property, identity, files and README links. Record its SHA-256 and show the exact artifact, publisher, version and channel for final user approval. Do not substitute a rebuilt artifact after approval without checking and disclosing the change.
5. Only after explicit approval, upload the reviewed VSIX through the publisher portal. Marketplace validation and acceptance are server-side steps that cannot be certified by local packaging alone.

No publish command or automatic release workflow has been added. No source push, release tag, merge or Marketplace upload was performed during preparation.

## Authoritative references

- [Publishing extensions and publisher setup](https://code.visualstudio.com/api/working-with-extensions/publishing-extension)
- [Extension manifest requirements and presentation](https://code.visualstudio.com/api/references/extension-manifest)
