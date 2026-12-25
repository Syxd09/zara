const test = require("node:test");
const assert = require("node:assert/strict");
const { DeepSeek } = require("../app/deepseek");
const { readMessage } = require("../app/chat-stream");
const { validate, tool } = require("../app/commands");
const { Guard } = require("../app/controls/guard");
const { backgroundWindow } = require("../app/window-control");
const { planRequest } = require("../app/task-plan");
const { wave } = require("../app/speech");

const call = (id, steps, name = "desktop") => ({
  id,
  type: "function",
  function: {
    name,
    arguments: JSON.stringify(name === "desktop" ? { steps } : steps),
  },
});
const sse = (...deltas) =>
  new Response(
    deltas
      .map(
        (delta, i) =>
          "data: " +
          JSON.stringify({
            id: "reply",
            choices: [
              {
                index: 0,
                delta,
                finish_reason: i === deltas.length - 1 ? "tool_calls" : null,
              },
            ],
          }) +
          "\n\n",
      )
      .join("") + "data: [DONE]\n\n",
    { headers: { "content-type": "text/event-stream" } },
  );
const click = { action: "click", target: "Search", effect: "none" };
const scroll = { action: "scroll", dy: 450, effect: "none" };
const result = (...tool_calls) => ({
  role: "assistant",
  tool_calls,
  reasoning_content: "private-state",
});
function setup(replies, options = {}) {
  const bodies = [],
    actions = [],
    answers = [],
    errors = [],
    status = [];
  let frames = 0;
  const client = new DeepSeek(
    "test-key",
    {
      model: "deepseek-flash",
      preferences: "",
      arm() {},
      cancel() {},
      status: (t) => status.push(t),
      frame: async () => "data:image/jpeg;base64,frame-" + ++frames,
      act: async (steps) => {
        actions.push(steps);
        return "The screen changed.";
      },
      done: (answer, kind) => answers.push({ answer, kind }),
      error: (e) => errors.push(e),
      ...options,
    },
    async (url, req) => {
      bodies.push(JSON.parse(req.body));
      const message = replies.shift();
      if (!message) throw Error("Unexpected request");
      return message instanceof Response
        ? message
        : Response.json({ choices: [{ message }] });
    },
  );
  return { client, bodies, actions, answers, errors, status };
}

test("DeepSeek plans a long task, preserves reasoning within its tools, then discards it", async () => {
  const { client, bodies, answers, status, errors } = setup([
    result(call("a", [click])),
    result(call("b", [scroll])),
    { content: "Finished", reasoning_content: "hidden" },
    { content: "The button is visible." },
  ]);
  await client.ask("Search par click karo aur phir neeche scroll karo");
  assert.deepEqual(errors, []);
  assert.equal(answers[0].answer, "Finished");
  assert.equal(bodies.length, 3);
  assert.ok(
    bodies.every(
      (b) => b.thinking.type === "enabled" && b.reasoning_effort === "high",
    ),
  );
  assert.equal(
    bodies[2].messages.filter((m) => m.reasoning_content === "private-state")
      .length,
    2,
  );
  assert.deepEqual(
    bodies[2].messages
      .filter((m) => m.role === "tool")
      .map((m) => m.tool_call_id),
    ["a", "b"],
  );
  assert.equal(JSON.stringify(bodies[2]).match(/data:image/g).length, 1);
  assert.ok(status.includes("Planning…"));
  assert.doesNotMatch(
    JSON.stringify([status, answers, client.history]),
    /private-state|hidden/,
  );
  await client.ask("What is on screen?");
  assert.equal(bodies[3].thinking.type, "disabled");
  assert.doesNotMatch(
    JSON.stringify(bodies[3]),
    /private-state|hidden|frame-1/,
  );
});

test("DeepSeek planning override and text-only follow-ups do not leak desktop state", async () => {
  for (const [deepseekMode, expected] of [
    ["fast", "disabled"],
    ["plan", "enabled"],
  ]) {
    const { client, bodies, errors } = setup(
      [{ content: "Chrome" }, { content: "Chrome" }],
      { deepseekMode },
    );
    await client.ask(
      deepseekMode === "plan"
        ? "Which app is visible?"
        : "Compare both fields and report their values",
    );
    await client.ask("What was your last answer?");
    assert.deepEqual(errors, []);
    assert.equal(bodies[0].thinking.type, expected);
    assert.equal(bodies[1].tools, undefined);
    assert.doesNotMatch(JSON.stringify(bodies[1]), /data:image/);
  }
});

