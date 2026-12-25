# Jiwa (v0.9.5) — Complete Technical Audit, Architecture & Customization Guide

> **Repository:** `AryaBandhu/jiwa` (MIT License) · **Branch:** `main` · **HEAD:** `ce31c17`
> **Stack:** Electron `45.7.0`, Node.js `>=22.13.0`, `koffi` FFI, `ws`, `tesseract-wasm`, `electron-updater`, PowerShell / UI Automation (Windows), Objective-C / AX API (macOS), Python/AT-SPI/Wayland Portal (Linux)
> **Purpose:** Free, open-source, voice-controlled desktop agent supporting **English, Hindi, and Hinglish** across Windows and macOS (with experimental Linux/GNOME support).

---

## 1. Executive Summary

**Jiwa** is a production-grade, open-source desktop automation assistant that lets you control your computer by voice or text in **Hindi, English, or Hinglish** (*"Bolo. Jiwa kar dega."*). Originally forked and heavily evolved from `saadkamal/opensky` (MIT), Jiwa bridges three hard engineering problems inside a single Electron desktop app:

1. **Multilingual Voice & Intent Understanding** — Local wake-word recognition (`"Hey Jiwa"`), Hinglish/Devanagari romanization, deterministic command parsing, compound instruction splitting, and an optional shadow-mode ONNX ML pipeline (Multilingual MiniLM + Silero VAD v6.2).
2. **Multi-Provider Multimodal AI Control** — Pluggable routing across Gemini Live (streaming audio + screen), OpenAI Realtime / Vision, DeepSeek Flash (with Auto/Fast/Plan reasoning modes), OpenRouter, Vercel AI Gateway, TrustedRouter, AI/ML API, custom OpenAI-compatible servers, and local Ollama / MiniCPM / Qwen3-VL models.
3. **Defense-in-Depth Desktop Guardrails** — OS-level accessibility inspection, takeover detection (mouse/keyboard monitoring), consequential-action gating (`send`, `pay`, `delete`, `upload`, `grant`, `run`), hard secret refusal (passwords, OTPs, Luhn-checked payment cards, Aadhaar, PAN), and SHA-256-verified Gmail draft voice confirmation.

### Codebase Scale Snapshot

| Directory | Files | Total Lines (approx.) | Role |
|---|---:|---:|---|
| `app/` | 164 | 44,125 | Main Electron runtime, UI windows, providers, desktop controls, headless CLI |
| `app/controls/` | 23 | — | Safety guard, policy engine, secret filter, OS accessibility adapters, Gmail probe |
| `ml/` | 11 | 916 | Optional ONNX shadow-mode intent/state/slot classifier + Silero VAD |
| `scripts/` | 65 | 8,433 | Launchers, Whisper/Vosk/llama setup, Windows/macOS/Linux integration checks, packaging |
| `test/` | 109 (101 `*.test.js`) | 27,565 | Node built-in test runner suite covering parsers, guards, providers, UI, and fixtures |

> **Important Note on "Database":** Jiwa has **no SQL/NoSQL database server** (no Postgres, MongoDB, or SQLite). It is a **local-first, zero-database desktop application**. All state is stored in encrypted local files via Electron `safeStorage` (OS keyring/DPAPI) or kept strictly in memory. Section 4 breaks down every persistence mechanism in detail.

---

## 2. High-Level System Architecture

