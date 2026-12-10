# AI providers

Selection is explicit and remembered. Discovery distinguishes extension visibility, executable version, supported execution profile and verified authentication. An installed extension alone does not enable generation. Unknown authentication is never reported as authenticated; no credentials are read from private storage.

| Provider | Interface | Supported profile |
|---|---|---|
| VS Code language models | Public vscode.lm, all vendors | Registered models; provider-managed authentication and consent |
| OpenAI Codex | Official CLI and public startup-policy inspection | Windows, exactly 0.174.0, existing login, no managed requirements/configuration |
| Anthropic Claude Code | Official CLI and public auth/doctor diagnostics | Windows, exactly 2.1.337, subscription login, no managed settings |
| Cline | Public extension/CLI capability discovery | Unavailable for generation; blocker below |

Codex and Claude passed independent authenticated normal and hostile synthetic Git-fixture checks. Other platforms/versions remain unavailable pending equivalent execution-boundary qualification. Manual creation and native language models remain available.

## Authentication and paths

Sign in through the official client using `codex login` or `claude auth login`. These supported logins are reused without extracting credentials or requiring another API key. Existing subscriptions may cover inference; usage is not necessarily free.

Configure `gitlabMr.codexPath` or `gitlabMr.claudePath` when needed. Windows paths must name a native executable, not a shell wrapper. Select **GitLab: Select AI Provider** to change provider or optional model. Failure never silently changes providers.

## Execution boundary

Both CLIs run in disposable directories outside the repository. Only explicitly consented, bounded text is supplied. Structured output is schema-validated. Timeouts and cancellation terminate the process tree; temporary configuration is checked for modification and cleaned up.

Codex uses read-only sandboxing, never-approval, disabled execution hosts/tools/hooks/integrations and ignored user execution configuration/rules. Public startup inspection must report the exact version and no managed requirements. System and legacy managed configuration must be absent. Unknown events and non-text operations reject the result.

Claude uses safe/restricted mode, no tools, disabled hooks/connectors/custom commands, strict empty MCP configuration and no session persistence. Documented local policy files and registry entries must be absent. Doctor must report no remote settings configured, or that remote policy retrieval is ineligible. Configured/unknown policies fail closed; policy is never changed. A Team subscription with no configured remote settings was tested.

Policy checks are observations before execution, not protection against concurrent administrator changes. Review the context before consenting: redaction cannot identify every secret.

## Cline blocker

Cline's [public API](https://github.com/cline/cline/blob/main/apps/vscode/src/exports/README.md) starts tasks but has no verified result-returning text-generation operation with per-call tool/hook/MCP restrictions. CLI approval and plan modes do not remove agent authority. A documented SDK authentication bridge meeting these restrictions has not been verified.

See [validation](validation.md) for the recorded execution-boundary checks and remaining platform limits.
