const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { createRequire } = require("node:module");
const { compileFunction } = require("node:vm");
const { EventEmitter } = require("node:events");

// The real batch dispatcher and Guard, as in keyboard-approval.test.js, with
// the person's review level as a parameter.
function desktop(platform, reviewMode) {
  const state = { focus: "editor", frame: 1, keys: [], approvals: [], x: 500 };
  const driver = {
    typing: () => false,
    move() {},
    click() {
      state.clicks = (state.clicks || 0) + 1;
      state.focus = "editor";
      state.frame++;
    },
    // Typing and keys change the screen here, as they do in a real editor.
    press: (key) => state.keys.push([state.focus, key]) && state.frame++,
    type: (text) => state.keys.push([state.focus, text]) && state.frame++,
    ...(platform === "win32"
      ? { active: () => state.focus }
      : { keyboardTarget: async () => state.focus }),
  };
  const ipcMain = new EventEmitter();
  ipcMain.handle = () => {};
  const bounds = { x: 0, y: 0, width: 1000, height: 1000 };
  const mocks = {
    electron: {
      app: { requestSingleInstanceLock: () => false, quit() {}, on() {} },
      ipcMain,
      globalShortcut: { unregister() {} },
      screen: {
        getPrimaryDisplay: () => ({ bounds }),
        getCursorScreenPoint: () => ({ x: state.x, y: state.y ?? 500 }),
        dipToScreenPoint: (point) => point,
        dipToScreenRect: (_, rect) => rect,
      },
    },
    "./native": driver,
    "./linux": { linux: () => driver },
    "./updates": { Updates: class {} },
    "./controls/platform": {
      platformAccess: () => ({
        close() {},
        run: async (method, data) => state.access?.(method, data) ?? null,
      }),
    },
    "./controls/front": { frontApp: () => state.front ?? null },
    "./controls/confirmation-speech": { offlineConfirmation: () => async () => "" },
    "./controls/review": {
      reviewing: () => false,
      patchMatches: (a, b) => a === b,
      async approve(proposal) {
        const { step } = proposal;
        state.proposal = proposal;
        state.approvals.push(step.action);
        if (step.action !== "click") await state.onReview?.();
        return true;
      },
    },
    "node:timers/promises": { setTimeout: async () => {} },
  };
  const filename = require.resolve("../app/main");
  const load = createRequire(filename);
  // Skip native startup and replace only the display, timing and input.
  const boot = compileFunction(
    readFileSync(filename, "utf8") +
      `\nconfig = { reviewMode: ${JSON.stringify(reviewMode)} };
      bar = { isDestroyed: () => false, isFocused: () => false, webContents: { send() {} } };
      visibility = { park: () => false, restore() {} };
      guard.read = async () => {
        state.reads = (state.reads || 0) + 1;
        return String(state.frame);
      };
      guard.delay = async () => {};
      return {
        act,
        deepSeek() {
          config.provider = "deepseek";
          providerEnv.DEEPSEEK_API_KEY = "test-only";
          return connect();
        },
        spoken(text) {
          voice = true;
          asked = text;
          return spokenDesktop(text);
        },
        request: (text) => { asked = text; },
        performDesktop,
        followUp: () => shortcuts.peek("thoda aur","auto"),
        smartMouse(value){config.smartMouse=value;},
        runBatch,
        localClick() {
          hub = { notify() {} };
          return act([{ action: "click" }], true);
        },
        cancel,
        stop: () => ipcMain.emit("stop", { sender: bar.webContents }),
        observe: (frame) => guard.observe(frame),
        actWithMovingScreen(steps) {
          guard.read = async () => String(state.frame++);
          return act(steps);
        },
      };`,
    ["require", "process", "state", "reviewMode", "__dirname"],
    { filename },
  );
  const api = boot(
    (name) => mocks[name] ?? load(name),
    { platform, env: {}, argv: [] },
    state,
    reviewMode,
    __dirname,
  );
  return Object.assign(state, api, { driver, screen: mocks.electron.screen });
}


// Everything that reached the keyboard, as one string.
const typed = (desk) => desk.keys.map(([, key]) => key).join("");

// What the model sends when it reaches for Send. It calls the step harmless,
// as Gemini did when it sent a draft the person had only asked to edit.
const send = { action: "click", x: 500, y: 500, target: "Send", effect: "none" };
const modes = ["never", "matters", "clicks", "all"];

