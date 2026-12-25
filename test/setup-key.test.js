// The Add API key screen of setup, in a small stand-in for the window.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

class Node {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.attributes = new Map();
    this.style = {};
    this.className = "";
    this.disabled = false;
    this.value = "";
    const node = this;
    this.classList = {
      add: (...names) =>
        (node.className = [...new Set([...node.className.split(" "), ...names])]
          .filter(Boolean)
          .join(" ")),
      toggle() {},
    };
  }
  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }
  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }
  hasAttribute(name) {
    return this.attributes.has(name);
  }
  adopt(nodes) {
    for (const node of nodes) if (typeof node === "object") node.parent = this;
    return nodes;
  }
  append(...nodes) {
    this.children.push(...this.adopt(nodes));
  }
  prepend(...nodes) {
    this.children.unshift(...this.adopt(nodes));
  }
  replaceChildren(...nodes) {
    this.children = this.adopt(nodes);
  }
  // As in a page, setting the text replaces what was inside.
  set textContent(value) {
    this.children = value === "" ? [] : [String(value)];
  }
  get textContent() {
    return this.text;
  }
  get firstChild() {
    return this.children[0];
  }
  get lastChild() {
    return this.children.at(-1);
  }
  *all() {
    for (const child of this.children)
      if (typeof child === "object") {
        yield child;
        yield* child.all();
      }
  }
  querySelector(tag) {
    for (const node of this.all())
      if (node.tagName === tag.toUpperCase()) return node;
    return null;
  }
  get text() {
    return this.children
      .map((c) => (typeof c === "string" ? c : c.text))
      .join("");
  }
  focus() {}
  getBoundingClientRect() {
    return {};
  }
  click() {
    if (!this.disabled) return this.onclick?.({});
  }
}

function openKeyScreen(settings = {}, connect) {
  const ids = new Map();
  const invoked = [];
  const sent = [];
  const prefs = {
    platform: "darwin",
    locale: "en",
    onboarded: true,
    packagedVoice: true,
    permissions: {},
    languages: [],
    ...settings,
  };
  const document = {
    documentElement: new Node("html"),
    body: new Node("body"),
    getElementById: (id) => ids.get(id) || ids.set(id, new Node("div")).get(id),
    createElement: (tag) => new Node(tag),
    createElementNS: (ns, tag) => new Node(tag),
    addEventListener() {},
  };
  const sandbox = {
    document,
    window: { addEventListener() {} },
    console,
    setTimeout,
    clearTimeout,
    Sky: class {
      climb() {}
    },
    sky: {
      send: (...args) => sent.push(args),
      on() {},
      invoke: async (name, ...args) => {
        invoked.push([name, ...args]);
        if (name === "settings") return prefs;
        if (name === "setup") return { step: "key" };
        if (name === "connect") return connect ? connect(...args) : prefs;
      },
    },
  };
  const source = ["i18n.js", "ai.js", "ui.js", "setup.js"]
    .map((name) =>
      fs.readFileSync(path.join(__dirname, "../app", name), "utf8"),
    )
    .join("\n;\n");
  vm.runInNewContext(source, sandbox, { filename: "setup.js" });
  const view = ids.get("view");
  const find = (tag, text) =>
    [...view.all()].find(
      (n) => n.tagName === tag.toUpperCase() && (!text || n.text === text),
    );
  return {
    invoked,
    sent,
    find,
    view,
    type(value) {
      const field = find("input");
      field.value = value;
      field.oninput();
    },
  };
}
const settle = () => new Promise((resolve) => setImmediate(resolve));

test("a key without a prefix can be connected to AI/ML API by choosing it", async () => {
  const screen = openKeyScreen();
  await settle();
  const next = screen.find("button", "Continue");
  assert.equal(next.disabled, true);
  screen.type("synthetic-aimlapi-key");
  assert.equal(next.disabled, true);
  const chip = screen.find("button", "AI/ML API");
  assert.equal(chip.getAttribute("aria-pressed"), "false");
  screen.find("button", "AI/ML API").click();
  // Choosing the service doesn't open its website.
  assert.deepEqual(
    screen.invoked.filter(([name]) => name === "getKey"),
    [],
  );
  assert.equal(
    screen.find("button", "AI/ML API").getAttribute("aria-pressed"),
    "true",
  );
  assert.equal(next.disabled, false);
  assert.match(screen.view.text, /Whisper on this Mac/);
  // The website is a separate link.
  screen.find("button", "Get a key from AI/ML API").click();
  assert.deepEqual(
    screen.invoked.filter(([name]) => name === "getKey"),
    [["getKey", "aimlapi"]],
  );
  next.click();
  await settle();
  // Objects from the window's realm compare by their JSON.
  const connects = JSON.parse(
    JSON.stringify(screen.invoked.filter(([name]) => name === "connect")),
  );
  assert.deepEqual(connects, [
    [
      "connect",
      {
        connection: "aimlapi",
        model: "openai/gpt-6.1-terra",
        key: "synthetic-aimlapi-key",
      },
    ],
  ]);
  assert.deepEqual(screen.sent.at(-1), ["close"]);
});

test("choosing a service before pasting keeps Continue off until there is a key", async () => {
  const screen = openKeyScreen();
  await settle();
  const next = screen.find("button", "Continue");
  screen.find("button", "AI/ML API").click();
  assert.equal(next.disabled, true);
  screen.type("synthetic-aimlapi-key");
  assert.equal(next.disabled, false);
  screen.type("");
  assert.equal(next.disabled, true);
});

