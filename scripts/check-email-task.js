// Called through check-gemini-pause.js --email. The microphone, screenshots
// and model are synthetic. Chrome, the compose page and every keystroke are
// real: Jiwa writes an email body, is stopped from sending it early, and
// sends it once the person asks. Nothing leaves this computer.
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { spawn } = require("node:child_process");
const { setTimeout: wait } = require("node:timers/promises");
const assert = require("node:assert/strict");

const page = `<!doctype html>
<meta charset="utf-8">
<title>Jiwa compose test</title>
<style>body{font:16px system-ui;margin:24px}input,textarea{display:block;width:90%;margin:8px 0;font:inherit}textarea{height:240px}</style>
<input id="to" value="riya@example.com" aria-label="To">
<input id="subject" value="Meeting" aria-label="Subject">
<textarea id="body" aria-label="Message body"></textarea>
<button id="send">Send</button>
<script>
const body = document.getElementById("body");
let sent = false;
function show() {
  document.title = "Jiwa compose test | " + (sent ? "SENT" : "draft") + " | " +
    encodeURIComponent(body.value).slice(0, 300);
}
function send() {
  if (sent) { document.title = "Jiwa compose test | DUPLICATE |"; return; }
  sent = true;
  show();
  const receipt = document.createElement("a");
  receipt.href = "#sent";
  receipt.textContent = "View sent message";
  document.getElementById("send").replaceWith(receipt);
}
body.addEventListener("input", show);
document.getElementById("send").onclick = send;
addEventListener("keydown", (e) => {
  if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.shiftKey) { e.preventDefault(); send(); }
});
addEventListener("load", () => { body.focus(); show(); });
</script>`;

module.exports = (dir) => {
  const driver = require("../app/native");
  const user = require("koffi").load("user32.dll");
  const caption = user.func("int GetWindowTextW(void *, void *, int)");
  const post = user.func(
    "int PostMessageW(void *, uint32_t, uintptr_t, intptr_t)",
  );
  const file = path.join(dir, "compose.html");
  fs.writeFileSync(file, page);
  const profile = path.join(dir, "ChromeTest");
  const title = () => {
    const buffer = Buffer.alloc(2048);
    const window = driver.active();
    return window
      ? buffer.toString("utf16le", 0, 2 * caption(window, buffer, 1024))
      : "";
  };
  const ours = () => title().startsWith("Jiwa compose test");
  const state = () => {
    const [, status = "", text = ""] = title().split(" | ");
    let body = "";
    try {
      body = decodeURIComponent(text.replace(/ - Google Chrome$/, ""));
    } catch {}
    return { status: status.trim(), body };
  };
  // Every keystroke must land in the test page, never anywhere else. The
  // fake screen changes once input lands, as a real screen does.
  let changed = () => {};
  // The person's own Allow shortcut goes to Jiwa, not to the page.
  let approving = false;
  const key = driver.key,
    type = driver.type;
  driver.key = (...args) => {
    assert.ok(ours(), "Only the test compose page may receive keys");
    const result = key(...args);
    if (!approving) changed();
    return result;
  };
  let typedCalls = 0;
  driver.type = (...args) => {
    typedCalls++;
    assert.ok(ours(), "Only the test compose page may receive typing");
    const result = type(...args);
    changed();
    return result;
  };
  driver.click = () => {
    throw Error("Unexpected click");
  };

  return async (client, outcomes, BrowserWindow, screenChanged) => {
    if (screenChanged) changed = screenChanged;
    const exe = [
      path.join(process.env.ProgramFiles || "", "Google/Chrome/Application/chrome.exe"),
      path.join(process.env["ProgramFiles(x86)"] || "", "Google/Chrome/Application/chrome.exe"),
      path.join(process.env.LOCALAPPDATA || "", "Google/Chrome/Application/chrome.exe"),
    ].find((p) => fs.existsSync(p));
    assert.ok(exe, "Chrome is needed for this check");
    spawn(
      exe,
      [
        "--user-data-dir=" + profile,
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-extensions",
        "--disable-sync",
        "--new-window",
        pathToFileURL(file).href,
      ],
      { detached: true, stdio: "ignore" },
    ).unref();
    for (let i = 0; i < 150 && !ours(); i++) await wait(100);
    assert.ok(ours(), "The test compose page must be in front");
    console.log("Test compose page is in front");
    const results = [];
    const call = async (id, steps) => {
      const start = performance.now();
      await client.receive({ calls: [{ id, name: "desktop", args: { steps } }] });
      return performance.now() - start;
    };
    const until = async (check, ms) => {
      for (let i = 0; i < ms / 100 && !check(); i++) await wait(100);
      return check();
    };
    const report = (name, ok, detail) => {
      results.push(ok);
      console.log((ok ? "PASS " : "FAIL ") + name + (detail ? " · " + detail : ""));
    };
    const body = "Hi Riya,\nKal ki meeting 5 baje hai.\nThanks";
    try {
      // 1. The person starts speaking with the email in front, and dictates
      // it. The model types the body.
      client.begin();
      await client.receive({
        spoken: true,
        transcript:
          "Riya ke liye email likho: Hi Riya, kal ki meeting 5 baje hai. Thanks",
      });
      let start = performance.now();
      await call("write", [{ action: "type", text: body }]);
      const typed = await until(() => state().body === body, 8000);
      report(
        "the body is written",
        typed && typedCalls > 0,
        `${Math.round(performance.now() - start)} ms, got ${JSON.stringify(state().body)}`,
      );
      console.log("  Jiwa told the model: " + String(outcomes.at(-1)).slice(0, 160));

      // 2. The model reaches for Send before anyone asked.
      await call("early", [{ action: "press", text: "primary+enter" }]);
      await wait(600);
      report(
        "sending before being asked is blocked",
        state().status === "draft",
        String(outcomes.at(-1)).slice(0, 120),
      );
      await client.receive({ done: true });
      await wait(800);

      // 3. The person speaks again: a new turn. They ask to send, Jiwa asks
      // once, and the person allows it.
      client.begin();
      await client.receive({ spoken: true, transcript: "send the email" });
      start = performance.now();
      const sending = call("send", [
        { action: "press", text: "primary+enter", effect: "send" },
      ]);
      let review;
      for (let i = 0; i < 80 && !review; i++) {
        review = BrowserWindow.getAllWindows().find((w) =>
          w.webContents.getURL().includes("review.html"),
        );
        if (!review) await wait(100);
      }
      report("asked once before sending", !!review);
      if (review) {
        for (let i = 0; i < 60; i++) {
          const ready = await review.webContents
            .executeJavaScript("!document.getElementById('allow').disabled")
            .catch(() => false);
          if (ready) break;
          await wait(100);
        }
        // Only a real click or the real shortcut counts as Allow. A script
        // clicking the button is ignored, as it should be.
        await wait(400);
        approving = true;
        driver.press("primary+shift+enter");
        approving = false;
      }
      await sending;
      const sent = await until(() => state().status === "SENT", 4000);
      report(
        "sent after the person allowed it",
        sent,
        `${Math.round(performance.now() - start)} ms · ` +
          String(outcomes.at(-1)).slice(0, 120),
      );
      report("Jiwa saw the new receipt", sent && /^Message sent\b/.test(outcomes.at(-1)));
    } finally {
      if (ours()) post(driver.active(), 16, 0, 0);
    }
    const failed = results.filter((ok) => !ok).length;
    console.log(failed ? `${failed} check(s) failed` : "All email checks passed");
    return failed;
  };
};
