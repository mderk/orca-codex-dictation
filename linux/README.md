# Codex Dictation on an Orca Linux host

The user service and the Mac plugin share the same transcription adapter. The phone sends audio to the computer serving its session. That computer uses its own Codex ChatGPT login. The adapter sends the recording to ChatGPT over HTTPS. No adapter port needs to be exposed to the phone.

## Requirements

Use a non-root account running an existing headless Orca server with a private `~/.orca` profile, systemd user services, `ss`, Node.js 24 or newer, and Codex CLI signed in with ChatGPT. The service searches `~/.local/bin`, `/usr/local/bin`, `/usr/bin` and `/bin`. Run `codex login status` as the service user. Check that cloud speech is allowed on the host.

The setup helper uses internal Orca source APIs. It was built with the 1.4.326 sources and tested with the 1.4.263 Linux server. Other builds can change the credential store or speech RPC. Use a reviewed checkout with its dependencies already installed. No Orca fork or desktop process is required on Linux.

## Setup

1. From this repository on the build machine, build the one-time setup tool. The second argument is an absolute output filename.

   ```sh
   sh linux/build-connect.sh /path/to/orca /path/to/connect.cjs
   ```

2. Copy `connect.cjs` and the plugin’s `src/` and `linux/` directories from the same revision to a private staging directory on Linux. Keep both directories next to `connect.cjs`. Do not copy the Orca checkout or credentials. Run these commands there as the Orca user.

   ```sh
   node connect.cjs --check
   sh linux/install.sh
   node connect.cjs --configure
   node connect.cjs --check
   ```

   The first check can report that no compatible provider exists yet. The installer checks sign-in, creates or reuses the local key, installs the adapter in `~/.local/share/orca-codex-dictation`, and enables the user service. It restarts only the adapter. Run the installer again from a fresh checkout to update the service.

   Configuration requires the existing host-file secret store and refuses to replace a different provider or selected model. It saves the local URL, key and model together through Orca's encrypted provider store, then selects the ready model through the running server. Remove the staged helper when finished.

3. On Android, choose **Settings → Voice → Transcribe on → Computer** if shown. This follows the computer for the current session. **Automatic** prefers on-device recognition when available. Start new dictations in sessions on each computer to verify the result. A mobile client needs no copy of either key.

## Operation

- Check `systemctl --user status orca-codex-dictation.service`. The listener is `http://127.0.0.1:18765/v1` and the model is `codex-dictation`. Keep the listener private.
- A different process on the host could occupy the port while the adapter is stopped. Disable Voice before stopping it. For removal, clear the matching Voice provider, then run `systemctl --user disable --now orca-codex-dictation.service`. Remove only this service's unit, application directory and private key once no client references it. Reload user units with `systemctl --user daemon-reload`.
- The local bearer key is stored in `~/.config/orca-codex-dictation/key` with mode 0600. Keep it separate from source and logs. A missing or unreadable key requires reconnecting Voice. The service runs with the same account privileges as Codex. See the [security notes](../SECURITY.md).