test("without bundled Whisper, setup says what voice needs and that typing works", async () => {
  const screen = openKeyScreen({ packagedVoice: false, platform: "win32" });
  await settle();
  screen.type("synthetic-aimlapi-key");
  screen.find("button", "AI/ML API").click();
  assert.match(
    screen.view.text,
    /Voice needs whisper-server running on this PC/,
  );
  assert.match(screen.view.text, /you can type your requests/);
  assert.equal(screen.find("button", "Continue").disabled, false);
});

// From the setup window to the saved preferences, in the order of the connect
// handler in main.js: check the form, ask the service, write only after both
// pass. The services are stand-ins; no key leaves this test.
test("setup keeps a working connection through a refused AI/ML API key and switches once", async (t) => {
  const {
    availableKey,
    readKey,
    saveConfig,
    slots,
    takeProviderEnvironment,
  } = require("../app/providers");
  const { checkKey } = require("../app/connections");
  const storage = {
    isEncryptionAvailable: () => true,
    encryptString: (s) => Buffer.from(s),
    decryptString: (b) => b.toString(),
  };
  const routerKey = "sk-or-v1-synthetic-working-key";
  const aimlapiKey = "synthetic-aimlapi-key";
  // No AI/ML API key in the environment, only a saved OpenRouter connection.
  const env = takeProviderEnvironment({ PATH: "/usr/bin" });
  assert.equal(env.AIMLAPI_API_KEY, undefined);
  let config = {
    provider: "openrouter",
    models: { openrouter: "openai/gpt-6.1-terra" },
    routerSecret: Buffer.from(routerKey).toString("base64"),
    onboarded: true,
    reviewMode: "matters",
  };
  const provider = () =>
    config.provider || availableKey(config, env) || "chatgpt";
  const switches = [];
  const write = (next) => {
    if (next.provider !== config.provider) switches.push(next.provider);
    config = next;
  };
  let aimlapiStatus = 403;
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const { host, pathname } = new URL(url);
    requests.push({ host, authorization: init.headers.Authorization });
    if (host === "api.aimlapi.com" && pathname === "/v1/chat/completions")
      return Response.json({}, { status: aimlapiStatus });
    if (host === "openrouter.ai" && pathname === "/api/v1/key")
      return Response.json(
        {},
        {
          status:
            init.headers.Authorization === "Bearer " + routerKey ? 200 : 401,
        },
      );
    throw Error("Unexpected request to " + host);
  });
  const connect = async ({ connection, model, key = "" }) => {
    const same = connection === provider() && config.provider;
    const prefs = {
      ...config,
      provider: connection,
      model,
      key: key.trim(),
      preferences: config.preferences || "",
      reviewMode: config.reviewMode,
    };
    try {
      const next = saveConfig(config, prefs, storage, env);
      const secret = readKey(connection, next, storage, env);
      if (slots[connection] && (key || !same))
        await checkKey(connection, model, secret);
      write(next);
      return next;
    } catch (error) {
      // As an IPC rejection reaches the window.
      throw Error(
        "Error invoking remote method 'connect': Error: " + error.message,
      );
    }
  };
  // The connection in place works before anything changes.
  const stillWorks = async () => {
    assert.equal(provider(), "openrouter");
    const key = readKey("openrouter", config, storage, env);
    assert.equal(key, routerKey);
    await checkKey("openrouter", config.models.openrouter, key);
  };
  await stillWorks();
  const before = structuredClone(config);

  const screen = openKeyScreen({ provider: "openrouter" }, connect);
  await settle();
  const next = screen.find("button", "Continue");
  screen.type(aimlapiKey);
  screen.find("button", "AI/ML API").click();
  assert.equal(next.disabled, false);

  // AI/ML API refuses the key.
  next.click();
  await settle();
  await settle();
  assert.match(screen.view.text, /AI\/ML API didn’t accept this key/);
  assert.match(screen.view.text, /Not accepted/);
  assert.equal(next.text, "Try again");
  assert.equal(next.disabled, false);
  assert.equal(
    screen.sent.some(([name]) => name === "close"),
    false,
  );
  assert.deepEqual(config, before);
  assert.equal(config.aimlapiSecret, undefined);
  assert.deepEqual(switches, []);
  await stillWorks();

  // The same key, accepted this time.
  aimlapiStatus = 200;
  next.click();
  await settle();
  await settle();
  assert.deepEqual(screen.sent.at(-1), ["close"]);
  assert.deepEqual(switches, ["aimlapi"]);
  assert.equal(provider(), "aimlapi");
  assert.equal(readKey("aimlapi", config, storage, env), aimlapiKey);
  assert.equal(config.routerSecret, before.routerSecret);

  const connects = JSON.parse(
    JSON.stringify(screen.invoked.filter(([name]) => name === "connect")),
  );
  const attempt = [
    "connect",
    {
      connection: "aimlapi",
      model: "openai/gpt-6.1-terra",
      key: aimlapiKey,
    },
  ];
  assert.deepEqual(connects, [attempt, attempt]);
  // The AI/ML API key only ever went to AI/ML API; OpenRouter's only to OpenRouter.
  assert.deepEqual(
    requests.filter((r) => r.host === "api.aimlapi.com"),
    [
      { host: "api.aimlapi.com", authorization: "Bearer " + aimlapiKey },
      { host: "api.aimlapi.com", authorization: "Bearer " + aimlapiKey },
    ],
  );
  for (const r of requests.filter((r) => r.host !== "api.aimlapi.com"))
    assert.deepEqual(r, {
      host: "openrouter.ai",
      authorization: "Bearer " + routerKey,
    });
});
