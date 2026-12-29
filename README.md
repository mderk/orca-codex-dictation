<img src="assets/icon.png" width="72" alt="">

# Codex Dictation for Orca

[Русский](README.ru.md) · [MIT](LICENSE) · [Security review](SECURITY.md) · [Release notes](CHANGELOG.md)

Dictate into Orca terminals and chats on macOS using the ChatGPT account signed into Codex CLI. Orca handles the microphone, shortcut and text insertion. **Dictation** in the status bar opens setup. Start recording with Orca’s own Voice shortcut.

**Audio goes to ChatGPT.** This independent community plugin uses an [undocumented transcription endpoint used by Codex](https://github.com/openai/codex/blob/d67252e7481ca803a546071fd1d28a14567adc5b/codex-rs/backend-client/src/client.rs#L537-L571). Availability, limits and behavior can change. Signing in or having a subscription does not guarantee access. No OpenAI Platform API key is required.

## Android and Linux

For mobile dictation with the connected computer's Codex login, choose **Settings → Voice → Transcribe on → Computer** on Android when available. **Automatic** can prefer the phone's own speech engine. Use this plugin on Mac and the [standalone service](linux/README.md) on a headless Linux server. Each host keeps its own login and local key. Audio goes through the selected host to ChatGPT.

## Install on your Mac

1. Use **Orca 1.4.324 or later** with cloud speech models allowed. Install [Codex CLI](https://learn.chatgpt.com/docs/codex/cli) on the same Mac. Run `codex login status` in Terminal. If needed, run `codex login` and choose ChatGPT. API-key sessions are unsupported.
2. In [Settings → Plugins](https://orca.dev/docs/plugins/overview), turn on plugins if prompted. Choose **Add plugin → From a Git URL…** and paste `https://github.com/mderk/orca-codex-dictation`.
3. Click **Continue**. Check the version and publisher **mderk**, select **Install** and review the access request. This plugin runs code with your macOS user permissions. Check that it is enabled under **Installed**.

Alternatively, with Orca running and its CLI installed, run `orca plugin install mderk/orca-codex-dictation`. At `approval_required`, review the source and grants. If you trust them, run the exact command Orca prints with its `--approve` value.

## Connect Voice

1. Click **Dictation** in Orca’s status bar. The floating window uses Swift from Xcode or Command Line Tools. The first launch can take a moment. For setup without Swift, see the palette commands below.
2. Keep the window open. In [Settings → Voice](https://orca.dev/docs/settings#voice), select **Cloud → OpenAI-compatible → Set up**. For an existing **OpenAI-compatible provider**, click **Edit**. Saving replaces that provider’s settings. Keep its credentials available if you plan to switch back.
3. For each row, select the matching field in Orca, click **Copy** in the floating window, then press **⌘V**. Replace any previous value.

<img src="assets/setup.png" width="376" alt="Setup panel with a local URL, the model name and a masked key">

| Field | What to enter |
| --- | --- |
| Base URL | `http://127.0.0.1:18765/v1` by default. Use the exact address shown, ending in `/v1`. |
| Model | `codex-dictation` in lowercase. This identifies the adapter. ChatGPT chooses the speech model. |
| API Key | **Required**, even if Orca says optional. Copy the generated local key from the panel. Never paste a Codex token or an OpenAI key. |

4. Click **Save**, then check that **OpenAI-compatible** shows **In use**. Click **Use** if needed. Close the setup window. Copy something harmless to replace the key in the clipboard.
5. Enable **Voice Dictation** and allow Orca to use the microphone. Click **Test** and say a short, non-sensitive phrase. Look for its transcript. Playback alone only confirms microphone input.

## Dictate

Focus a terminal or chat. In **Toggle** mode, press **⌘E** to start and again to finish. In **Hold** mode, release the shortcut to finish. **Auto** supports either gesture. Check Orca’s configured shortcut if you changed it. Wait for the text and review it before pressing Enter. Leave **AI cleanup** off to avoid sending text to an additional agent.

ChatGPT Global Dictation (for example **Fn+Space**) is separate. This plugin adds no shortcut and does not simulate a clipboard paste during dictation.

### Commands and setup without Swift

Click **Search** in the sidebar to open the [Jump Palette](https://orca.dev/docs/model/quick-open). Try **⌘K** on new profiles or **⌘J** on older ones. Search for `Codex Dictation`.

| Command | Result |
| --- | --- |
| **Codex Dictation: Set up Voice** | Open the same window as the status item. |
| **Codex Dictation: Copy Base URL** | Copy the active address. Paste into Base URL. |
| **Codex Dictation: Copy local API key** | Copy the secret. Paste only into API Key for the local address above. |
| **Codex Dictation: Check sign-in** | Check the Codex session and listener without requesting a token or sending audio. |

Without Swift, use both copy commands and type `codex-dictation` manually. Then save and test as above.

## Change the port

Finish recording and turn off Voice while you change the address. In **Settings → Plugins → Codex Dictation**, change **Local port** (1024–65535, default 18765). The change applies immediately. Only the port is configurable. The host stays `127.0.0.1` and the path stays `/v1`.

Click **Dictation** to see the active URL. Under **Voice → Cloud → OpenAI-compatible provider → Edit**, paste the new URL and copy the key again. The key stays the same, but Orca associates it with the address. Verify the active address, save, re-enable Voice and test. If the port is busy, a running adapter keeps its previous address for this session. Choose a free port before restarting. Never send audio or paste the key to a port the plugin failed to bind.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| No status item or no Cloud tab | Check the plugin switch under Installed and your team’s cloud speech policy. |
| `Dictation !` | Hover for the error. A green indicator can mean sign-in succeeded. Only a transcript confirms recognition. |
| Wrong model | Edit the compatible provider, set exactly `codex-dictation`, save and retry. A rejected upload stays in the tooltip until the next status change. The plugin cannot see edits to Voice settings. |
| Local key rejected | Check the URL and port first. Copy the local key again, save and retry. |
| CLI missing or signed out | Run `codex login status`. Orca may have a different environment from your shell. The worker looks in `/opt/homebrew/bin`, `/usr/local/bin`, `~/.local/bin`, `~/.codex/bin`, then absolute PATH entries. |
| 403 or 429 from ChatGPT | Check account access or wait for rate limits. Only one recording can run at a time. |
| “Failed to paste image” | Use Orca Voice in a focused input. Check that the shortcut isn’t triggering another dictation tool. |

## Privacy and permissions

- The [worker](src/worker.mjs) runs locally as a `trusted-worker` with your user account’s access. Orca grants `settings:own` for the port and `secrets:own` for the generated key in the plugin’s encrypted store. Those grants do not sandbox the process.
- The [panel](src/setup.mjs) receives the URL and button feedback. Copy actions use macOS `pbcopy`. The unmasked key can remain in clipboard history or sync to other devices. Anyone with the key and access to your local listener can request transcriptions through your account.
- Orca sends a WAV to the [local adapter](src/server.mjs) via `POST /v1/audio/transcriptions` with the local key. The adapter limits multipart requests to 20 MiB and sets a 60-second timeout. Orca may stop earlier.
- The [Codex client](src/codex.mjs) starts `codex app-server` over standard input/output for each session lookup. It obtains a ChatGPT token in memory and sends the audio and optional language hint to `https://chatgpt.com/backend-api/transcribe` over HTTPS. On HTTP 401 it requests a refreshed token and retries once. Redirects are blocked. There is no fallback to a paid API.
- The plugin replaces control characters and line breaks with spaces before returning text to Orca. It does not log or persist recordings, transcripts or ChatGPT tokens. Orca, Codex and ChatGPT handle their own data separately.

## Update or remove

Orca updates independently. For a Git install, run `orca plugin update mderk.codex-dictation` to get the latest version tag. Review any new access. A commit-pinned install stays pinned.

Another process could use the saved port once the listener stops. Before disabling or removing the plugin, switch to another speech model or turn off Voice. Remove the saved **OpenAI-compatible provider** in Voice if it still points to this plugin. Under **Plugins → Installed**, turn off the switch to stop the listener or choose **⋯ → Remove…** to delete plugin data. The CLI equivalent is `orca plugin uninstall mderk.codex-dictation`. After reinstalling, copy the new key.

[Development and tests](CONTRIBUTING.md) · Tested with Orca 1.4.324 and Codex CLI 0.179.0 on macOS.