```mermaid
flowchart TB
    subgraph Input["1. User Input Layer"]
        MIC["Microphone (16 kHz / Live PCM)"]
        WAKE["Local Wake Word\napp/wake.ps1 + wake.json"]
        KB["Global Hotkey (Ctrl+Space)\nDouble-Space / Esc Cancel"]
        UI_IN["Floating Bar / Dashboard / Island\napp/bar.js · jiwa.js · island.js"]
        CLI["Headless CLI\napp/headless/cli.js"]
    end

    subgraph Core["2. Orchestration & Routing (app/main.js)"]
        HING["Devanagari Romanizer\napp/hinglish.js"]
        LOCAL["Local Command Parser\njiwa-commands.js · commands.js\ntask-plan.js · desktop-voice.js"]
        EARLY["Early Navigation\napp/live-navigation.js"]
        INTENT["Permission Scope Engine\napp/intent.js"]
        ML_SHADOW["Shadow ML Worker (opt-in)\nml/inference.js (ONNX + Silero)"]
    end

    subgraph AI["3. AI Provider Layer"]
        LIVE["Live Voice + Vision\nGemini Live · OpenAI Realtime\nOpenRouter Live · MiniCPM"]
        TURN["Turn-Based Vision / Tools\nDeepSeek Flash · OpenAI · Google\nOpenRouter · Vercel · Custom · Ollama"]
        MEM["Context & Journal\ncontext-memory.js · journal.js\nconversation.js"]
    end

    subgraph Guard["4. Safety & Verification Layer (app/controls/)"]
        POLICY["Consequence Policy\npolicy.js (send/pay/delete/\nupload/grant/run)"]
        SECRETS["Secret Handoff Filter\nsecrets.js (card/Aadhaar/PAN/\npassword/OTP)"]
        IGUARD["Takeover & Input Guard\ninput-guard.js (mouse/key idle)"]
        GPROBE["Gmail Draft Probe (C# UIA)\ngmail-probe.js (SHA-256 digest)"]
        REVIEW["Review / Approval UI\nreview.js · confirmation-speech.js"]
    end

    subgraph OS["5. Native OS Automation Layer"]
        WIN["Windows\ncontrols/windows.js · windows-apps.js\nwindow-control.js · dictate.ps1"]
        MAC["macOS\ncontrols/mac.js · controls/worker.js\nmac-layout.js · island.js (Notch)"]
        LIN["Linux / GNOME\ncontrols/linux.js · gnome.js\ngnome-portal.py · wayland.js"]
    end

    MIC --> WAKE --> Core
    MIC --> ML_SHADOW
    KB --> Core
    UI_IN --> Core
    CLI --> LOCAL

    Core --> HING --> LOCAL
    LOCAL --> INTENT
    LOCAL --> EARLY
    LOCAL -->|"Unmatched / complex"| AI
    MEM <--> AI
    EARLY --> OS

    AI -->|"Proposed tool steps"| Guard
    LOCAL -->|"Local desktop steps"| Guard
    INTENT --> POLICY
    POLICY --> REVIEW
    SECRETS --> REVIEW
    GPROBE --> REVIEW
    IGUARD --> OS
    Guard -->|"Approved & verified"| OS
```

### Key Architectural Principles

1. **Local-First Fast Path:** Deterministic commands (`"Open Chrome"`, `"Naye tab mein YouTube kholo"`, `"Chrome aur Notepad side by side laga do"`, `"Screenshot lo"`, `"Desktop dikhao"`) execute locally with **zero API cost and zero network latency**.
2. **Untrusted Model Output:** The AI model **never** holds permission authority. Only the user's raw request (parsed locally by `app/intent.js`) can authorize consequential actions (`send`, `pay`, `delete`, `upload`, `grant`, `run`).
3. **Credential Isolation:** `takeProviderEnvironment(env)` in `app/providers.js` strips all `*_API_KEY` environment variables from `process.env` at startup so spawned browsers, PowerShell scripts, and child workers never inherit API keys.
4. **No Blind Replay:** Both `app/controls/platform.js` (`Access`) and `app/controls/guard.js` enforce single-flight snapshot locking. If an accessibility read times out or a click shows no visual change, Jiwa **never** blindly repeats the click or submission.
5. **Headless Automation Mode:** `app/headless/cli.js` exposes a scriptable CLI (`opensky-cli`) supporting `--provider`, `--model`, `--json` (NDJSON event stream), and `--slow` for CI/automation pipelines without launching the full GUI.

---

## 3. End-to-End Request Lifecycle