test("parallel streamed lookups run concurrently with ordered results, never as clicks", async () => {
  const first = call("w", { name: "Paint" }, "window_status");
  const second = call("c", { name: "Save" }, "control_status");
  const chunks = sse(
    {
      reasoning_content: "pri",
      tool_calls: [
        {
          index: 1,
          ...second,
          function: { name: second.function.name, arguments: '{"na' },
        },
      ],
    },
    {
      reasoning_content: "vate",
      tool_calls: [
        { index: 0, ...first },
        { index: 1, function: { arguments: 'me":"Save"}' } },
      ],
    },
    {},
  );
  let concurrent = 0,
    peak = 0;
  const { client, bodies, answers, actions, errors } = setup(
    [chunks, { content: "Paint is minimized." }],
    {
      canInspect: () => true,
      inspect: async (name) => {
        peak = Math.max(peak, ++concurrent);
        await new Promise((resolve) => setImmediate(resolve));
        concurrent--;
        return name === "window_status"
          ? { minimized: true }
          : { role: "button" };
      },
    },
  );
  await client.ask("Check Paint and the Save button");
  assert.deepEqual(errors, []);
  assert.equal(answers.length, 1);
  assert.equal(peak, 2);
  assert.equal(actions.length, 0);
  assert.equal(
    bodies[1].messages.find((m) => m.role === "assistant").reasoning_content,
    "private",
  );
  assert.deepEqual(
    bodies[1].messages
      .filter((m) => m.role === "tool")
      .map((m) => m.tool_call_id),
    ["w", "c"],
  );
});

test("desktop inputs from the same screen are deferred until the new image confirms the next target", async () => {
  for (const first of [
    result(call("a", [click, scroll])),
    result(call("a", [click]), call("b", [scroll])),
  ]) {
    const { client, actions, bodies, answers, errors } = setup([
      first,
      result(call("c", [scroll])),
      { content: "Done" },
    ]);
    await client.ask("Click Search and scroll down");
    assert.deepEqual(errors, []);
    assert.deepEqual(actions, [[click], [scroll]]);
    assert.match(JSON.stringify(bodies[1]), /Deferred/);
    assert.match(JSON.stringify(bodies[1]), /frame-2/);
    assert.deepEqual(answers, [{ answer: "Done", kind: undefined }]);
  }
});
test("an invalid sibling prevents all input, including forged local-only fields", async () => {
  for (const bad of [
    { ...click, confirmed: true },
    { action: "new_tab", destination: { url: "https://example.com" } },
    { action: "new_tab", text: "unknown" },
    { action: "minimize_all", text: "unrelated" },
    { action: "click" },
    { action: "click", x: -1, y: 53 },
    { action: "run_command" },
    { ...click, effect: "untrusted" },
  ]) {
    const { client, actions, answers } = setup([
      result(call("a", [scroll]), call("b", [bad])),
      { content: "Done" },
    ]);
    await client.ask("click");
    assert.deepEqual(actions, []);
    assert.equal(answers[0].kind, "note");
  }
});
test("missing, ambiguous and duplicate IDs never dispatch, shared stream parser stays single-call by default", async () => {
  const first = { index: 0, ...call("a", [click]) };
  const second = { index: 1, ...call("a", [scroll]) };
  for (const parts of [
    [second],
    [first, second],
    [{ ...first, id: "" }],
    [{ ...first, index: 8 }],
  ]) {
    const { client, actions, errors } = setup([sse({ tool_calls: parts })]);
    await client.ask("click");
    assert.deepEqual(actions, []);
    assert.equal(errors.length, 1);
  }
  await assert.rejects(
    readMessage(sse({ tool_calls: [first, second] })),
    /Unsupported/,
  );
});
test("no success on a text promise, missing screen, partial batch or uncertain input", async () => {
  for (const [responses, options] of [
    [[{ content: "Done" }, { content: "Kar diya" }], {}],
    [[{ content: "Done" }], { frame: async () => "" }],
    [[result(call("a", [click, scroll])), { content: "Done" }], {}],
    [[result(call("a", [click]))], { unconfirmed: () => true }],
    [
      [result(call("a", [click]))],
      { act: async () => "No visible change near the click." },
    ],
    [
      [
        result(call("a", [{ action: "wait" }])),
        { content: "Done" },
        { content: "Done" },
      ],
      {},
    ],
  ]) {
    const { client, answers, bodies, status, errors } = setup(
      responses,
      options,
    );
    await client.ask("Click Search and scroll");
    assert.deepEqual(errors, []);
    assert.equal(answers[0].kind, "note");
    assert.doesNotMatch(answers[0].answer, /^Done|kar diya/i);
    assert.ok(bodies.length <= 3);
    assert.ok(!status.includes("Done"));
  }
});

