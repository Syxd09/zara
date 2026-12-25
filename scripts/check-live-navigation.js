// Runs through check-gemini-pause.js --streaming. Real Chrome in a temporary
// profile, a fake microphone and provider, and a local-only Gmail stand-in.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { spawn } = require("node:child_process");
const { setTimeout: delay } = require("node:timers/promises");
module.exports = (dir) => {
  const { Desktop } = require("../app/desktop-state");
  const jiwa = require("../app/jiwa");
  const front = require("../app/controls/front");
  const browser = front.frontApp;
  const chrome = jiwa.chrome();
  const token = "Jiwa " + path.basename(dir);
  function open(title) {
    const file = path.join(dir, title + ".html");
    fs.writeFileSync(
      file,
      "<title>" + token + " " + title + "</title>Test only",
    );
    return spawn(
      chrome,
      [
        "--user-data-dir=" + path.join(dir, "LiveTest"),
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-background-networking",
        "--disable-sync",
        "--force-renderer-accessibility=complete",
        pathToFileURL(file).href,
      ],
      { stdio: "ignore" },
    );
  }
  const starts = [];
  // On a locked desktop Windows may deny foreground activation. Exercise
  // queue + browser dispatch separately with --background. Window identity
  // and tab selection are simulated only in that explicitly requested run.
  let selected = false,
    loaded = false;
  if (process.argv.includes("--background")) {
    const windows = require("../app/controls/windows");
    const makeReader = windows.tabReader;
    windows.tabReader = () => ({
      ...makeReader(),
      read: async () => ({
        window: "test",
        tabs: loaded
          ? [{ id: "2", name: "Gmail", selected: true }]
          : [{ id: "1", name: "Start", selected: true }],
      }),
    });
    Desktop.prototype.focus = async (w) =>
      (selected = w.title.startsWith(token));
    front.frontApp = (...args) =>
      selected
        ? { id: "chrome.exe", title: token + (loaded ? " Gmail" : " Start") }
        : browser(...args);
  }
  const { frontApp } = front;
  Desktop.prototype.findApp = async function (name) {
    assert.equal(name, "chrome");
    starts.push(performance.now());
    const win = (await this.fresh()).find(
      (w) => w.app === "chrome.exe" && w.title.startsWith(token),
    );
    assert.ok(win, "Isolated Chrome was not found");
    return win;
  };
  jiwa.openPage = async (url) => {
    assert.equal(url, "https://mail.google.com/");
    assert.ok(frontApp()?.title.startsWith(token));
    starts.push(performance.now());
    open("Gmail").unref();
    const desk = new Desktop({ platform: "win32", self: [] });
    for (let i = 0; i < 80; i++) {
      if (
        (await desk.fresh()).some((w) => w.title.startsWith(token + " Gmail"))
      ) {
        loaded = true;
        return;
      }
      await delay(80);
    }
    throw Error("Fixture page did not load.");
  };
  return async (client, blocks) => {
    const instance = open("Start");
    try {
      const desk = new Desktop({ platform: "win32", self: [] });
      let found;
      for (let i = 0; i < 100 && !found; i++) {
        await delay(100);
        found = (await desk.fresh()).some((w) => w.title.startsWith(token));
      }
      assert.ok(found, "Chrome test window unavailable");
      assert.ok(client.recognizer, "Missing streaming speech configuration");
      for (
        let i = 0;
        i < 75 && !client.recognizer.loaded && !client.recognizer.closed;
        i++
      )
        await delay(100);
      assert.ok(
        client.recognizer?.loaded,
        "The offline speech worker did not start",
      );
      const packets = [];
      client.send = (message) => packets.push(message);
      client.ready = true;
      client.ws = { bufferedAmount: 0, close() {} };
      const start = performance.now(),
        count = blocks();
      await client.receive({ started: true });
      await client.receive({ spoken: true, transcript: "Chrome kholo" });
      for (let n = 0; n < 12; n++) {
        Object.getPrototypeOf(Object.getPrototypeOf(client)).audio.call(
          client,
          Buffer.alloc(640, 20),
        );
        await delay(20);
      }
      assert.equal(starts.length, 1);
      await client.receive({ spoken: true, transcript: ", Gmail kholo aur" });
      await client.turn.navigation.pending;
      assert.ok(!client.turn.navigation.failed, client.turn.navigation.failed);
      assert.equal(starts.length, 2);
      assert.ok(frontApp()?.title.startsWith(token + " Gmail"));
      assert.ok(blocks() > count, "Microphone must stay active");
      await client.receive({ spoken: true, transcript: " usmein draft karo" });
      await client.receive({
        calls: [
          {
            id: "stale",
            name: "desktop",
            args: { steps: [{ action: "open", text: "chrome" }] },
          },
        ],
      });
      const end = performance.now();
      await client.receive({ spoken: true, ended: true });
      const receipt =
        packets.at(-1).toolResponse.functionResponses[0].response.output;
      assert.match(receipt, /usmein draft karo/);
      assert.equal(starts.length, 2);
      console.log(
        "Dispatch from complete Chrome clause (ms)",
        starts.map((t) => Math.round(t - start)),
        "end",
        Math.round(end - start),
        "mic blocks",
        blocks() - count,
      );
    } finally {
      instance.kill();
    }
  };
};
