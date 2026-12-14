# NUX MG-30 Preset Loader

A Windows desktop application for editing, organizing, and loading NUX MG-30
presets. The app combines a SvelteKit/TypeScript interface with a Tauri v2
Rust backend that communicates with the MG-30 over MIDI and can generate or
refine presets with Gemini or a local Ollama server.

The checked-in Tauri bundle configuration produces a Windows NSIS installer.
Browser end-to-end tests simulate the Tauri bridge and MIDI device; they do not
replace testing with the desktop app and a physical MG-30.

## Features

- **JSON Loader (`/`)** — edit and validate MG-30 preset JSON, format pasted
  configs, undo/redo edits, and reset the editor and device to the current
  preset baseline. Slider values update immediately while each drag creates one
  undo step.
- **Signal chain editor** — choose block models, edit parameters, enable
  supported effect swaps, configure IR microphones, and reorder the chain.
- **Preset library** — save presets locally, preview a selected preset without
  sending live CC, explicitly load presets to the device, delete saved presets,
  and import or export JSON files.
- **Device loading** — send model, parameter, bypass, swap, and chain-order
  commands to a connected MG-30. Live CC is enabled only after a successful
  device load; preview mode keeps edits local.
- **Save to the pedal** — write the loaded patch into a preset slot on the MG-30,
  name included, using the protocol's snapshot → write → commit → verify
  sequence. The target slot's current name is read first so an overwrite is
  confirmed rather than assumed.
- **Tone safety** — generated patches are checked for output-stage overload, un-gated\n noise and runaway feedback before they reach the pedal; deliberate fuzz or lo-fi\n dirt is kept. The same check is available for any patch in the editor.\n- **AI Loader (`/ai-loader`)** — create or refine a tone using Gemini or Ollama,
  or copy a prompt for use with a web-based AI service.
- **AI Additional Info (`/ai-info`)** — view rendered Markdown reasoning and
  the last generated JSON output.

## Requirements

For frontend development and tests:

- Node.js `>=22.17.0` (required by the installed SvelteKit version).
- npm.

For the Tauri desktop app on Windows:

- Rust stable toolchain.
- Microsoft C++ build tools (Visual Studio Build Tools with the C++ desktop
  workload).
- Microsoft Edge WebView2 Runtime.
- The NUX MG-30 USB MIDI driver, if required by your Windows installation.

See the official [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/)
for platform-specific setup details.

## Setup

Clone the repository and install the locked dependencies:

```powershell
git clone https://github.com/feril68/nux-mg30-loader-tauri.git
cd nux-mg30-loader-tauri
npm ci
```

Start the full desktop app in development mode:

```powershell
npm run tauri -- dev
```

Tauri starts the Vite development server on `http://localhost:1420`. The app
needs Tauri's native bridge for MIDI and file operations; running `npm run dev`
by itself opens only the frontend and does not provide those native commands.

Build the frontend or create the configured Windows installer:

```powershell
npm run build
npm run tauri -- build
```

## Quality gates

The repository enforces one style and one lint baseline. Run the same checks
locally that CI runs on every push and pull request:

```powershell
npm run format:check   # Prettier, including Svelte files
npm run lint           # ESLint (TypeScript + eslint-plugin-svelte)
npm run check          # svelte-check / TypeScript
npm run test           # Vitest unit tests
npm run test:e2e       # Playwright, mocked Tauri bridge
```

The end-to-end suite also runs an axe accessibility scan of all three pages and
a keyboard-only pass over the preset list, the block drawer and chain
reordering. Two Playwright screenshot baselines (`e2e/visual.spec.ts`) guard the
JSON loader and block drawer against style regressions; they are captured on
Windows and skipped on other platforms because text rendering differs. Refresh
them after an intentional visual change:

```powershell
npx playwright test e2e/visual.spec.ts --update-snapshots
```

`npm run format` rewrites files in place, and `npm run lint:fix` applies the
automatic ESLint fixes. The Rust side has the same treatment:

```powershell
cargo fmt --manifest-path src-tauri/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml
```

CI (`.github/workflows/ci.yml`) runs the frontend gates and a production build
in one job, the Playwright suite in a second, and Rust formatting plus tests in a
third.

## Window and updates

The window remembers its size and position between launches (Tauri's window-state
plugin), so enlarging the editor sticks.

The version in the header (`v1.0.0`) is a button that checks for a newer release,
and the same check runs once at launch. A check only _reports_: nothing is
downloaded or installed, and this repository does not ship an update endpoint or
signing key, so out of the box the check answers "Update checks are not
configured for this build."

To enable real update checks:

1. Generate a signing keypair once, keeping the private key outside the repo:
   `npm run tauri -- signer generate -w ~/.tauri/mg30.key`
2. In `src-tauri/tauri.conf.json`, fill in the existing (empty) `plugins.updater`
   block: the generated public key as `pubkey` and the URL that will serve
   `latest.json` in `endpoints` (for GitHub Releases:
   `https://github.com/<owner>/<repo>/releases/latest/download/latest.json`).
   Keep the block present even when it is empty — the plugin refuses to start
   without it, which `cargo test` now checks.