```mermaid
sequenceDiagram
    actor User
    participant Bar as Bar / Mic / Wake
    participant Main as app/main.js
    participant Parser as Local Parser & intent.js
    participant AI as AI Provider (Gemini / DeepSeek / etc.)
    participant Guard as controls/guard.js + policy.js
    participant OS as OS Adapter (Win / Mac / Linux)

    User->>Bar: Speaks or types command (EN / HI / Hinglish)
    Bar->>Main: Transcript / partial stream
    Main->>Parser: romanize() + translateCommand() + scope(userText)

    alt Matches Local Deterministic Rule
        Parser-->>Main: Structured step(s) (open / scroll / snap / tab / math)
        Main->>Guard: Execute with scope & reviewMode
    else Needs Reasoning or Visual Targeting
        Main->>AI: Screenshot + task + tool schema (+ opt-in context/memory)
        AI-->>Main: Tool call steps (click / type / press / open / lookup)
        Main->>Guard: Validate consequence, secrets & target identity
    end

    alt Secret detected (Password / OTP / Card / Aadhaar / PAN)
        Guard-->>User: Hard block & handoff ("Aap bhar do")
    else Consequential & NOT asked / Refused
        Guard-->>User: Hard block (no retry via alternate route)
    else Consequential & Asked (e.g., Send email / Pay / Permanent delete)
        Guard-->>User: Approval dialog or 15s separate Gmail voice confirm
        User-->>Guard: Allow / "Haan, bhej do" / Esc
    end

    Guard->>OS: Re-verify active window / control / draft SHA-256
    OS->>OS: Execute native input with takeover check (input-guard.js)
    OS-->>Guard: Post-action state / visual diff
    Guard-->>Main: Verified result or unconfirmed warning
    Main-->>Bar: Status card + spoken reply (optional)
```

---

## 4. Data, State & Persistence Layer (No External DB)

Instead of an external database, Jiwa uses a **minimal, privacy-hardened local persistence model**:

| Store / Module | Storage Location | Encryption | Retention | What It Holds |
|---|---|---|---|---|
| **API Keys & Config** (`app/providers.js`) | Electron `userData` config file | OS keyring via `safeStorage.encryptString` (base64 encoded) | Until removed | Provider selection, model IDs, encrypted API keys (`secret`, `geminiSecret`, `deepseekSecret`, `routerSecret`, `gatewaySecret`, `customSecret`, etc.), approval mode, language |
| **Context Memory** (`app/context-memory.js`) | Encrypted file in `userData` (opt-in) | `safeStorage` (mode `0o600`; disabled if Linux `basic_text`) | **30 min** (memory) or **7 days** (if "Remember after restart" is enabled) | Last **16** short exchanges (`question`, `answer`, `app`). Regex redacts emails, URLs, paths, passwords, OTPs, tokens, >=24-char strings, and 5+ digit sequences |
| **Action Journal** (`app/journal.js`) | **In-memory only** | N/A | **30 min** or until quit | Last **12** actions Jiwa performed (e.g., opened apps/tabs) to give AI continuity across sessions |
| **Selected File Reference** | **In-memory only** | N/A | Until cleared or quit | Path to one user-chosen file for `attach_file` |
| **Screenshots** | `Pictures/Jiwa` (or user-chosen folder / Desktop) | Unencrypted PNG | Persists on disk | Screenshots taken via `"Screenshot lo"` |
| **Usage Analytics** (`app/analytics.js`) | Isolated Electron partition (`persist:jiwa-metrics-<uuid>`) | Sandboxed, off by default | Opt-in only | Random UUID, OS, app version, provider group, 8 predefined event names (`desktop_open`, `command_started`, `voice_started`, `active_minute`, etc.) |
| **ML Artifacts** (`ml/` + `vendor/jiwa-ml/`) | Local ignored directory | N/A (SHA-256 verified on fetch) | Manual install | Quantized Multilingual MiniLM ONNX, Silero VAD v6.2 ONNX, `heads.json`, `metrics.json` |

### Privacy Boundaries Enforced in Code

