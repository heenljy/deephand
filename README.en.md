[中文](README.md) | English
# deephand · DSH for Android

Port the official [DeepSeek Harness](https://www.npmjs.com/package/@deepseek-ai/dsh) (DSH) to Android and package it as a **standalone app**.

This project does the **porting and packaging**: it embeds a Node runtime that can actually run inside an Android app sandbox, so upstream DSH's web UI and agent capabilities work directly on a phone. On top of that it adds the Android-side pieces: device control, file bridging, appearance, and self-update.

Install one APK and it works: no Termux, no proot, no root, no computer.

[Downloads](https://github.com/heenljy/dsh-android/releases) · [Screenshots](#screens) · [Migration guide](migration/README.md) · [Issues](https://github.com/heenljy/dsh-android/issues)

> **Keep your old app installed.** If you use `com.dsh.android`, the new `com.deephand.app` installs alongside it with separate storage. Follow the [migration guide](migration/README.md) and verify your data before uninstalling the old app. Matching package IDs and signatures support an in-place upgrade.

## What's new in deephand 1.1.22

- Redesigned the composer, sidebar and settings. Preview Light, Dark and System in General settings and adjust text, code and terminal fonts separately.
- Open plugins and scheduled tasks from the sidebar. Check turns, token usage and context usage below the composer.
- Drafts enter session history only on first send. Verified empty legacy sessions move to local trash on startup. There is no in-app restore button.
- The Work file panel lists files read or written in the current session. Fixed deletion errors, whale movement when switching modes and button flicker when changing themes.
- Check for updates under Settings → App updates. Tap the whale five times during startup to open diagnostics.

| Android release | 1.1.22 (10122) |
| --- | --- |
| Bundled DSH | 0.3.0-rc.3 |
| APK | `DSH-Android-v1.1.22-deephand.apk` (ARM64, about 206 MB) |
| Repository build baseline | 1.0.27, see section 8 |

APK SHA-256

```text
8aa1a7f0b445c0f29e71450437f67845903fa759a08a0029d6f483c64815d0dd
```

---

## 1. Overview

Upstream DSH is a Node application for desktop Linux/macOS. Android has no glibc, and a normal app cannot fork a child process to execute arbitrary binaries, so "install DSH as-is" does not work.

This project:

1. Uses **Termux's bionic builds** (node / bash / ripgrep plus the required shared libraries) as the runtime — the only kind that actually executes JavaScript inside an Android app sandbox;
2. Packs that runtime together with `@deepseek-ai/dsh` and its dependencies into `assets/runtime.tar.gz` inside the APK;
3. Extracts it to the app's private directory on launch, then starts `dsh web` as a child process;
4. Hosts upstream's web UI in a WebView, and fills in what DSH lacks on Android from the Java side (file picking, share-to-open, screenshots and gestures, speech, self-update).

**Where the work comes from** (this matters):

| Layer | Who made it | How it appears here |
|---|---|---|
| DSH core | DeepSeek, MIT | Mobile components and session persistence adapted in 1.1.22 |
| Node / bash / coreutils runtime | Termux builds, respective licenses | Embedded as-is |
| Android port and packaging (basis) | **[yhm080315-sudo/dsh-android](https://github.com/yhm080315-sudo/dsh-android)**, MIT | 14 Java classes, `docs/PITFALLS.md`, `docs/SHIZUKU.md`, `THIRD-PARTY.md` — carried over verbatim |
| **Additions and changes in this fork** | **This repository's maintainer** | See "Relationship to upstream" below |
| Mobile plugins | Third parties and this project | See section 13 |

> This project does **not** reimplement DSH's agent, session management, or tool system, and does not claim those upstream capabilities as its own contribution.

**Relationship to upstream (this is a fork)**

This project is a **fork of [yhm080315-sudo/dsh-android](https://github.com/yhm080315-sudo/dsh-android) (MIT)**, not a from-scratch project.

- **Upstream**: the original DSH-for-Android packaging work. Its 14 Java classes and `docs/PITFALLS.md`, `docs/SHIZUKU.md`, `THIRD-PARTY.md` are upstream's and are **carried over verbatim** here
- **Added by this fork**: `SplashView` (launch animation), `SessionFilesBridge` (session file panel), `WebContract` (page contract), `app/assets/ui-default.js` / `ui-default.css` (mobile UI rework), splash fonts and artwork, the `dsh-deephand-preview` plugin, and the sherpa-onnx speech runtime plus the `dsh-speech-sherpa` plugin
- **Modified by this fork**: `MainActivity` (+35 KB), `NodeServer` (+3 KB), `patches/apply-payload-patches.sh` (+3.5 KB), `scripts/build-app.sh`
- **Versions**: Android port based on v1.0.24, repository `VERSION` 1.0.27, release 1.1.22 with DSH 0.3.0-rc.3.

**Version policy for the historical 1.0.x branch**

This project is developed from upstream DSH Android **v1.0.24**. To keep the current Android runtime environment and porting approach stable, it **does not proactively sync later upstream releases**. Necessary security fixes and compatibility fixes are pulled in selectively, case by case.

What that means:

- **No version tracking**: changes from upstream v1.0.25 and v1.0.26 are not merged automatically; the embedded DSH stays at 0.2.1-rc.2
- **Selective adoption**: when a security issue or a device-reproduced compatibility problem appears, the corresponding fix is evaluated and merged on its own
- **Divergence accumulates**: the gap with upstream grows over time; treat this repository and upstream as two distinct distributions, not interchangeable ones
- **Want the newest**: use the upstream repository's releases. This repository is positioned as "a stable branch off v1.0.24 plus this fork's UI and speech work"

- **Upstream has, this repo does not**: the `dsh-attachment-maintenance` plugin; upstream ships `dsh-speech-sherpa` 0.1.2 while this repo ships 0.1.1

MIT requires retaining the original copyright notice: the `Copyright (c) 2026 DSH for Android contributors` line in `LICENSE` matches upstream and is unchanged. Upstream author and repository are credited in §14.

---

## 2. Features

### 2.1 Chat and Work modes are separated

The app has two working styles that do not interfere with each other:

| Mode | For | Carries |
|---|---|---|
| **Chat** | Everyday questions | Chat, with search and optional memory if configured |
| **Work** | Writing code, editing files, running commands | Shell, file operations, and other work tools |

**The problem it solves**: an ordinary chat accidentally triggering a shell command or a file change.

It is enforced at two layers:

- **Separate directories**: Chat uses a dedicated `.dsh-chat` directory. Work uses the chosen workspace.
- **Mode-aware UI**: Choose a workspace before sending. Open the file panel in the top right after starting a Work session.

### 2.2 Long-term memory (optional, a separate project)

The memory engine is a **[separate project, tan-memory](https://github.com/heenljy/tan-memory)**. It is **not built into this app** and **not shipped in the APK**.

- It is installed as a **plugin**: drop its tgz into `/sdcard/deephand/plugins/` and restart the app
- Once installed it works with DSH's existing capabilities: memory enters context through the system prompt, retrieval goes through `memory_search` / `memory_recall`, and its management page lives at `/memory`
- It pairs well with mode separation: long-term memory matters most in Chat mode, while Work mode leans on code and file context
- The UI already reserves a mount point for its memory panel (`/memory?embed=1`); **without the plugin that panel does not exist**

> So: **having the memory plugin installed is not the same as the app shipping memory.** Keep the two separate when describing this project elsewhere.

### 2.3 Client and experience work

- **UI rework**: `app/assets/ui-default.js` / `ui-default.css` adapt upstream's web UI to mobile — safe-area handling, mode-aware control visibility, sidebar and header layout, and a preview back button that follows the real header height
- **Android adaptation**: WebView hosting, `<input type=file>` wired to the system picker, "open produced files in another app", unpack-then-execute (the reason for targetSdk 28), and the bionic runtime swap
- **Launch animation**: Native `SplashView` shows the whale and progress. Tap the whale five times for diagnostics.
- **On-device speech**: `SpeechBridge` + sherpa-onnx + SenseVoiceSmall. Download the model once for local recognition.

### 2.4 Character cards (planned)

**Planned; not part of 1.1.22.** This section is reserved for a later release; the current APK does not have this feature.

### 2.5 Porting and runtime (the project's foundation)

- Embedded bionic runtime (Node, bash, ripgrep, core utilities); the APK is self-contained
- Extracts to the private directory on launch and runs `dsh web` as a child process; upgrades rename the old tree aside instead of deleting in place, avoiding `EACCES` stalls
- Device control (capture/tap/swipe/type/OCR), diagnostics, and optional self-update are covered in later sections
- `patches/` maintains a dozen-plus payload patches for bionic and Android sandbox differences; `scripts/check-tag.sh` performs mechanical pre-release checks
<a id="screens"></a>

## 3. Screenshots

<p align="center">
  <a href="docs/images/01-splash.jpg"><img src="docs/images/01-splash.jpg" width="31%" alt="Launch screen in dark mode"></a>
  <a href="docs/images/04-home-chat-mode.jpg"><img src="docs/images/04-home-chat-mode.jpg" width="31%" alt="Chat home in dark mode"></a>
  <a href="docs/images/03-home-work-mode.jpg"><img src="docs/images/03-home-work-mode.jpg" width="31%" alt="Work home with a folder selected in light mode"></a>
  <br>
  <sub>Launch · Chat · Work</sub>
</p>

<p align="center">
  <a href="docs/images/02-sidebar.jpg"><img src="docs/images/02-sidebar.jpg" width="31%" alt="Sidebar with workspaces, plugins and scheduled tasks"></a>
  <a href="docs/images/05-conversation.jpg"><img src="docs/images/05-conversation.jpg" width="31%" alt="Conversation with turn count, token usage and context usage"></a>
  <a href="docs/images/06-appearance.jpg"><img src="docs/images/06-appearance.jpg" width="31%" alt="General settings with theme, language and font controls"></a>
  <br>
  <sub>Workspaces and shortcuts · Conversation and token usage · General settings</sub>
</p>

---

## 4. Architecture

```
┌─────────────────────────────────────────────────────────┐
│ MainActivity                                            │
│  ├─ log panel / control buttons / WebView host          │
│  ├─ LauncherTheme    console colors + background (/sdcard) │
│  ├─ onShowFileChooser → system picker → stage → page    │
│  └─ onConsoleMessage → browser console into the app log │
├─────────────────────────────────────────────────────────┤
│ NodeServer (foreground service)                         │
│  ├─ prepare()        extract payload (rename old tree aside) │
│  ├─ prepareProfile() build the profile node_modules view │
│  ├─ start dsh web, mirror stdout/stderr to a /sdcard log │
│  ├─ restoreUserState() / backupUserState() credential + profile mirror │
│  └─ env: PATH / HOME / TMPDIR / LD_LIBRARY_PATH …       │
├─────────────────────────────────────────────────────────┤
│ Device and file bridges                                 │
│  ├─ DeviceServer / DeviceShell   127.0.0.1 device control │
│  ├─ DshAccessibilityService      gestures and UI reading │
│  ├─ ScreenProjection             MediaProjection capture │
│  ├─ FileBridge / SessionFilesBridge  produced files      │
│  ├─ SpeechBridge                 ASR (sherpa-onnx)       │
│  └─ DiagnosticServer             read-only status page   │
├─────────────────────────────────────────────────────────┤
│ TarExtractor   hand-written tar parser (PAX / GNU long names) │
│ SelfUpdater / UpdateProvider   optional self-update     │
│ RuntimeProbe / WebContract     runtime and page contract checks │
└─────────────────────────────────────────────────────────┘
          ↓ embedded payload assets/runtime.tar.gz
   usr/bin/{node,bash,rg,…}        bionic binaries
   dsh/node_modules/@deepseek-ai/… upstream DSH and dependencies
   dsh/node_modules/<third-party plugins>   see §13
```

**Startup**: extract the payload → build the profile's `node_modules` view → sideload `/sdcard/deephand/plugins/*.tgz` → start `dsh web` → poll the page until the client plugin graph is injected → attach the WebView.

---

## 5. Android device control

> These are host capabilities. The 1.1.22 runtime contains no standalone `dsh-screen-operate` package. Permissions alone do not provide model tools. Chat requires none of these privileges.

Ordinary apps cannot invoke `screencap` / `input`. `DeviceShell` picks a backend **per operation type**, not one global channel:

| Order | Channel | What the user does | What it enables |
|---|---|---|---|
| 1 | **Accessibility + screen capture** | enable accessibility, grant capture once | tap ✓ swipe ✓ type ✓ read UI ✓ screenshot ✓ |
| 2 | **Shizuku** | install Shizuku, allow once | the above + arbitrary shell commands |
| 3 | **root** | already rooted | everything |
| — | none | — | returns `NO_PRIVILEGE`, listing the three paths |

- **Screen-capture grants do not survive a process restart** (single-use system token); grant again
- **Accessibility cannot take screenshots**, so capture prefers MediaProjection
- Missing permissions **never fail silently**; the error lists all four paths
- All three channels implement one `Backend` interface; a new channel is one class plus one routing line

See [docs/SHIZUKU.md](docs/SHIZUKU.md).

---

## 6. Install and use

Download the APK from Releases and install it (allow "install unknown apps").

- Wait for extraction, then sign in to DeepSeek or configure an API key. Model calls require internet access and provider charges may apply.
- Data lives in the app's private directory: `files/home/.dsh/` (sessions, attachments, credentials) and `files/runtime/` (runtime)
- For a changed package ID, see the [migration guide](migration/README.md). A signature mismatch prevents an in-place update. Back up first, as uninstalling wipes private data.
- Plugins go in `/sdcard/deephand/plugins/*.tgz`; restart the app to install
- Console appearance: edit `/sdcard/deephand/launcher/theme.conf`, effective next launch (see [docs/APPEARANCE.md](docs/APPEARANCE.md))

Start with read-only access in Work. Grant write access only when needed. Review the shared storage backup policy in section 11.

---

## 7. Plugins and extensions

DSH's plugin mechanism works unchanged. Two entry points:

1. **Sideload**: drop an npm tarball into `/sdcard/deephand/plugins/` and restart the app
2. **Third-party catalog**: the in-app "Plugins" page uses upstream's plugin mechanism

Plugins install into `files/home/.dsh/profiles/web/node_modules` (a **real directory** in user data); runtime packages are symlinked in, so replacing the runtime does not disturb installed plugins.

**On memory**: the memory engine ([tan-memory](https://github.com/heenljy/tan-memory), formerly `dsh-memory`) is a **separate project**, not a built-in feature of this app and not shipped in the APK. To use it, build its tarball and drop it into `/sdcard/deephand/plugins/` following its own instructions.

Check any plugin's license before installing — **some forbid commercial use or redistribution**.

---

## 8. Development and build

> **The repository build baseline is 1.0.27.** These steps and the tests in section 9 document the original port. The repository lacks the complete 1.1.22 sources, so these commands cannot reproduce the release APK.

**Prerequisites**

- A Linux build machine (x86_64 / aarch64)
- JDK 21
- `android-sdk/build-tools/29.0.3` (`aapt2` / `zipalign` / `apksigner`)
- **D8** (`r8.jar` from the R8 distribution; dx cannot compile Shizuku's invokedynamic)
- Android platform jar (**API 30**)
- Node.js (used by `install-dsh.sh`)
- Termux bionic artifacts (runtime source; path given via `TERMUX_PREFIX`)

**No Gradle**: the build is a hand-rolled `aapt2 → javac → D8 → zipalign → apksigner` pipeline.

```bash
bash scripts/install-dsh.sh            # 1. fetch @deepseek-ai/dsh into bionic-dsh/
bash scripts/fetch-sherpa.sh           # 2. fetch speech runtime (app/libs, app/jni/lib)
bash patches/apply-payload-patches.sh  # 3. apply Android payload patches
bash scripts/stage-bionic-assets.sh    # 4. stage the embedded runtime into app/asset-stage/
bash scripts/build-app.sh              # 5. build the APK (generates keystore.jks on first run)
bash scripts/check-tag.sh              # mechanical pre-release checks
```

- One source of truth for versions: **`VERSION`** at the repo root (`APP_VERSION` / `APP_VERSION_CODE` / `DSH_VERSION`); scripts, manifest, APK name, and logs all read it
- Signing: `scripts/build-app.sh` generates `keystore.jks` and its password file on first run; **neither is committed** (`.gitignore`), and losing them means no more in-place upgrades
- `app/libs/*.jar` and `app/jni/lib/` are prebuilt dependencies extracted by `fetch-sherpa.sh`; also not committed

> **Historical build gap**: `install-dsh.sh` omitted `dsh-screen-operate` and `dsh-web-mobile` from the earlier build. Section 13 lists the plugins verified for 1.1.22.

---

## 9. Technical design and platform adaptation

### Why bionic, not glibc or musl

Android's seccomp filter kills any runtime that registers `rseq` at startup:

| Runtime | Result |
|---|---|
| glibc (static or dynamic) | `exit=159` (128+SIGSYS) — never starts |
| musl | `--version` works; the first line of JS exits 159 |
| **bionic (Termux build)** | ✅ works |

### Why targetSdk is 28

Android 10+ enforces W^X: an app may not execute files it wrote itself, and this approach is exactly "extract into the app directory, then execute". `targetSdk ≤ 28` is the only way around it without root. The cost is Google Play — inherent to the approach, not a fixable bug.

### Why cleanup renames instead of deleting

An upgrade replaces the whole payload. The old tree may contain root-owned files the app can neither modify nor delete; a plain recursive delete fails silently and extraction then stalls on one file with `EACCES`. Renaming only needs write permission on the parent directory.

### Why there is no resume

A checkpoint is only valid for the archive that produced it; resuming against a different archive reads garbage and fails on the same file forever. Extraction now always starts from an empty tree (~6 seconds).

### Platform pitfalls

**The most valuable part of this whole approach — compiled upstream and carried over here to keep one source of truth.** The full list is in **[docs/PITFALLS.md](docs/PITFALLS.md)** (symptom, root cause, verification, fix):

- glibc / musl / bionic differences under seccomp (including the `tsys.bin` syscall probe)
- `flock` unsupported → correct degradation in a single-process environment
- `link()` denied → atomic publish must use "lock + rename", never `copyFile`
- Directory `fsync` walking to the root → `EACCES`
- Native image libraries such as `sharp` fail to load → pure-JS header parsing
- WebView does not handle `<input type=file>` by default, and the result must be returned or the page hangs forever
- Older WebView kernels (< Chrome 100) lack `Promise.withResolvers` / `AbortSignal.any`; the client dies at import time → inject an inline polyfill
- `dx` silently drops whole classes referencing newer APIs (a successful compile does not mean the code is in the dex)
- Empty client plugin graph → a 3709-byte page

### Relationship to other mobile approaches

|  | Container camp (proot + glibc rootfs) | This project (Termux bionic) |
|---|---|---|
| Approach | proot + a full distro | bionic binaries running directly |
| Installing more software | `apt install` | build a bionic version or fold it into the payload |
| Size | a whole distro | only the binaries used |
| Tracking upstream | swap the rootfs, cheap | **re-apply every patch on each upstream change** |

**This project moves the cost from "runtime" to "maintenance"**: the payload carries a dozen-plus patches that must be relocated, re-applied, and re-verified whenever upstream changes.

---

## 10. Known limitations

| Limitation | Notes |
|---|---|
| No iOS | iOS forbids fork/exec; the premise fails |
| Not on Google Play | See targetSdk 28 |
| Size | About 206 MB plus space for extraction |
| Native modules | Desktop `.node` modules may need Android builds |
| First launch | Extraction time varies by device |
| Verified on one device only | Only an Android 17 device has been validated |
| Reproducibility | See section 8 for source and dependency differences |
| Patches are ongoing cost | Upstream changes to related code require re-adaptation |

---

## 11. Security and privacy

All-files access can expose most shared files. Choose only the folder you need. Voice input requires microphone permission and a model download for local recognition. Model requests may transmit messages and file contents. The bundled session log upload and product analytics components have been removed. Never attach migration backups to public issues.

**Credential mirror (important)**

The app mirrors three files to shared storage at `/sdcard/deephand/.dsh-state/` so a reinstall does not require re-entering the API key:

- `.credentials.yaml` (API key)
- `profiles/web/cordis.patch.yml`
- `profiles/web/package.json`

**The cost**: that directory is on shared storage, readable by other apps holding storage permission. The code attempts `chmod 600`, but the mode on FUSE is decorative — the displayed mode is not access control.

**How to disable** (the mirror is rebuilt every launch, so deleting the directory alone does nothing):

```bash
mkdir -p /sdcard/deephand/.dsh-state && touch /sdcard/deephand/.dsh-state/NO-BACKUP
```

With that file present, `backupUserState()` and `restoreUserState()` both return immediately — no mirroring and no restore; the cost is re-entering the API key after a reinstall. Delete the file to restore the behavior. The marker does not delete existing copies. Check shared storage separately, including `/sdcard/DSH/.dsh-state/` from older versions.

**Other**

- The management, device, and diagnostics services bind `127.0.0.1` only; device control has an argument allowlist
- Memory files and plugins stay in the app's private directory; only the three files above are mirrored
- Memory content enters model requests through the system prompt, so with a remote model it leaves the device
- Missing permissions never fail silently; the error names the path to enable

---

## 12. License

- **This project's own code** (`app/`, `scripts/`, `patches/`, `tools/`, `docs/`): **MIT**, see [LICENSE](LICENSE)
- **Embedded upstream DSH** (`@deepseek-ai/dsh` and its dependencies): MIT, copyright upstream; **this project does not change its license**
- **Embedded Termux binaries**: their respective licenses, including **GPL** components (coreutils, bash, busybox). Shipping GPL binaries in an APK is distribution, so the corresponding source must be offered (the Termux build source, not upstream originals)

`LICENSE` covers this project's own code only — **not** embedded third-party components and **not** third-party plugins.

---

## 13. Third-party notices

The full inventory and obligations are in [THIRD-PARTY.md](THIRD-PARTY.md); the notice text shipped inside the payload is `payload/THIRD-PARTY-NOTICES.md` (after install: `files/runtime/THIRD-PARTY-NOTICES.md`; the diagnostics page at `http://127.0.0.1:3097/` prints it too).

**Plugins verified in the 1.1.22 APK**

| Plugin | Version | License | Notes |
|---|---|---|---|
| `dsh-web-mobile` | 3.0.5 | **MIT** | Mobile layout (author mexiaosh); MIT text ships with it |
| `dsh-deephand-preview` | 0.3.7 | This project's own | Sidebar file preview and produced-files panel. **Source is not in this repository**; shipped as a prebuilt tgz under `app/assets/plugins/` |
| `dsh-speech-sherpa` | 0.1.1 | This project's own | On-device speech recognition (sherpa-onnx + SenseVoiceSmall). Source is in `plugins/dsh-speech-sherpa/`; its `package.json` declares no `license` field |

### Historical licensing note for 1.0.x

> The following applies to earlier APKs. The 1.1.22 runtime did not contain a standalone `dsh-screen-operate` package.

| Plugin | Version | License | Notes |
|---|---|---|---|
| `dsh-screen-operate` | 0.1.5 | **Not declared** | On-device screen reading and operation; a core capability of the app. No `license` field in `package.json`, no `LICENSE` in the package. Its 0.1.4 baseline came from the payload distributed by the upstream project and was never published as source |

**On the license of `dsh-screen-operate`**: this repository handles it the **same way upstream does** — upstream's `THIRD-PARTY.md` / `README.md` also mark it as "not declared — awaiting the author's confirmation", and this fork **carries over that wording and treatment verbatim**, making no stronger licensing claim.

Specifically:

- It is a plugin **already present in the upstream payload**; this fork neither changes its license status nor holds any additional grant
- This project does **not** declare it MIT and does **not** include it under `LICENSE`; `LICENSE` covers this fork's own code only
- It ships in the APK **in the same form upstream ships it**, on the same distribution terms
- Using or redistributing that plugin separately requires contacting its author
- **Rights-holder channel**: if you hold the rights to `dsh-screen-operate` and object to it being distributed with this APK, open an [issue](https://github.com/heenljy/dsh-android/issues) and it will be removed from the payload in the next version

Earlier builds also carried `dsh-skin-whale-fantasy` (`CC-BY-NC-SA-4.0`, non-commercial and share-alike — it cannot be redistributed in a bundle), plus `dsh-boot-animation` and `dsh-pro-mode-splash`, all since removed; on upgrade the app clears leftover rows from the profile config.

---

## 14. Acknowledgements

- [DeepSeek Harness](https://www.npmjs.com/package/@deepseek-ai/dsh) — the upstream project being ported (MIT)
- [Termux](https://termux.dev) — provided the only bionic runtime that survives an Android app sandbox
- **[yhm080315-sudo/dsh-android](https://github.com/yhm080315-sudo/dsh-android) (MIT) — this project's upstream, of which it is a fork**: the original DSH-for-Android packaging work; the 14 Java classes and `PITFALLS.md` / `SHIZUKU.md` / `THIRD-PARTY.md` in this repo all come from there; the `dsh-screen-operate` 0.1.4 baseline came from the payload it distributed
- [dsh-web-mobile](https://www.npmjs.com/package/dsh-web-mobile) (author mexiaosh, MIT) — mobile UI adaptation
- [Shizuku](https://shizuku.rikka.app) (Apache-2.0) — a root-free shell channel
- [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) — on-device speech runtime
- [xAI grok-build](https://github.com/xai-org/grok-build), [PhoneBuddy SDK](https://github.com/APUS-AI-Lab/PhoneBuddySDK) — another route for mobile agent engines (pure Rust, zero subprocesses); their trade-offs are the opposite of this project's
