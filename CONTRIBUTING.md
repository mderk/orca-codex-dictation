# Development

Use macOS, Node.js 24, Swift (Xcode or Command Line Tools) and the Orca CLI. The plugin runs from source. No package install or build step is required.

## Local checks

From the repository root, run the same standalone checks as GitHub Actions.

```sh
node --test src/adapter.test.mjs src/setup.test.mjs src/docs.test.mjs linux/key.test.mjs
swiftc -typecheck src/Setup.swift
```

With the Orca CLI, also run the host checks. The full test suite includes worker lifecycle tests that import `orca/testing` through Orca’s test runner.

```sh
orca plugin validate . --json
orca plugin inspect . --json
orca plugin test . --json
orca plugin check . --json
```

The tests use loopback sockets, synthetic recordings, a mock host and simulated subprocesses. They do not need a microphone, Codex credentials or a ChatGPT connection. Avoid including real local keys, tokens, recordings or transcripts in issues, logs and fixtures.

## Manual verification

Follow [the setup guide](README.md) on a Mac with a ChatGPT session. This check sends audio to ChatGPT. Use a short, non-sensitive phrase. Check the transcript in Voice, then dictate into an empty chat input and inspect the text without sending it. Check the menu commands and the floating panel with the same provider. When testing port changes, restore the original port and Voice URL together.

## Release checks

Keep the version in `orca-plugin.json` and the client version in `src/codex.mjs` together. Update [the changelog](CHANGELOG.md) and both guides when the behavior changes. Review the grants, run all checks, then verify the committed package from a clean checkout with `orca plugin release-entry . --json`. A release tag must match the manifest version with a leading `v`. The [community directory](https://orca.dev/plugins/add/) checks the latest tagged release of a public repository with the `orca-plugin` topic.