- **Analytics Sandbox (`app/analytics.js`):** Runs GA4 (`G-HTC2XB1M3Q`) inside a hidden, zero-preload, `sandbox: true`, `nodeIntegration: false` `BrowserWindow` serving a static in-memory document at `https://jiwa.invalid/` with a strict CSP. It **never** receives prompts, transcripts, screenshots, API keys, or model outputs.
- **Custom Gateway Key Binding (`app/providers.js`):** Custom API keys are stored with a `customBaseUrl + "\n"` prefix inside the encrypted blob and verified at read time, preventing accidental leakage if the config file is edited to point at a different host.
- **Conversation Memory Redaction (`app/context-memory.js`):** Rejects any string containing `@`, `\`, `/`, `:`, `www.`, secret keywords in English or Hindi (`password`, `otp`, `पासवर्ड`, `भेजो`, `कोड`), 24+ char tokens, or 5+ digit runs.

---

## 5. Deep Dive into Every Major Subsystem

### 5.1 Multilingual Command & Hinglish Engine
- **`app/hinglish.js`:** Full Devanagari-to-Latin romanizer with a hand-tuned vocabulary map (~120 common Hindi & loanword entries like `यूट्यूब → YouTube`, `क्रोम → Chrome`, `ठीक → theek`), nukta support (`ज़ → z`, `फ़ → f`), schwa deletion (`करना → karna`, not `karana`), nasalization (`ं`/`ँ`), and glide insertion (`चाहिए → chahiye`).
- **`app/jiwa-commands.js`:** Strips wake prefixes (`"Hey Jiwa"`), translates exact Hindi/Hinglish phrases (`"neeche karo" → "scroll down"`, `"desktop dikhao" → "press meta+d"` on Windows only), parses YouTube/Google searches (including channel-only search filter `&sp=EgIQAg%253D%253D`), and splits compound utterances (`"Notepad kholo aur usme hello likho"` → `["Notepad kholo", "usme hello likho"]`).
- **`app/task-plan.js`:** Multi-step deterministic planner handling:
  - Up to **8 chained steps** per utterance (`"then"`, `"phir"`, `"uske baad"`, `;`)
  - **Windows background mode** (`"In the background, snap Notepad left and minimize Chrome"`) — runs without stealing focus or sending a screenshot
  - Ordinal targeting (`"first button"`, `"dusra video"`, `"aakhri tab"`)
  - Toggles (`"turn on dark mode"`), icon aliases (`"gear icon" → "settings"`), browser tabs, Google Maps search, voice math (`app/voice-math.js`), and session recall (`"pichli command"`, `"pichla jawab"`, `"resume task"`).
- **`app/live-navigation.js`:** Speculative **early navigation** during ongoing Gemini Live speech (Windows hands-free). Opens only fixed allowlisted apps (`chrome`, `edge`, `brave`, `firefox`, `notepad`, `calculator`, `paint`) and fixed sites (`gmail`, `youtube`, `google`, `github`, `calendar`, `drive`, `docs`, `maps`) once clause continuation is detected, while tracking revision versions and honoring mid-utterance corrections (`"no"`, `"actually"`, `"nahi"`, `"ruko"`).

### 5.2 AI Provider Ecosystem (`app/ai.js`, `app/providers.js`)

| Provider | Key Prefix / Env Var | Default Model(s) | Mode | Notes |
|---|---|---|---|---|
| **Google Gemini** | `AIza` / `AQ.` (`GEMINI_API_KEY`) | `gemini-4-live`, `gemini-3.8-live`, `gemini-4-neon` | Live Voice+Vision / Turn | Live supports streaming spoken replies; free tier limited |
| **OpenAI** | `sk-proj-` / `sk-svcacct-` (`OPENAI_API_KEY`) | `gpt-6.1-terra`, `gpt-6.2-sol`, `gpt-realtime-2.1` | Vision / Realtime Live | Billed separately from ChatGPT subscription |
| **DeepSeek** | `DEEPSEEK_API_KEY` | `deepseek-flash` | Turn + Tool Calling | Supports **Auto / Fast / Plan** thinking modes & opt-in cloud ASR |
| **OpenRouter** | `sk-or-` (`OPENROUTER_API_KEY`) | `openai/gpt-6.1-terra`, `claude-haiku-5.5`, `gemini-4-neon`, `gemini-3.8-live` | Turn / Live | Browsable model catalog; select models with image + tool support |
| **Vercel AI Gateway** | `vck_` / `vck-` (`AI_GATEWAY_API_KEY`) | `openai/gpt-6.1-terra`, `claude-haiku-5.5`, `gemini-4-neon` | Turn | Browsable catalog |
| **TrustedRouter** | `sk-tr-v1-` (`TRUSTEDROUTER_API_KEY`) | `anthropic/claude-haiku-5.5` | Turn | Browsable catalog; probe-validated |
| **AI/ML API** | `AIMLAPI_API_KEY` | `openai/gpt-6.1-terra` | Turn | Selected by name (no fixed prefix) |
| **Custom / Ollama / Studio / MiniCPM** | `OPENSKY_CUSTOM_BASE_URL` / local | `qwen3-vl-2b`, `qwen3-vl:2b-instruct`, `MiniCPM-o 4.5` | Turn / Live | `inspectServer()` probes vision capability using a 2-color red/blue PNG (`testPicture`) |

> **Engineering Highlight (`app/connections.js`):** Before replacing a working API key, `checkKey()` validates it with a zero-cost read (or 1-token probe). For custom servers, `inspectServer()` sends a tiny 64×32 red/blue PNG and confirms the model responds `"red ... blue"` before flagging it as sighted (`sees: true`).

### 5.3 DeepSeek Flash Task Engine (`app/deepseek-task.js`)
Added in v0.9.5, `DeepSeekTask` wraps `deepseek-flash` with:
- **3 Reasoning Modes:** `auto` (enables `thinking: { type: "enabled" }` & `reasoning_effort: "high"` for complex/Hinglish/long/background requests), `fast` (thinking off), and `plan` (always on).
- **Read-Only Lookup Tools:** Exposes `window_status` and `control_status` alongside the main desktop action tool so the model can inspect window minimization and control labels without changing focus.
- **Anti-Hallucination Completion Guard:** Compares claimed completion phrases (`"done"`, `"kar diya"`, `"ho gaya"`) against actual executed action counts (`this.count`), outstanding native goals (`this.goals`), and blocked/deferred states. Prevents claiming success when nothing executed or when a step was blocked.
- **Fresh-Screen Requirement:** Strips previous screenshots from follow-up turns and enforces `observe(image)` so foreground actions never run on stale frames.

### 5.4 Safety & Guardrail Architecture (`app/controls/`)

| Guard | File | What It Protects Against |
|---|---|---|
| **Intent Scope Engine** | `app/intent.js` | Parses the user's **own** request (EN/HI/Hinglish) for `send`, `pay`, `delete`, `upload`, `grant`, `run`. Handles negation (`"mat bhejna"`, `"don't send"`). Last mention wins. Delete requires explicit object phrasing so asking *"where is Delete?"* never authorizes clicking Delete. |
| **Consequence Policy** | `app/controls/policy.js` | Defines `destructiveCommand()` regex for shell commands (`rm`, `del`, `Remove-Item`, `format`, `diskpart`, `git push --force`, `git reset --hard`, `DROP TABLE`, `curl \| bash`, `sudo`, `reg delete`, `kubectl delete`, `terraform destroy`, `npm publish`). In hands-free mode, only non-permanent deletes proceed without a prompt; everything else consequential asks or blocks. |
| **Secret Handoff** | `app/controls/secrets.js` | Hard-blocks typing Luhn-valid payment cards (13–19 digits), Aadhaar (12 digits), PAN (`[A-Z]{5}\d{4}[A-Z]`), and single-word dictated passwords/OTPs/PINs. Tells the model never to repeat the secret and to ask the user to type it themselves. |
| **Takeover & Input Guard** | `app/input-guard.js` | Monitors pointer movement (3 tolerances: `sensitive: 5px`, `standard: 10px`, `controller: 16px` with stick-drift compensation) and keyboard idle state (`filterIdleKeyState`, ignoring latched `VK_MEDIA_PLAY_PAUSE` and gamepad keys). Types Windows text **one code point at a time** (15ms delay) while re-checking active window focus before every character. |
| **Gmail Draft Probe** | `app/controls/gmail-probe.js` | Compiled C# UI Automation code inside the Windows helper. Only runs on explicit hands-free email requests. Verifies single Gmail document URL, unique `Send` button, sender account, recipients, subject, body, and **no uploading/unknown attachments**, then returns a **SHA-256 fingerprint** so body text never leaves the helper. Requires a separate spoken confirmation within **15 seconds** before re-verifying the exact fingerprint and clicking. |
| **Runtime Guard** | `app/controls/guard.js` | Coordinates accessibility snapshots, review prompts, window identity checks, retry deduplication, and post-action visual diff verification. |

### 5.5 Local ML Shadow Mode (`ml/`)
Opt-in via `npm run start:shadow` (not loaded in release builds):
- **Frozen Encoder:** Quantized `paraphrase-multilingual-MiniLM-L12-v2` (ONNX CPU, 2 threads).
- **3 Linear Heads (`heads.json`):** Intent classification, transcript completeness state, and BIO entity slot tagging — fused with lexical cues from `ml/cues.json`.
- **Voice Activity Detection:** Silero VAD v6.2 ONNX processing 512-sample (32 ms) windows with 64 samples of preceding context inside a bounded 500 ms ring buffer.
- **Safety Override:** Even when the classifier returns a confident prediction, `ml/inference.js` always runs `app/intent.js`'s deterministic `scope(raw)` and forces `routing: "hold"` if any refusal is detected or confidence `< 0.95`.
- **Reported Benchmark (from `ml/README.md`, 817 eval queries):** Intent accuracy **82.01%** (macro F1 **0.726**), State macro F1 **0.585**, Entity token macro F1 **0.453**.

### 5.6 UI Surfaces & Windows/Mac Integration
- **Dashboard (`app/jiwa.html`, `jiwa.js`, `jiwa-view.js`):** Dark/light themed settings, Connections, Voice, Activity/Analytics, Approvals, Memory.
- **Floating Bar (`app/bar.html`, `bar.js`):** Transparent, dynamically resized pill toggled by `Ctrl+Space`, with live waveform (`wave.js`), typed input, status pills, and inline approval sheet.
- **macOS Dynamic Island (`app/island.js`):** Uses `koffi` FFI against `/usr/lib/libobjc.A.dylib` to read `NSScreen` `safeAreaInsets` and `auxiliaryTopLeftArea`/`auxiliaryTopRightArea`, growing directly out of the MacBook notch with Force Touch haptic feedback (`NSHapticFeedbackManager`).
- **Windows Launch & Wake (`app/wake.ps1`, `app/dictate.ps1`, `app/speak.ps1`):** Unpacked from `app.asar` (`asarUnpack`) so Windows Speech Recognition can run `"Hey Jiwa"` 100% locally.
- **Linux / GNOME (`app/gnome.js`, `app/gnome-portal.py`, `app/wayland.js`):** Experimental support via Wayland portals and AT-SPI (`opensky` executable name in `package.json` Linux build config).

---

## 6. How to Run, Test & Build

### Prerequisites
- **Node.js** `22.13+`
- **Git** (used by `scripts/reference-data.js` to fetch reference test fixtures)
- *(Optional)* Python `3.13` for retraining `ml/` heads

### Common Commands

```powershell
# 1. Install dependencies
npm ci