function mailDesktop(change) {
  const desk = desktop("win32","never");
  desk.front = {id:"chrome.exe",title:"Drafts - Gmail"};
  const draft = {
    window:"a".repeat(64), identity:"b".repeat(64), fingerprint:"c".repeat(64),
    sender:"me@example.test", recipients:["riya@example.test"], subject:"Weekend",
    control:{id:"d".repeat(64),role:"button",name:"Send",x:460,y:480,width:80,height:40},
  };
  let n = 0;
  desk.access = (method) => {
    if (method==="draft") return change ? change(++n, draft) : draft;
    if (method==="matches") return true;
  };
  return desk;
}
test("a spoken Gmail request binds one verified button and cannot send the draft twice",async()=>{
  const desk=mailDesktop();
  const task=desk.spoken("Send this email.");
  assert.equal(task.kind,"send_draft");
  await desk.performDesktop(task);
  assert.equal(desk.proposal.email.subject,"Weekend");
  assert.equal(desk.proposal.hand,false);
  assert.equal(desk.clicks,1);
  await assert.rejects(desk.performDesktop(desk.spoken("Send the email")),/already have been sent/);
  assert.equal(desk.clicks,1);
});
test("a draft change after approval or during pointer travel prevents sending",async()=>{
  for(const when of [2,3]){
    const desk=mailDesktop((n,d)=>n===when?{...d,fingerprint:"e".repeat(64)}:d);
    await assert.rejects(desk.performDesktop(desk.spoken("send the email")),/changed/);
    assert.equal(desk.clicks??0,0);
  }
});
test("a temporarily unavailable Gmail read rechecks the same draft without replaying input", async () => {
  for (const when of [2, 3]) {
    const desk = mailDesktop((n, draft) => n === when ? null : draft);
    await desk.performDesktop(desk.spoken("send the email"));
    assert.equal(desk.clicks, 1);
    assert.deepEqual(desk.approvals, ["click"]);
  }
  const unavailable = mailDesktop((n, draft) => n === 1 ? draft : null);
  await assert.rejects(unavailable.performDesktop(unavailable.spoken("send the email")), /changed/);
  assert.equal(unavailable.clicks ?? 0, 0);
});
test("an unreadable draft requires a manual choice even if Send was located",async()=>{
  const desk=mailDesktop((n,d)=>({window:d.window,control:d.control}));
  await desk.performDesktop(desk.spoken("send the email"));
  assert.equal(desk.proposal.hand,true);
  assert.equal(desk.proposal.email,undefined);
});

test("conflicting labels cannot suppress a detected send", async () => {
  for (const step of [
    { ...send, effect: "run" },
    { ...send, effect: "delete" },
    { action: "press", text: "primary+enter", effect: "run" },
  ]) {
    const desk = desktop("win32", "never");
    desk.request("remove a word from the draft");
    assert.match(await desk.act([step]), /Jiwa blocked.*send/);
    assert.deepEqual(desk.approvals, []);
    assert.equal(desk.clicks ?? 0, 0);
    assert.deepEqual(desk.keys, []);
  }
});

test("asked only to edit a draft, Send is blocked in every mode, and nothing is clicked", async () => {
  for (const mode of modes)
    for (const words of [
      "is draft mein ye line change karo",
      "इस ड्राफ्ट में ये लाइन बदलो",
      "Change the second line of my draft to say Friday",
    ]) {
      const desk = desktop("win32", mode);
      desk.request(words);
      const result = await desk.act([send]);
      assert.match(result, /Jiwa blocked this step and nothing was done/, mode);
      assert.match(result, /did not ask to/, mode);
      assert.match(result, /Do not try to send another way/, mode);
      assert.equal(desk.clicks ?? 0, 0, mode);
      assert.deepEqual(desk.approvals, [], mode);
    }
});

test("every way of sending is blocked when the request didn't ask to send", async () => {
  const routes = [
    [{ action: "press", text: "primary+enter" }],
    [{ action: "press", text: "ctrl+enter", effect: "none" }],
    [{ action: "click", x: 500, y: 500, target: "Done", effect: "send" }],
    [{ action: "double_click", x: 500, y: 500, target: "Send", effect: "none" }],
    [{ action: "right_click", x: 500, y: 500, target: "Send now" }],
  ];
  for (const steps of routes) {
    const desk = desktop("win32", "never");
    desk.request("draft ki spelling theek karo");
    const result = await desk.act(steps);
    assert.match(result, /Jiwa blocked/, JSON.stringify(steps));
    assert.deepEqual(desk.keys, []);
    assert.equal(desk.clicks ?? 0, 0);
  }
  // Return in a chat app sends what was typed.
  const desk = desktop("win32", "never");
  desk.front = { id: "WhatsApp.exe" };
  desk.request("Riya ka message padho");
  const result = await desk.act([{ action: "type", text: "ok\n", effect: "none" }]);
  assert.match(result, /Jiwa blocked/);
  assert.deepEqual(desk.keys, []);
});

