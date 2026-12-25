# Jiwa desktop guide

[Back to Jiwa](../README.md) · [Voice and pointer commands](../releases/v0.9.2.md) · [Workspaces and routines](../releases/v0.9.0.md)

## First launch

The Windows build is unsigned and the Mac build is not notarized. Check the source and release before opening. On Mac, drag Jiwa into Applications. Voice and desktop control need Microphone, Screen Recording and Accessibility permissions.

Open **Connections → Add API key** and choose a Live model for conversation. For Gemini, get a key from [Google AI Studio](https://aistudio.google.com/apikey). Use **Choose model** to switch connections.

On Windows, open **Voice**, choose **Start AI voice after wake** and click **Enable “Hey Jiwa”** to use a connected voice provider. Choose **Local commands** for the shorter offline list. To change your spoken reply language, open **Settings → Language**.

**Ctrl + Space** toggles the floating bar on Windows and Mac. Check Home for your current shortcut if another app already uses it. The hint fades after two seconds. To hide the bar, use its close button or turn off **Floating bar** in the sidebar.

## Updating Jiwa

The update icon at the top turns yellow when a new version is available. Click it to download the update and follow the progress bar. Finish any active task before restarting. If automatic installation is unavailable, use the download links above. For the portable edition, extract the new ZIP into a fresh folder.

Gemini Live can now play spoken replies. Open **Voice → Play Gemini Live voice replies** to turn them on or off. On Windows, say *“Hey Jiwa, open Chrome”* for a shortcut, or say *“Hey Jiwa”* and wait for **Listening** before giving a longer request.

## Desktop tasks

On Windows, try *“Notepad kholo aur Chrome kholo”*. Jiwa can restore an open window before moving to the next command. Type *“phir Notepad kholo”* during the task to queue a follow-up. **Stop** cancels remaining steps. For YouTube and Google, Jiwa can reuse a Chrome window whose selected tab matches the site.

On Windows and Mac, **Voice → Use Space shortcuts** is optional. Two quick taps can start or stop a live session. One tap mutes or unmutes the microphone while listening. The active app can still receive those spaces. Screen sharing continues while the mic is muted. A Mac with a supported notch can show voice status at the top of the display.

**Connections → Share desktop context with AI** is off by default. When enabled, supported AI requests can include open window titles and up to 12 recent Jiwa actions from the last 30 minutes. This history stays in memory until it expires, you turn the option off or you quit. Window titles may contain sensitive text. This setting is separate from sharing button names.

**Connections → Conversation memory** keeps up to 16 recent requests, short answers and app names locally for 30 minutes in the current session. **Remember after restart** starts an encrypted history for up to seven days. When both this option and desktop sharing are enabled, supported AI requests can include the last three saved exchanges. **Clear memory** removes the local conversation history. Filters skip common sensitive text but can miss private information.

With Gemini Live, try *"Chrome kholo, Connect pe click karo, phir neeche scroll karo."* Name a window for follow-up commands such as *"Chrome ko left side mein laga do"*, *"Chrome minimize karo"* or *"Chrome band kar de"*. If several Chrome windows are open, Jiwa uses the active one, otherwise the one you used last. Closing a window respects its save prompts.

Say *"Desktop dikhao"* or *"Windows D dabao"* to show the desktop. Say *"Screenshot lo"* to save a PNG of the primary screen in **Pictures/Jiwa**. Say *"Screenshot desktop pe save kar do"* for the Desktop or *"Screenshot yahan save karo"* to choose a folder. **Connections → Choose file** selects an existing file. Jiwa remembers one file until you replace it, clear it or quit. **Clear** leaves the file on disk.

For an existing draft, try *"Screenshot lo, is Gmail draft mein attach karo aur send karo."* For a new message, give the full recipient address, subject and message. Sign in to Gmail in your browser first. Jiwa works through the visible browser interface. On Windows the attachment action supports the standard browser Open dialog. With a custom picker or on Mac, select the file yourself.

In hands-free mode Jiwa asks once before it uploads or sends, and does neither unless you asked for it, so name the recipient and message clearly. A site can receive the file as soon as you approve. A sign-in screen can require your help: Jiwa never types passwords or codes itself.

### Give several instructions without pausing

With Windows hands-free mode and Gemini Live, try **“Chrome kholo, Gmail kholo aur usmein draft karo.”** Keep talking normally. Once Jiwa recognizes an opening command and hears you continue, it can start switching apps or opening a known site. It waits for the full request before typing, clicking inside the page or sending anything. A correction can stop queued steps. A window that already opened stays open.

Early app commands support Chrome, Edge, Brave, Firefox, Notepad, Calculator and Paint. Early website commands use fixed Chrome destinations for Gmail, YouTube, Google, GitHub, Google Calendar, Drive, Docs and Maps. Other tasks follow the usual voice flow. If Windows cannot confirm the requested window or tab, check the foreground before continuing.

In a Windows x64 source checkout, run `node scripts/stream-speech.js` once to install the optional Hindi and English [Vosk models](https://alphacephei.com/vosk/models) and Windows runtime. This local worker reads 16 kHz microphone audio in memory while Gemini Live continues receiving its normal stream. It cannot approve actions. Without these files, early recognition depends on Gemini providing partial transcripts.

### Confirm a Gmail draft by voice

In hands-free mode on Windows, open one draft in English Gmail in Chrome, Edge or Brave. Say **“Send this email.”** Wait for the preview and check the sender, recipients and subject. In a separate sentence, say **“Send the email”** or **“Haan, bhej do”** within 15 seconds. Say **“Ruko”** or press **Esc** to cancel. A single sentence containing the command twice cannot confirm it.

Jiwa checks the accessible draft again before clicking. If the draft changes, start again. If the local listener or draft details are unavailable, use the buttons. If Jiwa cannot identify a single Send button, it stops. Check attachments yourself. The browser exposes labels and text, and Jiwa cannot compare the file contents. A voice confirmation can come from anyone the microphone hears.

For Windows x64 source builds without a local speech server, run `node scripts/confirmation-speech.js` from the repository root. It verifies and installs the optional Whisper files under `vendor/confirmation`. The installed app uses its existing local speech service.

## Privacy and safety

**Optional usage analytics** is off by default. On Windows and macOS, open **Activity → Share usage with Google Analytics** to opt in or out. Google receives a random browser identifier, device and network information, Jiwa version, approximate active time and counts of app launches, commands, voice starts, provider categories and updates. The separate analytics window never receives your commands, API keys, screenshots, recordings or model responses. Turning this off stops future events and clears local analytics storage. It does not erase events already received by Google. See [Google's privacy policy](https://policies.google.com/privacy).

- **Your API key stays on your computer.** It is encrypted with your operating system's secure storage and never leaves your machine except to talk to the AI provider you chose. It is never part of this repository.
- **Screen and voice** are sent only to your chosen AI provider, and only while a session is running. Close sensitive windows before you start.
- **"Hey Jiwa"** is recognized locally by Windows speech recognition. No audio leaves your computer until you wake Jiwa.
- **Hands-free mode** runs routine actions without asking. An explicit request to delete an item can move it to the trash without a prompt. Jiwa asks before actions it identifies as permanent deletion, sending, paying, uploading, granting permissions or running destructive commands. Detection can fail. Check the target, press **Esc** to stop and use **Connections → Approvals** to review more actions. Enter passwords and verification codes yourself.
- Live AI providers charge for usage. Check your provider's pricing.

Read [Analytics](../ANALYTICS.md) for the list of events and [Security](../SECURITY.md) for the review rules.

## Screenshots

| Dashboard (dark) | Dashboard (light) |
| --- | --- |
| <img src="../media/dashboard-dark.png" alt="Jiwa dashboard in dark mode" /> | <img src="../media/dashboard-light.png" alt="Jiwa dashboard in light mode" /> |

| Voice settings | Connections |
| --- | --- |
| <img src="../media/voice.png" alt="Voice settings with Hey Jiwa" /> | <img src="../media/connections.png" alt="AI connections" /> |

| Floating bar | Status cards |
| --- | --- |
| <img src="../media/floating-bar.png" alt="Floating bar while clicking" /> | <img src="../media/card-listening.png" alt="Listening card" /><br /><img src="../media/card-done.png" alt="Done card" /> |

## Build from source

You need [Node.js 22.13+](https://nodejs.org) and Git.

```bash
git clone https://github.com/AryaBandhu/jiwa.git
cd jiwa
npm ci
npm start            # run Jiwa in development
npm test             # run the tests
npx electron-builder --win   # build the Windows installer into dist/
```

See [Testing Jiwa](../TESTING.md) for the test data and desktop checks. Build the Mac app on macOS with `npx electron-builder --mac`. Pushing a version tag such as `v0.9.2` starts the [Windows and Mac release workflow](../.github/workflows/release.yml).

## Release guides

[v0.9.2](../releases/v0.9.2.md) · [v0.9.0](../releases/v0.9.0.md) · [v0.8.0](../releases/v0.8.0.md) · [v0.7.0](../releases/v0.7.0.md) · [v0.6.3](../releases/v0.6.3.md) · [v0.6.2](../releases/v0.6.2.md) · [v0.6.0](../releases/v0.6.0.md)
