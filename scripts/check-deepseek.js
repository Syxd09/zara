// Windows-only. No provider traffic or mic/screen capture. Only the test
// windows created here can resolve to app names for the native backend.
const { app, BrowserWindow, dialog, session } = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const assert = require("node:assert/strict");
const wait = require("node:timers/promises").setTimeout;
const root = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.join(__dirname, "..");
const ffi = require(path.join(root, "node_modules/koffi"));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "jiwa-deepseek-"));
app.setPath("userData", profile);
app.disableHardwareAcceleration();
const config = path.join(profile, "preferences.json");
fs.writeFileSync(
  config,
  JSON.stringify({
    provider: "deepseek",
    autoListen: false,
    automaticUpdates: false,
    reviewMode: "never",
  }),
);
fs.writeFileSync(path.join(profile, "jiwa-sound.txt"), "off");
for (const key of Object.keys(process.env))
  if (/API_KEY|^OPENSKY_/.test(key)) delete process.env[key];
process.env.DEEPSEEK_API_KEY = "sk-offline-example";
const ids = new Map();
require(path.join(root, "app/controls/front")).windows = () => (handle) =>
  handle && ids.get(String(ffi.address(handle)));
global.fetch = async () => {
  throw Error("Network disabled for offline checks.");
};
dialog.showErrorBox = (title, message) => {
  console.error(title, message);
  app.exit(1);
};
app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_w, _p, cb) => cb(false));
  session.defaultSession.webRequest.onBeforeRequest(
    { urls: ["http://*/*", "https://*/*"] },
    (_d, cb) => cb({ cancel: true }),
  );
});
const id = (w) => w.getNativeWindowHandle().readBigUInt64LE().toString();
async function until(test, label) {
  for (let i = 0; i < 120; i++) {
    const result = await test();
    if (result) return result;
    await wait(60);
  }
  throw Error("Timed out waiting for " + label);
}
async function mockWindow(name, x) {
  const w = new BrowserWindow({
    x,
    y: 80,
    width: 460,
    height: 290,
    show: false,
    skipTaskbar: true,
    webPreferences: { sandbox: true },
  });
  await w.loadURL(
    "data:text/html,<title>Jiwa test " +
      name +
      "</title>Temporary offline test window",
  );
  ids.set(id(w), { id: name + ".exe", name });
  w.showInactive();
  return w;
}
setTimeout(() => app.exit(2), 40000).unref();
require(path.join(root, "app/main"));
(async () => {
  const hub = await until(
    () =>
      BrowserWindow.getAllWindows().find((w) =>
        w.webContents.getURL().endsWith("jiwa.html"),
      ),
    "dashboard",
  );
  const js = (s) => hub.webContents.executeJavaScript(s);
  const state = () => js("pilot.send('state')");
  await until(
    () => js("document.getElementById('deepseekCard')?.hidden===false"),
    "DeepSeek settings",
  );
  assert.equal((await state()).deepseekMode, "auto");
  assert.equal((await state()).deepseekAudio, false);
  assert.equal((await state()).shareControls, false);
  hub.show();
  hub.focus();
  await until(() => hub.isFocused(), "dashboard focus");
  for (const mode of ["fast", "plan", "auto"]) {
    await js(
      "document.getElementById('deepseekMode').value=" +
        JSON.stringify(mode) +
        ";document.getElementById('deepseekMode').onchange()",
    );
    assert.equal((await state()).deepseekMode, mode);
    assert.equal(JSON.parse(fs.readFileSync(config)).deepseekMode, mode);
  }
  for (const on of [true, false]) {
    await js(
      "document.getElementById('deepseekAudio').checked=" +
        on +
        ";document.getElementById('deepseekAudio').onchange()",
    );
    assert.equal((await state()).deepseekAudio, on);
    assert.equal((await state()).direct, on);
    await js(
      "document.getElementById('shareControls').checked=" +
        on +
        ";document.getElementById('shareControls').onchange()",
    );
    assert.equal((await state()).shareControls, on);
  }
  assert.ok(!fs.readFileSync(config, "utf8").includes("sk-offline-example"));
  console.log(
    "PASS · Isolated dashboard changes planning modes and voice opt-in without starting capture",
  );
  const note = await mockWindow("notepad", 75);
  const browser = await mockWindow("chrome", 240);
  const { planWindow } = require(path.join(root, "app/window-control"));
  const active = () => String(require(path.join(root, "app/native")).active());
  const front = active();
  const check = async () => assert.equal(active(), front);
  assert.ok(!ids.has(front));
  await js(
    "pilot.send('send','In the background, snap Notepad left and minimize Chrome')",
  );
  const progress = (await state()).planProgress;
  assert.equal(progress?.outcome, "verified", JSON.stringify(progress));
  assert.equal(progress.completed, 2);
  await check();
  assert.equal(hub.isMinimized(), false);
  assert.ok(browser.isMinimized());
  assert.ok(!note.isMinimized());
  console.log(
    "PASS · Native background snap and minimize verified without taking focus",
  );
  // Exercise the packaged provider across two real native calls using only
  // the two disposable windows, a synthetic frame and an offline API reply.
  const { DeepSeek } = require(path.join(root, "app/deepseek"));
  const left = note.getBounds().x;
  let answer;
  const requests = [];
  const client = new DeepSeek(
    "test-only",
    {
      model: "deepseek-flash",
      preferences: "",
      arm() {},
      status() {},
      cancel() {},
      frame: async () => "data:image/png;base64,AA==",
      done: (text) => {
        answer = text;
      },
      error: assert.fail,
      act: async ([s], local, opts) => {
        assert.equal(local, false);
        assert.equal(opts.background, true);
        return planWindow(
          s.text,
          s.action,
          note.getBounds(),
          "win32",
          opts.background,
        )(check);
      },
    },
    async (_, req) => {
      requests.push(JSON.parse(req.body));
      return Response.json({
        choices: [
          {
            message:
              requests.length === 1
                ? {
                    role: "assistant",
                    reasoning_content: "test-state",
                    tool_calls: [
                      ["snap_right", "notepad"],
                      ["minimize_window", "chrome"],
                    ].map(([action, text]) => ({
                      id: text,
                      type: "function",
                      function: {
                        name: "desktop",
                        arguments: JSON.stringify({
                          steps: [{ action, text, effect: "none" }],
                        }),
                      },
                    })),
                  }
                : { role: "assistant", content: "Done" },
          },
        ],
      });
    },
  );
  await client.ask("Snap Notepad right and minimize Chrome in the background");
  assert.equal(answer, "Done");
  assert.equal(requests[0].thinking.type, "enabled");
  assert.deepEqual(
    requests[1].messages
      .filter((m) => m.role === "tool")
      .map((m) => m.tool_call_id),
    ["notepad", "chrome"],
  );
  assert.ok(note.getBounds().x > left && browser.isMinimized());
  await check();
  client.close();
  console.log(
    "PASS · DeepSeek mock response executed two native tools and returned both results in order",
  );
  const other = await mockWindow("notepad", 195);
  assert.throws(
    () => planWindow("notepad", "snap_right", other.getBounds(), "win32", true),
    /uniquely/,
  );
  console.log("PASS · Ambiguous background windows rejected");
  app.exit(0);
})().catch((e) => {
  console.error(e);
  app.exit(1);
});