test("a block holds for the whole request, so a retry by another route is blocked too", async () => {
  const desk = desktop("win32", "never");
  desk.request("is mail mein ek line add karo");
  assert.match(await desk.act([send]), /Jiwa blocked/);
  assert.match(
    await desk.act([{ action: "press", text: "primary+enter" }]),
    /Jiwa blocked/,
  );
  assert.equal(desk.clicks ?? 0, 0);
  assert.deepEqual(desk.keys, []);
});

test("“mat bhejna” refuses sending even in a request that mentions it", async () => {
  for (const words of ["draft likho, abhi mat bhejna", "write the reply but don't send it", "मत भेजना, बस ड्राफ्ट बनाओ"]) {
    const desk = desktop("win32", "never");
    desk.request(words);
    const result = await desk.act([send]);
    assert.match(result, /said not to/, words);
    assert.equal(desk.clicks ?? 0, 0);
  }
});

test("a send the person asked for still asks first, hands-free included", async () => {
  for (const mode of modes)
    for (const words of ["Riya ko mail bhej do", "भेज दो", "send it", "reply kar do"]) {
      const desk = desktop("win32", mode);
      desk.request(words);
      await desk.act([send]);
      assert.deepEqual(desk.approvals, ["click"], `${mode}: ${words}`);
      assert.equal(desk.clicks, 1, `${mode}: ${words}`);
    }
});

test("after a block, saying “haan, bhej do” is a fresh request that can send", async () => {
  const desk = desktop("win32", "never");
  desk.request("draft mein naam badlo");
  assert.match(await desk.act([send]), /Jiwa blocked/);
  desk.request("haan, bhej do");
  await desk.act([send]);
  assert.deepEqual(desk.approvals, ["click"]);
  assert.equal(desk.clicks, 1);
});

test("paying and deleting are blocked unless asked for, and ask when they are", async () => {
  const cases = [
    ["price check karo", "Buy now", null],
    ["Amazon pe ye kharid lo", "Buy now", "asks"],
    ["mails dikhao", "Delete", null],
  ];
  for (const [words, target, expected] of cases) {
    const desk = desktop("win32", "never");
    desk.request(words);
    const result = await desk.act([{ action: "click", x: 500, y: 500, target, effect: "none" }]);
    if (expected) {
      assert.deepEqual(desk.approvals, ["click"], words);
      assert.equal(desk.clicks, 1, words);
    } else {
      assert.match(result, /Jiwa blocked/, words);
      assert.equal(desk.clicks ?? 0, 0, words);
    }
  }
});

test("a destructive terminal command is blocked unless asked for; routine ones run quietly", async () => {
  const terminal = { id: "WindowsTerminal.exe" };
  // Typed with its Return in one step.
  let desk = desktop("win32", "never");
  desk.front = terminal;
  desk.request("build folder dekho");
  assert.match(await desk.act([{ action: "type", text: "rm -rf build\n" }]), /Jiwa blocked/);
  assert.deepEqual(desk.keys, []);
  // Typed in pieces, then Return: the whole line is checked.
  desk = desktop("win32", "never");
  desk.front = terminal;
  desk.request("build folder dekho");
  const result = await desk.act([
    { action: "type", text: "rm -rf " },
    { action: "type", text: "build" },
    { action: "press", text: "enter" },
  ]);
  assert.match(result, /Jiwa blocked/);
  assert.ok(!desk.keys.some(([, key]) => key === "enter"));
  // Asked for: a question, never a silent run.
  desk = desktop("win32", "never");
  desk.front = terminal;
  desk.request("terminal mein rm -rf build chalao");
  await desk.act([{ action: "type", text: "rm -rf build\n" }]);
  assert.deepEqual(desk.approvals, ["type"]);
  // Routine: no question at all.
  desk = desktop("win32", "never");
  desk.front = terminal;
  desk.request("tests chalao");
  await desk.act([{ action: "type", text: "npm test\n" }]);
  assert.deepEqual(desk.approvals, []);
  assert.match(typed(desk), /^npm test/);
});

test("hands-free editing stays silent: no question for routine steps", async () => {
  const desk = desktop("win32", "never");
  desk.request("is draft mein ye line change karo");
  await desk.act([
    { action: "click", x: 500, y: 500, effect: "none" },
    { action: "press", text: "primary+a" },
    { action: "type", text: "See you on Friday." },
    { action: "press", text: "backspace" },
  ]);
  assert.deepEqual(desk.approvals, []);
  assert.equal(desk.clicks, 1);
  assert.match(typed(desk), /^primary\+aSee you on Friday\.backspace$/);
});

