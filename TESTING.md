# Testing Jiwa

Run `npm ci` and then `npm test`. The same tests run with `npm run check`.
To run individual files with Node, run `npm run test:fixtures` once after installing dependencies.

## Reference files

The published timing, scoring, cost, demo, design and language examples use
[the original MIT-licensed snapshot](https://github.com/saadkamal/opensky/tree/8ffbe2c883efc585fba64ecfbaec617b4bfb1991).
Jiwa checks its own command parser, provider defaults, design tokens, stylesheet
counts, README links and animated demo separately from the archived documents.

The test setup uses Git and tar. It reads the pinned commit from a local Git
checkout at `../opensky-review` or the directory specified by
`JIWA_REFERENCE_ROOT`. With neither available it fetches that revision into
a temporary bare repository on the first run. For offline tests, point the
variable at a checkout containing the pinned commit. Files are cached under
`node_modules/.cache` with the upstream license. They are excluded from the
desktop distribution. Reinstalling dependencies clears the cache.

## Windows integration tests

Run each check separately on a Windows desktop with Chrome installed. Leave
the pointer and keyboard idle while the check owns a temporary window.
The tests stop if another application takes over the target.

```powershell
node scripts/start.js scripts/check-gemini-pause.js
node scripts/start.js scripts/check-command-chain.js
node scripts/start.js scripts/check-deepseek.js
node scripts/start.js scripts/check-gemini-pause.js --actions
node scripts/start.js scripts/check-gemini-pause.js --tabs
node scripts/start.js scripts/check-gemini-pause.js --snap
node scripts/start.js scripts/check-gemini-pause.js --editor
node scripts/start.js scripts/check-window-tasks.js
node scripts/start.js scripts/check-update-ui.js
node scripts/start.js scripts/check-chatgpt-mic.js
node scripts/start.js scripts/check-gemini-mic.js
node scripts/start.js scripts/check-analytics.js
node scripts/start.js scripts/check-layout.js
node scripts/start.js scripts/check-tasks.js
node scripts/start.js scripts/check-window-lifecycle.js --bar-test
```

The editor test requires VS Code to be installed and closed. Chrome runs
with an isolated profile. The browser test reads the selected tab title
after the page records a real click and a positive scroll offset.
The `--actions` check feeds transcripts to the live voice handler and moves
the Windows pointer in that profile. It verifies a hover, a button moving
on approach, a single click, a repeated pause, mute, a choice between two
buttons with the same name, a follow-up click, reload, scrolling in both
directions and new tabs. The search opens an offline test page.
The command sequence test uses two local Electron windows in place of
Notepad and Chrome. Analytics and email checks use local test data.

Both microphone checks use simulated audio and provider responses in a
temporary profile. The Gemini check covers connection failure, silent input,
switching to a headset with audio on the right channel, and releasing the mic.
To test a Windows build, pass its `win-unpacked/resources/app.asar` path
after `check-gemini-mic.js`.

## DeepSeek

Run `node --test test/deepseek.test.js test/deepseek-desktop.test.js` for offline API, speech, planning and input checks. The 100 workflow combinations use simulated model outputs and desktop callbacks. They measure dispatch behavior only.

On Windows, `node scripts/start.js scripts/check-deepseek.js` opens an isolated dashboard, checks the settings and uses temporary windows for native snap and minimize. It blocks external requests and uses no personal API key, microphone or screen recording. Pass an optional path to a Windows build's `resources/app.asar` to run the check against packaged code.

For an optional paid end-to-end check, use a test account and a clean screen. Compare Auto, Fast and Plan with the same task. Record the actual window state, wrong clicks, completion time and cost. Try interrupting with Esc and changing a target before a click. A missing confirmation must never lead to a repeated submission.

## Optional live voice tests

`node scripts/start.js scripts/check-live-voice.js --use-jiwa-connection`
uses the configured Gemini connection and consumes API quota. Add `--hinglish`
for the second set of phrases. These checks use synthetic speech and a
test image. They record the requested actions without executing them.
Use `--browser --tracking` together for ten browser, pointer, playback
and arithmetic prompts. The check uses Windows speech synthesis.
Add `--trace-synthetic` to see the resulting transcripts.
