<div align="center">

<img src="assets/zara-wordmark.png" width="240" alt="Zara logo" />

<h1>Zara</h1>

**Your AI voice & desktop assistant in Hindi, English, and Hinglish.**

[![MIT license](https://img.shields.io/badge/license-MIT-475569?style=flat-square)](LICENSE)
[![Windows and macOS](https://img.shields.io/badge/OS-Windows%20%2B%20macOS-0e7490?style=flat-square)](#run-from-source)

</div>

## Overview

**Zara** is a customized fork of [Jiwa](https://github.com/AryaBandhu/jiwa) (originally derived from [Opensky](https://github.com/saadkamal/opensky)), rebranded with Zara's identity, logo, and local multi-provider setup (Google Gemini, OpenRouter free tier + vision models, and Groq).

## Key Features

- **Voice & Wake Word** — Control Windows and macOS by voice in Hindi, English, or Hinglish.
- **Instant Local Commands** — Open apps, switch tabs, scroll, take screenshots, and arrange windows with zero API cost.
- **Multi-Provider AI Routing** — Works with Google Gemini (`gemini-4-live` / `gemini-4-neon`), OpenRouter (`prime-intellect/intellect-4:free` + free vision models like `nvidia/nemotron-3.5-super-vl:free`), Groq (`whisper-large-v3-turbo` / fast text), OpenAI, DeepSeek Flash, and local Ollama models.
- **Windows DPI Pointer Fix** — Physical-pixel verification prevents false `"Paused · The pointer moved off target"` errors on fractional Windows display scaling (`125%`, `150%`, `175%`).
- **Safety Guardrails** — Blocks secret typing (passwords, OTPs, cards, Aadhaar, PAN), gates consequential actions (`send`, `pay`, `delete`, `upload`, `grant`, `run`), and pauses immediately if you move the mouse.

## Run from Source

Requires [Node.js 22.13+](https://nodejs.org/) and Git.

```bash
git clone https://github.com/Syxd09/zara.git
cd zara
npm ci
npm run start:keys   # loads local .env.local keys (never committed)
npm test
```

See [Jiwa_Complete_Guide.pdf](Jiwa_Complete_Guide.pdf) for the full visual architecture handbook.

## Attribution & License

Released under the [MIT License](LICENSE).

Zara is based on open-source work by:
- **Jiwa** — Copyright (c) 2026 Aryabandhu and Yashu Developer ([AryaBandhu/jiwa](https://github.com/AryaBandhu/jiwa))
- **Opensky** — Copyright (c) 2026 Saad Kamal and Opensky contributors ([saadkamal/opensky](https://github.com/saadkamal/opensky))
