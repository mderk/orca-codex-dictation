# Security and privacy

## Linux service

The optional Linux service runs as the Orca user outside the plugin permission model. The adapter only listens on IPv4 loopback. Its bearer key lives in a private directory under the user's home with mode 0600. The setup helper needs access to Orca's existing host secret store and local RPC. Build it from trusted sources, run it as the server user and remove it after use. The helper refuses a different saved provider. A compromised user session can read both local credentials and audio. Paired clients allowed to use Voice can consume the host's Codex quota. Keep the listener off the network and disable Voice before stopping it.

## Scope of the 0.4.0 review

This source review covered the worker, local HTTP adapter, Codex subprocess, setup panel, release files and CI. The automated tests use fake credentials and recordings. A separate local check verified that Codex CLI 0.179.0 can report a ChatGPT session without returning a token. This review does not cover the internals of Orca, Codex, macOS or the remote service. It is not an independent audit.

## Findings and changes

| Finding | Handling in 0.4.0 |
| --- | --- |
| The sign-in check requested an unnecessary access token. | The check sets `includeToken: false`. Transcription still requires a session token. |
| Remote text could include control characters or line breaks when sent to a terminal. | The client replaces C0/C1 controls, DEL and Unicode line and paragraph separators with spaces. Review all dictated commands before executing them. |
| Relative executable search paths depend on the working directory. | Codex starts in the home directory with only absolute PATH entries. Keep the Codex installation, its interpreter and PATH directories trusted. |

## Trust boundaries and remaining risks

- **Code execution.** This is a trusted worker running as your macOS user. Review the source and grants before installing. The only Orca capabilities are the plugin’s own settings and secrets. There are no runtime npm dependencies. CI checks the adapter, documentation and Swift source with read-only repository permissions.
- **Local access.** The server binds to IPv4 loopback. It checks the HTTP method, route and Host, rejects browser origins other than an absent or literal null Origin, and requires a random 32-byte bearer key. Origin and Host checks alone cannot authenticate a local client. The key permits transcription requests from other processes that can reach the listener. It does not grant a route for reading the Codex token.
- **Clipboard.** Copy actions use the macOS clipboard. The [Universal Clipboard](https://support.apple.com/en-us/102430) and clipboard managers may retain or transfer a copied key. Replace clipboard contents after pasting. Clear sensitive history where applicable. If the key escaped, switch off Voice, remove the saved provider, uninstall the plugin to clear its data, then reinstall and configure a fresh key.
- **Listener lifetime.** Orca saves provider settings separately. Plain HTTP loopback does not verify the identity of the listening process. If the plugin stops or moves to another port, a different process could receive audio and the local key at the saved address. Switch off Voice before changing ports or disabling the plugin. Verify the active address before resuming.
- **Account and audio.** The [Codex session](https://developers.openai.com/codex/auth/) is sensitive. The worker requests its token from a local Codex subprocess via stdio during transcription. It sends a WAV and optional language hint to a fixed ChatGPT HTTPS endpoint with redirects disabled. A 401 can trigger one more upload after a token refresh. Cancelling a request cannot retract data already sent. The plugin does not control service retention, account limits, OS diagnostics or other apps. Orca’s optional AI cleanup can share text with another agent.
- **Availability.** The adapter accepts one active upload at a time per listener and limits the multipart body to 20 MiB. A local process with the key can consume account quota or keep the adapter busy. The plugin depends on undocumented service behavior.

## Reporting

Use GitHub’s private vulnerability reporting option under **Security** if available. Otherwise, open a minimal issue asking for a private contact channel. Keep tokens, keys, audio, transcripts, account details and reproduction details that could put users at risk out of public issues.
