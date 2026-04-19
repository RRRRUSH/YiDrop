# YiDrop

YiDrop is a lightweight desktop translator for Windows and macOS.

## Current implementation

- Minimal React desktop UI for typed translation
- Provider settings for `provider`, `baseUrl`, `apiKey`, `model`
- Native command layer for translation and API connectivity testing
- Local settings persistence
- Autostart integration scaffolded through the Tauri autostart plugin
- Tray initialization scaffolded in the native shell
- Selection translation requirement documented and exposed as a native feature status entry

## Project layout

- `src/`: React UI
- `src-tauri/`: native desktop shell and translation commands
- `dist/`: frontend production build output

## Run frontend checks

```powershell
npm run lint
npm run build
```

## Intended desktop run

```powershell
npm run tauri:dev
```

## Environment blocker

The frontend is building successfully, but the local Rust toolchain cannot currently download crates from `crates.io` on this machine because Cargo fails TLS negotiation with Windows Schannel:

- `SEC_E_NO_CREDENTIALS (0x8009030E)` while requesting `https://index.crates.io/config.json`

Until that host-level TLS issue is fixed, `cargo check` / `tauri dev` cannot complete.

## GitHub status

The local project lives at:

`D:\Code\Project\Resources\YiDrop`

Remote repository creation is not yet completed because this session does not have a usable GitHub credential for direct repo creation, and the GitHub connector available here does not expose a `create repository` operation.