test("a blocked action ends the DeepSeek turn before a scripted Done or another tool", async () => {
  for (const refusal of [
    require("../app/controls/policy").blocked("send", "no"),
    require("../app/controls/secrets").handoff("field"),
  ]) {
    for (const output of [refusal.recover, { blocked: refusal.blocked, message: refusal.message }]) {
      const { client, bodies, answers, errors } = setup(
        [result(call("send", [click])), { content: "Done" }],
        { act: async () => output },
      );
      await client.ask("Read this draft");
      assert.deepEqual(errors, []);
      assert.equal(bodies.length, 1);
      assert.equal(answers.length, 1);
      assert.equal(answers[0].kind, "note");
      assert.doesNotMatch(answers[0].answer, /done/i);
      if (output.blocked) assert.equal(answers[0].answer, refusal.message);
    }
  }
});

test("empty success and pre-input stale targets get a fresh frame without replaying an uncertain click", async () => {
  const { client, bodies, answers } = setup(
    [
      { content: "Done" },
      result(call("first", [click])),
      result(call("second", [click])),
      { content: "Saved" },
    ],
    {
      act: async () =>
        bodies.length === 2
          ? "Nothing was clicked: the screen changed before the click."
          : "Clicked once. The button label changed.",
    },
  );
  await client.ask("Click Search");
  assert.equal(answers[0].answer, "Saved");
  assert.equal(bodies.length, 4);
  assert.match(JSON.stringify(bodies[1]), /No desktop action ran/);
  assert.match(JSON.stringify(bodies[2]), /frame-3/);
});
test("interrupt during lookups discards all results and pending actions", async () => {
  const { client, actions, answers, errors } = setup(
    [result(call("a", { name: "Save" }, "control_status"), call("b", [click]))],
    {
      canInspect: () => true,
      inspect: async () => client.interrupt(),
    },
  );
  await client.ask("Find and click Save");
  assert.deepEqual([...actions, ...answers, ...errors], []);
});
test("read-only tools require sharing at send time and return time", async () => {
  let allowed = true;
  const { client, bodies, errors } = setup(
    [
      result(call("a", { name: "Search" }, "control_status")),
      { content: "No match" },
    ],
    {
      canInspect: () => allowed,
      inspect: async () => {
        allowed = false;
        return { role: "hiddenvalue" };
      },
    },
  );
  await client.ask("Which controls are visible?");
  assert.deepEqual(errors, []);
  assert.deepEqual(
    bodies[1].tools.map((t) => t.function.name),
    ["desktop"],
  );
  assert.doesNotMatch(JSON.stringify(bodies[1]), /hiddenvalue/);
  assert.ok(
    !tool.parameters.properties.steps.items.properties.action.enum.includes(
      "new_tab",
    ),
  );
  assert.throws(() => validate([{ action: "new_tab" }]), /Unsupported/);
});
test("named targets reject competing labels, stale windows and overlapping hits", async () => {
  let active = "win";
  const guard = new Guard({
    access: { close() {} },
    activeWindow: () => active,
    bounds: () => ({ width: 1000, height: 1000 }),
  });
  const item = {
    name: "Save",
    role: "button",
    x: 100,
    y: 100,
    left: 80,
    top: 80,
    w: 40,
    h: 40,
    target: {
      window: "private",
      control: { id: "do-not-share", selected: true },
    },
  };
  const map = [item, { ...item, x: 180, left: 160 }];
  guard.observation = { window: "win", map };
  const signal = new AbortController().signal;
  assert.equal(await guard.inspectControl("Save", signal), undefined);
  await assert.rejects(
    guard.aim({ ...click, target: "Save", x: 138, y: 100 }, true),
    (e) => e.changed,
  );
  map.pop();
  assert.deepEqual(await guard.inspectControl("Save", signal), {
    role: "button",
    x: 100,
    y: 100,
    selected: true,
  });
  map.push({ ...item, name: "Delete" });
  await assert.rejects(
    guard.aim({ ...click, target: "Save", x: 100, y: 100 }, true),
    (e) => e.changed,
  );
  active = "another";
  assert.equal(await guard.inspectControl("Save", signal), undefined);
});