# 2. Launch Jiwa in development mode
npm start

# 3. Launch with optional local ML shadow predictions logged to console
npm run start:shadow

# 4. Run full offline unit test suite (101 test files)
npm test

# 5. Run targeted DeepSeek offline tests
node --test test/deepseek.test.js test/deepseek-desktop.test.js

# 6. Install optional local Vosk models for streaming Hindi/English early navigation (Windows x64)
node scripts/stream-speech.js

# 7. Install optional local Whisper files for Gmail voice confirmation (Windows x64)
node scripts/confirmation-speech.js

# 8. Package unpacked directory / Windows installer (dist/)
npm run pack
npx electron-builder --win
```

### Key Integration Checks (Windows Desktop)

```powershell
node scripts/start.js scripts/check-deepseek.js
node scripts/start.js scripts/check-command-chain.js
node scripts/start.js scripts/check-gemini-pause.js --actions
node scripts/start.js scripts/check-analytics.js
node scripts/start.js scripts/check-update-ui.js
```

> **Note:** Running `npm test` invokes `pretest` (`node scripts/reference-data.js`), which expects Git access to fetch the pinned upstream `saadkamal/opensky` commit `8ffbe2c883efc585fba64ecfbaec617b4bfb1991` (or set `JIWA_REFERENCE_ROOT` to a local checkout for offline runs).

---

## 7. How to Make It Yours (Customization Playbook)

If you want to fork, rebrand, and personalize Jiwa:

1. **Rebrand Identity & Packaging**
   - `package.json`: Change `name`, `productName`, `build.appId` (`app.jiwa.desktop`), `build.publish` (your GitHub repo for auto-updates), `artifactName`, and `nsis.shortcutName`.
   - `app/jiwa.svg`, `assets/icon.svg`, `assets/icon.png`: Replace icons (run `npm run assets` if regenerating).
   - `app/brand.css` & `app/tokens.css`: Customize color palette and typography.
   - `app/analytics.js`: **Disable or replace** `id = "G-HTC2XB1M3Q"` with your own GA4 Measurement ID (or remove `analytics.js` wiring cleanly if you want zero telemetry).
   - `app/bar.js` / `app/ai.js`: Note that a few internal strings still reference `"Opensky"` (e.g., `Ask Opensky…` in `bar.js:119`) — run a global search for `opensky` to finish rebranding consistently.

2. **Customize Wake Words & Voice Shortcuts**
   - `app/wake.json`: Add/modify wake phrases (e.g., `"Hey Jarvis"`, `"Okay Nova"`).
   - `app/jiwa-commands.js`: Add your own Hinglish/English/regional command aliases to `exact` and extend `splitCommand()` or `search()` for your favorite websites (e.g., GitHub, Linear, Notion, Spotify).

3. **Add a New AI Provider or Local Model**
   - Register the service metadata in `app/ai.js` (`services`, `browsable`).
   - Add its credential slot & env variable in `app/providers.js` (`names`, `slots`, `variables`, `defaults`).
   - Add a zero-cost key check endpoint in `app/connections.js` (`checks` or `probes`).
   - Update `app/headless/cli.js` (`providers` map) if you want CLI support.

4. **Extend Desktop Automation & Safety Rules**
   - `app/live-navigation.js`: Add apps/sites to `apps`, `sites`, and `labels` for speculative early opening.
   - `app/task-plan.js`: Add deterministic multi-step workflows (e.g., *"Start coding mode"* → snap VS Code left, Chrome right, open terminal).
   - `app/controls/policy.js`: Add domain-specific destructive command patterns to `destructive`.
   - `app/controls/secrets.js`: Add region-specific secret detectors if targeting countries beyond India (e.g., SSN, IBAN, National IDs).

5. **Security Best Practice Before Distributing**
   - Sign your Windows binary (EV/OV or Azure Trusted Signing) and notarize your macOS DMG so users don't hit SmartScreen / Gatekeeper warnings.

---

## 8. Professional Code Audit: Strengths, Debt & Enhancement Roadmap

### Notable Strengths
- **Exceptional safety posture** for a consumer computer-use agent: deterministic user-intent scoping (`intent.js`), hard secret blocking (`secrets.js`), SHA-256 draft verification (`gmail-probe.js`), and takeover detection (`input-guard.js`).
- **Low-latency UX engineering**: local command fast path, Windows background window mode, speculative early navigation (`live-navigation.js`), and native macOS notch Dynamic Island.
- **High test discipline**: 101 Node test files + 65 verification/integration scripts with offline fixtures and mock audio/provider checks.
- **Clean credential hygiene**: API keys stripped from child process env, encrypted with OS keyring, custom keys bound to base URL.

### Honest Technical Debt & Risks Observed
1. **Monolithic `app/main.js` (~172 KB, 3,700+ lines):** IPC handlers, window lifecycle, session orchestration, desktop execution, early navigation, and update scheduling all live in one file. This increases merge conflict risk and makes onboarding/refactoring harder.
2. **Legacy `Opensky` Naming Remnants:** Strings and artifact names still carry `opensky` (`app/bar.js`, `app/ai.js`, `package.json` Linux `executableName`, `OPENSKY_CUSTOM_*` env vars, `opensky-cli`).
3. **Model Catalog Names in `app/ai.js`:** Defaults reference `gpt-6.1-terra`, `gemini-4-live`, `claude-haiku-5.5`, `deepseek-flash` — verify these match your actual provider API IDs when configuring keys.
4. **Unsigned Releases & Limited Linux Parity:** Windows builds are unsigned, macOS is ad-hoc signed/notarized-free, and Linux lacks full feature parity with Windows (no `"Hey Jiwa"` wake word, no Gmail C# UIA probe).
5. **Gmail Probe Brittleness:** `app/controls/gmail-probe.js` depends on English Gmail UI Automation labels (`"Send"`, `"Subject"`, `"Message Body"`) and caps dialog scans at 600 nodes; localized Gmail UIs or Gmail DOM updates fall back to manual button review.
6. **ML Shadow Model Accuracy:** Intent F1 (`0.726`) and entity F1 (`0.453`) are not yet reliable enough to replace deterministic routing — appropriately kept in shadow mode.
7. **Zero-Config Local DB / History:** Conversation memory is intentionally tiny (16 items, aggressive regex redaction). Users who want rich personal workflows, saved macros, or searchable history currently have no structured store.

### Prioritized Enhancement Roadmap

```mermaid
flowchart LR
    P1["Phase 1 · Stability & Hygiene\n(1–2 weeks)"] --> P2["Phase 2 · Core Architecture\n(2–4 weeks)"] --> P3["Phase 3 · Next-Gen Capabilities\n(4–8 weeks)"]

    subgraph P1D["Phase 1"]
        A1["Refactor app/main.js\ninto domain controllers"]
        A2["Finish Jiwa rebrand\n(remove opensky leftovers)"]
        A3["Add .env / config schema\nvalidation on startup"]
    end

    subgraph P2D["Phase 2"]
        B1["Local SQLite (optional)\nfor workflows, macros & audit log"]
        B2["MCP Tool Bridge\n(Gmail, Calendar, GitHub APIs)"]
        B3["Voice Macro / Routine Builder\n('Coding Mode', 'Morning Brief')"]
    end

    subgraph P3D["Phase 3"]
        C1["Cross-platform Wake Word\n(Porcupine / openWakeWord on Mac & Linux)"]
        C2["DOM-level Browser Bridge\n(Chrome extension / CDP fallback)"]
        C3["Code-signing CI + Auto-eval\nbenchmark suite for Hinglish"]
    end

    P1 -.-> P1D
    P2 -.-> P2D
    P3 -.-> P3D