3. Set `bundle.createUpdaterArtifacts` to `true` and export
   `TAURI_SIGNING_PRIVATE_KEY` (plus its password, if any) when building, so the
   installer is signed and the release metadata is produced.
4. Publish the signed installer and `latest.json` to that endpoint.

Installing an update from inside the app is deliberately not implemented yet;
when an update is available the app names the version and points at the releases
page.

## Connecting to an MG-30

1. Connect the MG-30 over USB and make sure Windows recognizes it as a MIDI
   output. Install or update the device driver if it is missing.
2. Launch the app with `npm run tauri -- dev` or open the packaged application.
3. The app periodically searches for a MIDI output whose name contains
   `MG-30` (case-insensitive) and connects when it finds one.
4. Select a saved preset and choose **PREVIEW** to inspect it without changing
   the device, or choose **LOAD PRESET** to load it and enable live CC.
5. With live CC on, opening a block in the editor also moves the pedal's display
   to that block (control change 78), so the hardware screen shows the parameter
   being changed instead of whatever screen it was left on. It only changes the
   display: no model, knob or sound is touched. Below ~50 ms the pedal drops
   messages, so rapid block switching is coalesced into the last selection.
6. The app also **listens** to the pedal: while live CC is on, turning a knob or
   changing a model on the unit updates the editor to match. The pedal reports
   its state as CCs, so no extra protocol is involved. Log-scaled cut parameters
   are mapped back approximately, since several values share one knob position.
   Editing the JSON text turns live CC off by design, which also pauses this
   mirroring until a patch is loaded to the device again.

The application sends MIDI control-change and SysEx messages. Browser tests
mock these messages; a final device smoke test is still needed to verify the
driver, physical connection, and device response.

## AI providers

Open **AI SETTINGS** on the AI Loader page and choose a provider:

