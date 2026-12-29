# Changelog

## Unreleased

- Run the shared Codex adapter as a Linux user service. Configure Voice on a running Orca host with a separate setup helper. The Mac plugin keeps its existing permissions.

## 0.4.0

- Check sign-in without requesting a token, restrict CLI lookup to absolute PATH entries and normalize control characters and line breaks in transcripts. See the [security review](SECURITY.md).
- Show a neutral status after an invalid recording or model. Orca still gets the error for that request, and the tooltip explains the last rejection.
- Add English and Russian setup guides, privacy details, a setup preview and directory artwork.
- Add automated checks for the adapter, setup window and both guides.
- Publish under the MIT license. No new permissions or commands since 0.3.0.

## 0.3.0

- Open a floating macOS setup window from the Dictation status item. Copy the address, model and local key one at a time without leaving Voice settings.

## 0.2.0

- Configure the loopback port and copy the active Base URL from the palette.

## 0.1.0

- Connect Orca Voice to ChatGPT through a local adapter and a Codex CLI session.
