# Codex Dictation for Orca

Dictate into Orca terminals and chats on macOS using the ChatGPT account signed into your local Codex CLI. Keep Orca's microphone selector, shortcut, recording indicator and text insertion. Dictation does not use the clipboard or simulate a paste.

This is an independent plugin. It uses ChatGPT's **undocumented** transcription endpoint. Availability, limits and behavior can change. A successful Codex login does not guarantee transcription access. No OpenAI Platform API key is required.

[Инструкция на русском](README.ru.md)

## Setup

1. Use Orca **1.4.324 or later** on your Mac. Install the [Codex CLI](https://developers.openai.com/codex/cli/) and run `codex login` with ChatGPT. Check with `codex login status`. API-key sessions are unsupported.
2. Open **Settings → Plugins**, install from Git URL `https://github.com/mderk/orca-codex-dictation`, review the worker access and enable the plugin. Alternatively run `orca plugin install mderk/orca-codex-dictation` and review the approval command Orca prints.
3. Click **Dictation** in the status bar to check the local sign-in. From Orca's command palette, run **Codex Dictation: Copy local API key**. This replaces your clipboard with a random local key. Paste it only into the local provider below.
4. Open **Settings → Voice**, choose **OpenAI Compatible** and save these values.

| Field | Value |
| --- | --- |
| Base URL | `http://127.0.0.1:18765/v1` |
| Model | `codex-dictation` |
| API key | Paste the local key from step 3 |

5. Enable voice dictation, grant Orca microphone access and try **Test**. Focus the target terminal or chat. Press **⌘E** to start and again to finish in Toggle mode. The shortcut is configurable. Leave AI cleanup off if you only want the transcript.

## What runs on your Mac

- A trusted Node.js worker runs with your user account's privileges while enabled. Its only Orca capability is `secrets:own` for the local key. No terminal access, separate recorder, app patch or extra daemon is needed.
- Orca sends a WAV to `127.0.0.1:18765/v1/audio/transcriptions`. Only authenticated requests to this loopback address are accepted. Treat the local key as private. Anyone with access to it on your machine can request transcriptions through your account.
- The worker starts `codex app-server` over standard input/output per request, checks for a ChatGPT session and uses its token in memory. It uses the Codex environment visible to the worker, which may differ from a managed account selected in a terminal. It does not read browser cookies or save the ChatGPT token.
- The worker sends the recording and optional language hint to `https://chatgpt.com/backend-api/transcribe`. No redirects, server selection or paid API fallback. The server chooses the speech model. The adapter returns text to Orca and does not log or persist recordings or transcripts. Orca and ChatGPT have their own data handling settings.
- The adapter accepts one recording at a time, up to 20 MiB, with a 60-second timeout. Orca may apply a shorter timeout. Disabling the plugin stops the listener. Change the Voice provider before disabling it.

## Troubleshooting

| Symptom | Action |
| --- | --- |
| Local key rejected | Copy the key from the plugin again and save the Voice settings. Never paste a Codex token here. |
| CLI missing or signed out | Check `codex login status` and the executable available to Orca. The worker checks Homebrew, `~/.local/bin`, `~/.codex/bin` and PATH. |
| Port in use | Disable any second copy, check which app owns port 18765 and restart the plugin. Do not enter your key until the worker is listening. |
| 403 or 429 | Check account access or wait for rate limits. The plugin cannot override server policy. |

## Development

The worker uses Node built-ins. Run from a checkout with the Orca CLI available.

```sh
orca plugin validate . --json
orca plugin inspect . --json
orca plugin test . --json
orca plugin check . --json
```

Tests use loopback sockets, a simulated Codex subprocess, a mock Orca host and synthetic fixtures. They do not use your account or contact ChatGPT. The separate manual check is **Settings → Voice → Test** with a short, non-sensitive phrase. Verify that only editable text appears before sending it.

Tested with Orca 1.4.324 and Codex CLI 0.179.0. Install updates from the same Git repository with `orca plugin update mderk.codex-dictation`. Orca itself continues to update independently.