test("background planning targets only explicit Windows apps, verifies geometry and stops on takeover", async () => {
  const plan = planRequest(
    "In the background, snap Paint left and minimize Chrome",
    "win32",
  );
  assert.deepEqual(
    plan.steps.map((x) => [x.step.action, x.step.text, x.background]),
    [
      ["snap_left", "paint", true],
      ["minimize_window", "chrome", true],
    ],
  );
  assert.equal(
    planRequest("background mein Paint ko left side mein laga do", "win32")
      .steps[0].background,
    true,
  );
  for (const command of [
    "close Chrome in the background",
    "minimize this window in the background",
    "do not minimize Chrome in the background",
  ])
    assert.ok(!planRequest(command, "win32")?.steps);
  let rect,
    mini = false,
    current = true;
  const win = {
    valid: () => current,
    minimized: () => mini,
    maximized: () => false,
    minimize: () => (mini = true),
    work: () => ({ x: -1200, y: 0, width: 1200, height: 850 }),
    place: (b) => (rect = b),
    read: () => rect,
  };
  const noop = async () => {};
  await backgroundWindow("snap_right", win, noop, noop);
  assert.deepEqual(rect, { x: -600, y: 0, width: 600, height: 850 });
  await backgroundWindow("minimize_window", win, noop, noop);
  assert.equal(mini, true);
  mini = false;
  await assert.rejects(
    backgroundWindow("snap_left", win, noop, async () => {
      current = false;
    }),
    /foreground changed/,
  );
  await assert.rejects(
    backgroundWindow("snap_left", win, noop, noop),
    /foreground changed/,
  );
});
test("DeepSeek speech is opt-in, submits one finished clip, never a speculative upload", async () => {
  const { client: local } = setup([]);
  assert.ok(!local.speech.cloud);
  await assert.rejects(
    local.transcribe(
      wave(Buffer.alloc(640), 16000),
      new AbortController().signal,
    ),
    /Invalid/,
  );
  const { client, answers } = setup([], {
    deepseekAudio: true,
    workflow: (text) => Promise.resolve(text),
  });
  let sent = 0;
  client.request = async (url, req) => {
    sent++;
    assert.equal(url, "https://api.deepseek.com/v1/tools/asr");
    assert.equal(req.redirect, "error");
    assert.equal(req.headers.Authorization, "Bearer test-key");
    const file = req.body.get("file");
    assert.equal(file.type, "audio/wav");
    assert.equal(Buffer.from(await file.arrayBuffer()).readUInt32LE(24), 16000);
    return Response.json({ text: "Chrome kholo" });
  };
  await client.voiceReady();
  const speak = (n) => {
    for (let i = 0; i < n; i++) client.audio(Buffer.alloc(640, 13));
  };
  const quiet = (n) => {
    for (let i = 0; i < n; i++) client.audio(Buffer.alloc(640));
  };
  speak(32);
  quiet(32);
  speak(23);
  assert.equal(sent, 0);
  quiet(40);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(sent, 1);
  assert.equal(answers[0].answer, "Chrome kholo");
});