- **Gemini** — create an API key in
  [Google AI Studio](https://aistudio.google.com/app/apikey), then enter the
  key and model in AI Settings. The backend sends requests to Google's
  Generative Language API, so an internet connection is required.
- **DeepSeek** — create an API key at platform.deepseek.com, then enter the key
  and a model (`deepseek-flash`, or `deepseek-v4-pro`). Requests go to
  `https://api.deepseek.com/chat/completions`. Thinking mode is on by default
  (effort `high`) and can be set to `low`, `max` or `off` in AI settings; it costs
  extra seconds before the patch appears, and the DeepSeek request allows 180 s.
- **Ollama (Local)** — enter a model available to your Ollama installation.
  Ollama must be running locally at `http://127.0.0.1:11434`, which is the
  backend's configured endpoint. Pull a model first with `ollama pull <model>`
  and start the service with `ollama serve` if it is not already running.
  Remote APIs and local models can be compared on the same brief: the tone-safety
  report shows how many values each model needed repaired.

## Preset names and the patch list

New presets are named `Artist - Song - Instrument - Model` (for example
`Metallica - One - Guitar - deepseek-flash`). The AI Loader composes that name
from the brief plus the model that answered; the JSON Loader asks for the four
fields when a name does not follow the convention yet, and each row in the patch
list has **RENAME** to fix an older, free-form name.

The four fields are stored with the preset, so the patch list can:

- **search** by name, artist, instrument or model (the box at the top of the list),
- **sort** by recent, name or artist.

AI notes are not part of the patch. They are stored beside the preset and shown
on the editor's **NOTES** tab, where they render as markdown and can be edited;
the patch JSON stays a pure tone definition.

## Where your patches live

The preset library is a JSON file in the app's data directory
(`%APPDATA%\<app>\presets.json` on Windows). Every change is written there
immediately, with a recovery copy kept in web storage; if the file is missing on
startup, a library from an earlier version is migrated into it automatically.

For an off-machine backup, open the patch list and choose **BACKUP** — it writes
every preset to `mg30-preset-library.json` in your Downloads folder. **RESTORE**
merges such a file back in, keeping the newer copy of any preset that exists on
both sides.

## Security notes

- **API keys** — the Gemini and DeepSeek keys are kept in the operating system's credential
  store (Windows Credential Manager) under the accounts `gemini-api-key` and
  `deepseek-api-key`; neither is written to web storage. A key stored by an older
  version is moved into the credential store on first launch. If it is unavailable either
  key falls back to web storage and the app says so.
- **Content Security Policy** — the webview runs with a CSP that allows only
  same-origin resources plus the Tauri IPC endpoints; remote scripts, frames,
  objects and form posts are blocked. `style-src` and `script-src` also allow
  inline code because SvelteKit's SPA bootstrap and the fader fills need it.
- **External links** — links in generated patch notes open in your browser
  through a native command that accepts `http`/`https` only, so the app window
  never navigates away from the editor.
- **Everything else** (AI settings apart from the key, generated JSON, patch
  notes) is stored in the app's local web storage. Prompts sent through Gemini
  go to Google's service; Ollama requests go to the local Ollama service.
  **COPY PROMPT FOR WEB CHAT** only prepares a prompt for you to paste into a
  service of your choice.

## Preset JSON

The JSON Loader expects an object containing `chainOrder` and all ten required
effect block objects: `wah`, `compressor`, `efx`, `amp`, `ir`, `eq`,
`noiseGate`, `mod`, `delay`, and `reverb`. `chainOrder` contains the nine
movable blocks (all except `wah`). Each block must be an object; unused blocks
can be empty objects. Model and parameter names are case-sensitive and must
match the MG-30 dictionaries used by the app.

A block is switched off on the pedal with `"bypass": true`, which keeps its
`name` and parameters (the pedal encodes this as the model number plus 64). An
empty object means the block was never configured, which the editor shows as
`OFF`; selecting a model clears the `bypass` flag again.

### Preset names

The pedal stores names in 16 seven-bit slots, so the app follows the same rule
everywhere a name is entered or saved:

- **16 characters maximum**, trimmed of leading/trailing spaces.
- **Printable ASCII only** (`0x20`–`0x7E`). Accented letters, emoji and CJK are
  structurally impossible; the app strips them rather than letting the pedal
  truncate mid-word.
- Names are zero-padded on the wire and read back up to the first NUL.

The save dialog shows the sanitised name and its character count before writing.

The following is a valid minimal structure:

```json
{
  "reorderMode": "fast",
  "chainOrder": ["noiseGate", "compressor", "efx", "amp", "ir", "eq", "mod", "delay", "reverb"],
  "wah": {},
  "compressor": {},
  "efx": {},
  "amp": {},
  "ir": {},
  "eq": {},
  "noiseGate": {},
  "mod": {},
  "delay": {},
  "reverb": {}
}
```

## Tests and checks

```powershell
npm test
npm run test:coverage
npm run test:e2e
npm run check
npm run build
```

- `npm test` runs Vitest unit and component tests.
- `npm run test:coverage` generates a coverage summary and an HTML report in
  `coverage/`.
- `npm run test:e2e` starts the Vite server and runs the Playwright Chromium
  browser tests. Install Chromium once on each machine with:

  ```powershell
  npx playwright install chromium
  ```

- `npm run check` runs Svelte and TypeScript diagnostics.
- `npm run build` builds the frontend. `npm run tauri -- build` packages the
  desktop app.

The automated browser tests mock Tauri and MIDI, so they require neither an
MG-30 nor AI-provider credentials. They do not test the native Rust commands
against real drivers, Gemini, Ollama, or hardware.

## License

This project is released under the [MIT License](./LICENSE). You may use,
modify, distribute, sublicense, and sell copies of the project, provided you
include the copyright and license notice. The software is provided without
warranty or liability; see [LICENSE](./LICENSE) for the full terms.

## Project layout

```text
src/
  routes/             JSON Loader, AI Loader, and AI Additional Info pages
  lib/ai/             AI generation, storage, and workflow logic
  lib/components/     Shared Svelte UI components
  lib/json/           JSON paste and editor helpers
  lib/mg30/           Presets, config editing, MIDI mapping, and state
  lib/mg30/core/      MIDI engine, scaling, and SysEx helpers
src-tauri/
  src/                Rust Tauri commands for MIDI, AI requests, and files
  resources/          Bundled AI prompt templates
e2e/                  Playwright browser end-to-end tests
```

If a dev server is killed instead of stopped, Vite can refuse to start with
`Pass --bypass-lock to bypass this check`. Delete the stale lock and retry:
`Remove-Item -Recurse -Force node_modules/.vite/lock`. The Playwright harness
already passes `--bypass-lock`, so this only affects manual `npm run dev`.

## Tone safety

A generated patch is checked before it is saved or loaded, and the editor can
check any patch — generated, imported or hand-written — from the `SAFETY` chip in
the patch header.

What it looks at:

- **Output-stage overload**: amp `master` + `level` plus the cabinet's `levelIr`
  (dB) and any compressor makeup gain. This is the usual cause of crackling that
  only appears on hard playing.
- **Un-gated high gain**: an amp above 60 gain with no usable gate, or gate
  sensitivity below the noise floor — the hiss between notes.
- **Runaway effects**: delay `feedback`/`repeat` above 45, reverb level above 50 on
  a long decay.
- **Warnings only**: very hot cabinet level, extreme bass on high gain, compressor
  clipping in a patch whose character is clean.

What it deliberately does **not** do: it never removes fuzz, drive or amp dirt.
Character decides the policy — `Clean` repairs everything, `Crunch & drive` keeps
the dirt and repairs overload/noise, `Lo-fi / crackle` keeps both overload and
reverb and only fixes artefacts. `Auto` infers the character from the brief and
the patch.

Controls:

- **PATCH SAFETY** in AI settings: `Repair` (default), `Warn only`, `Off`.
- **Tone character** on the AI Loader form, or `Auto`.
- After a repair the notice offers **USE ORIGINAL**, which loads the untouched
  model output so the two takes can be compared.
- `APPLY FIXES` in the editor is one undo step and is mirrored to the pedal when
  live CC is on.

The thresholds in `src/lib/ai/presetSafety.ts` are heuristics, not physics: the
pedal's internal gain mapping is undocumented, so tune the constants by ear.