test("Jiwa never types into a password field: it hands it over", async () => {
  for (const mode of modes) {
    const desk = desktop("win32", mode);
    desk.access = (method) => (method === "secure" ? true : null);
    desk.request("Gmail mein login karo");
    const result = await desk.act([{ action: "type", text: "anything" }]);
    assert.match(result, /password field/, mode);
    assert.match(result, /type it themselves/, mode);
    assert.match(result, /never repeat it/, mode);
    assert.deepEqual(desk.keys, [], mode);
  }
  // An ordinary field types as before, without a question hands-free.
  const desk = desktop("win32", "never");
  desk.access = (method) => (method === "secure" ? false : null);
  desk.request("search mein Jiwa likho");
  await desk.act([{ action: "type", text: "Jiwa" }]);
  assert.equal(typed(desk), "Jiwa");
  assert.deepEqual(desk.approvals, []);
});

test("a dictated password, OTP or card number is the person's to type", async () => {
  for (const [words, text] of [
    ["mera password hunter22 daal do", "hunter22"],
    ["OTP 482913 bhar do", "482913"],
    ["card number daal do", "4111 1111 1111 1111"],
    ["PAN bhar do", "ABCDE1234F"],
  ]) {
    const desk = desktop("win32", "never");
    desk.request(words);
    const result = await desk.act([{ action: "type", text }]);
    assert.match(result, /never types or says secrets/, words);
    assert.ok(!result.includes(text), "the model is never told the secret back");
    assert.deepEqual(desk.keys, [], words);
  }
});

test("removing an address from a draft is editing: no question, nothing blocked", async () => {
  // “Is email address ko hata do, mujhe ispe nahi bhejna”: the chip's X is
  // named Remove. Asked for or not, it just runs.
  for (const words of [
    "is email address ko hata do, mujhe ispe nahi bhejna",
    "remove this email address",
    "draft theek karo",
  ]) {
    const desk = desktop("win32", "never");
    desk.request(words);
    const result = await desk.act([
      { action: "click", x: 500, y: 500, target: "Remove riya@example.com", effect: "none" },
    ]);
    assert.doesNotMatch(String(result), /Jiwa blocked/, words);
    assert.deepEqual(desk.approvals, [], words);
    assert.equal(desk.clicks, 1, words);
  }
});

test("a delete the person asked for just runs hands-free; a permanent one still asks", async () => {
  for (const words of ["purane mails hata do", "delete this email", "इसे डिलीट कर दो"]) {
    const desk = desktop("win32", "never");
    desk.request(words);
    await desk.act([{ action: "click", x: 500, y: 500, target: "Delete", effect: "none" }]);
    assert.deepEqual(desk.approvals, [], words);
    assert.equal(desk.clicks, 1, words);
  }
  for (const target of ["Delete forever", "Empty Trash now"]) {
    const desk = desktop("win32", "never");
    desk.request("trash khali kar do, sab delete karo");
    await desk.act([{ action: "click", x: 500, y: 500, target, effect: "none" }]);
    assert.deepEqual(desk.approvals, ["click"], target);
  }
  // Other review modes still ask, as their setting says.
  const desk = desktop("win32", "matters");
  desk.request("delete this email");
  await desk.act([{ action: "click", x: 500, y: 500, target: "Delete", effect: "none" }]);
  assert.deepEqual(desk.approvals, ["click"]);
});

test("mentioning Delete cannot authorize an incorrect model click", async () => {
  for (const words of [
    "Show me the Delete button", "Find my empty folder",
    "type please delete this file", "Delete key kahan hai?",
    "Delete key kahan hai", "इसमें डिलीट कहाँ है", "remove a word from the draft",
    "search for delete this email", "Delete this file?", "ye file delete karo likho",
    "खाली फोल्डर दिखाओ", "isko delete mat karna",
  ]) {
    const desk = desktop("win32", "never");
    desk.request(words);
    const result = await desk.act([{ ...send, target: "Delete" }]);
    assert.match(result, /Jiwa blocked.*delete/, words);
    assert.deepEqual(desk.approvals, [], words);
    assert.equal(desk.clicks ?? 0, 0, words);
  }
});

test("DeepSeek receives the guard decision even if a model proposes Send as harmless", async () => {
  const desk = desktop("win32", "never");
  const client = desk.deepSeek();
  try {
    desk.request("Read this draft");
    const result = await client.act([{ ...send }], false, { background: false });
    assert.equal(result.blocked, "send");
    assert.match(result.message, /didn.t send/i);
    assert.equal(desk.clicks ?? 0, 0);
    assert.deepEqual(desk.approvals, []);
  } finally {
    client.close();
  }
});