test("ASR failure, opt-out and cancellation never submit speech as a screenshot command", async () => {
  for (const status of [400, 401, 402, 413, 429, 503, 504]) {
    const { client, actions, errors, answers } = setup([], {
      deepseekAudio: true,
      frame: assert.fail,
    });
    let count = 0;
    client.request = async () => {
      count++;
      return new Response("private upstream data", { status });
    };
    await client.ask(null, wave(Buffer.alloc(32000), 16000));
    assert.equal(count, 1);
    assert.deepEqual([...actions, ...answers], []);
    assert.match(errors[0], new RegExp(String(status)));
    assert.doesNotMatch(errors[0], /private upstream|test-key/);
  }
  const { client, errors, answers } = setup([], {
    deepseekAudio: true,
    frame: assert.fail,
  });
  client.request = async () => {
    client.interrupt();
    return Response.json({ text: "open Chrome" });
  };
  await client.ask(null, wave(Buffer.alloc(32000), 16000));
  assert.deepEqual([...errors, ...answers], []);
});
test("unchanged pixels without native evidence never confirm a click", async () => {
  const { client, answers, bodies } = setup([result(call("a", [click]))], {
    frame: async () => "unchanged",
    act: async () => "",
  });
  await client.ask("Click Search");
  assert.equal(bodies.length, 1);
  assert.equal(answers[0].kind, "note");
});
test("a long task reserves one final observation and never runs the last uncheckable action", async () => {
  const { client, bodies, answers, actions, errors } = setup(
    Array.from({ length: 32 }, (_, i) => result(call(String(i), [scroll]))),
  );
  await client.ask("Scroll through the list and compare all entries");
  assert.deepEqual(errors, []);
  assert.equal(bodies.length, 32);
  assert.equal(actions.length, 31);
  assert.equal(answers[0].kind, "note");
  assert.equal(JSON.stringify(bodies.at(-1)).match(/data:image/g).length, 1);
});
test(
  "browser, minimize and scroll are separate explicit goals",
  { skip: !["win32", "darwin"].includes(process.platform) },
  async () => {
    const tab = { action: "new_tab", text: "Chrome", effect: "none" };
    const minimize = { action: "minimize_all", effect: "none" };
    const { client, bodies, answers, actions, errors } = setup([
      result(call("1", [tab])),
      result(call("2", [scroll])),
      result(call("3", [minimize])),
      { content: "Done" },
    ]);
    await client.ask(
      "Open a new tab then scroll down then minimize all windows",
    );
    assert.deepEqual(errors, []);
    assert.deepEqual(actions, [
      [{ action: "new_tab", browser: "chrome", effect: "none" }],
      [scroll],
      [minimize],
    ]);
    assert.ok(
      bodies[0].tools[0].function.parameters.properties.steps.items.properties.action.enum.includes(
        "new_tab",
      ),
    );
    assert.equal(answers[0].answer, "Done");
    const skipped = setup([result(call("1", [tab])), { content: "Done" }]);
    await skipped.client.ask("Open a new tab then minimize all windows");
    assert.equal(skipped.answers[0].kind, "note");
    const unrelated = setup([result(call("1", [minimize]))]);
    await unrelated.client.ask("Scroll down");
    assert.equal(unrelated.actions.length, 0);
    assert.equal(unrelated.answers[0].kind, "note");
  },
);
test("all 100 combinations of five apps, four window actions and five follow-ups are ordered and re-observed", async () => {
  // Synthetic API responses. This tests Jiwa's dispatch, not model accuracy.
  const followups = [
    click,
    scroll,
    { action: "move", x: 34, y: 680 },
    { action: "save_screenshot", text: "pictures" },
    { action: "type", text: "example" },
  ];
  for (const text of ["chrome", "notepad", "calculator", "excel", "word"]) {
    for (const action of [
      "snap_left",
      "snap_right",
      "maximize_window",
      "restore_window",
    ]) {
      for (const next of followups) {
        const step = { action, text, effect: "none" };
        const { client, bodies, actions, errors, answers } = setup([
          result(call("a", [step]), call("b", [next])),
          result(call("c", [next])),
          { content: "Done" },
        ]);
        await client.ask(
          action.replace("_", " ") +
            " " +
            text +
            " then " +
            next.action.replace("_", " "),
        );
        assert.deepEqual(errors, []);
        assert.deepEqual(actions, [[step], [next]]);
        assert.equal(answers[0].kind, undefined);
        assert.equal(bodies.length, 3);
        assert.ok(
          bodies.every((b, i) =>
            b.messages
              .at(-1)
              .content.at(-1)
              .image_url.url.endsWith("frame-" + (i + 1)),
          ),
        );
      }
    }
  }
});