```

| Priority | Enhancement | Concrete Benefit |
|---|---|---|
| **P0** | **Modularize `app/main.js`** into `ipc/`, `sessions/`, `execution/`, `windows/` | Cuts regression surface, enables isolated unit testing of orchestration logic |
| **P0** | **Standardize brand & env naming** (`JIWA_*` with backwards-compat fallback) | Clean developer experience and consistent UX |
| **P1** | **Optional Browser Extension / CDP Bridge** | Eliminates fragile accessibility-label scraping in Gmail, YouTube, and web apps; unlocks multi-language Gmail confirmation |
| **P1** | **MCP (Model Context Protocol) Connector** | Lets Jiwa call structured APIs (Gmail, Calendar, Slack, GitHub, Notion) directly instead of clicking pixels |
| **P1** | **Local Encrypted SQLite Store (opt-in)** | Enables searchable command history, custom voice macros, per-app permission profiles, and replayable workflow templates |
| **P2** | **Cross-platform Local Wake Word** | Brings hands-free `"Hey Jiwa"` to macOS and Linux using lightweight ONNX wake-word models |
| **P2** | **Code Signing & Notarization in `.github/workflows/release.yml`** | Removes OS security warnings and boosts install conversion |
| **P2** | **Independent Hinglish Eval Corpus** | Replaces template-heavy ML eval with real noisy-room/spontaneous speech samples to graduate ML routing out of shadow mode |

---

## 9. Quick Reference File Index

| Need to understand… | Start reading here |
|---|---|
| App entry & IPC hub | `app/main.js` |
| Providers & API key encryption | `app/ai.js`, `app/providers.js`, `app/connections.js` |
| Hinglish & Devanagari parsing | `app/hinglish.js`, `app/jiwa-commands.js`, `app/task-plan.js` |
| Early navigation (streaming) | `app/live-navigation.js` |
| DeepSeek Flash planner | `app/deepseek-task.js`, `app/deepseek.js` |
| Safety, policy & secrets | `app/intent.js`, `app/controls/policy.js`, `app/controls/secrets.js`, `app/controls/guard.js` |
| Gmail voice confirm (Win UIA) | `app/controls/gmail-probe.js`, `app/controls/email.js`, `app/controls/confirmation-speech.js` |
| Takeover & mouse/key guard | `app/input-guard.js` |
| Memory, journal & context | `app/context-memory.js`, `app/journal.js`, `app/conversation.js` |
| UI (Dashboard / Bar / Island) | `app/jiwa.html`, `app/jiwa.js`, `app/bar.js`, `app/island.js` |
| Headless CLI | `app/headless/cli.js`, `app/headless/runner.js` |
| Local ML shadow worker | `ml/README.md`, `ml/inference.js`, `ml/train.py` |
| Analytics sandbox | `app/analytics.js`, `ANALYTICS.md` |
| Packaging & release | `package.json`, `.github/workflows/release.yml`, `SECURITY.md`, `TESTING.md` |

---

*Document generated directly from repository inspection of `d:\jiwa` at commit `ce31c17` (v0.9.5).*
