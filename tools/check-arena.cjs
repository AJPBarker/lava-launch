"use strict";

const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const root = path.resolve(__dirname, "..");
const arena = path.join(root, "arena");
const mib = 1024 * 1024;
const artifacts = path.join(os.tmpdir(), "lava-launch-arena-checks");
fs.mkdirSync(artifacts, { recursive: true });
const mime = {
  ".png": "image/png", ".jpg": "image/jpeg", ".wav": "audio/wav"
};

function localFile(base, value) {
  const relative = value.split("?")[0];
  assert.match(relative, /^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+$/);
  assert(relative.split("/").every(segment => segment !== ".." && segment !== "."));
  let current = base;
  for (const part of relative.split("/")) {
    assert(fs.readdirSync(current).includes(part), "Missing or wrong case: " + value);
    current = path.join(current, part);
  }
  return fs.readFileSync(current);
}

function inlineBuild(base) {
  const html = localFile(base, "index.html").toString("utf8");
  const dependencies = new Set(["index.html"]);
  const read = name => {
    dependencies.add(name.split("?")[0]);
    return localFile(base, name);
  };
  const data = name => {
    const type = mime[path.extname(name)];
    assert(type, "Unexpected asset type: " + name);
    return "data:" + type + ";base64," + read(name).toString("base64");
  };
  const orderedScripts = [];
  const inlined = html
    .replace(/<link rel="stylesheet" href="([^"]+)">/g, (_, name) => {
      const css = read(name).toString("utf8").replace(/url\("([^"]+)"\)/g, (_, url) => 'url("' + data(url) + '")');
      return "<style>" + css + "</style>";
    })
    .replace(/(<(?:img|audio)[^>]* src=")([^"]+)(")/g, (_, start, name, end) => start + data(name) + end)
    .replace(/<script src="([^"]+)"( defer)?><\/script>/g, (_, name, defer) => {
      const script = "<script>" + read(name).toString("utf8").replace(/<\/script/gi, "<\\/script") + "</script>";
      if (!defer) return script;
      orderedScripts.push(script);
      return "";
    })
    .replace("</body>", () => orderedScripts.join("\n") + "</body>");
  return { html, inlined, dependencies };
}

function inventory(folder) {
  return fs.readdirSync(folder, { withFileTypes: true }).flatMap(entry => {
    const name = path.join(folder, entry.name);
    assert.match(entry.name, /^[a-zA-Z0-9_.-]+$/);
    return entry.isDirectory() ? inventory(name) : [name];
  });
}

const original = inlineBuild(root);
const release = inlineBuild(arena);
const releaseFiles = inventory(arena);
const raw = releaseFiles.reduce((sum, file) => sum + fs.statSync(file).size, 0);
const embedded = Buffer.byteLength(release.inlined);
assert(releaseFiles.length <= 96 && raw <= 16 * mib && embedded <= 16 * mib);
assert.match(release.html, /<meta charset="utf-8">/);
assert.match(release.html, /<link rel="stylesheet" href="style\.css">/);
assert.match(release.html, /<script src="game\.js"><\/script>\s*<\/body>/);
assert.doesNotMatch(release.html, /<(iframe|form|embed|object)\b|https?:\/\/|http-equiv|\basync(?:\s|>)/i);
assert.match(original.html, /<form method="dialog"/);
assert.match(original.html, /target="_blank"/);
assert.match(original.inlined, /localStorage\.getItem|requestFullscreen\(/);
assert(release.dependencies.size === 8);
fs.writeFileSync(path.join(artifacts, "arena-offline.html"), release.inlined);
console.log(`Files: ${releaseFiles.length}, assets before embedding: ${raw} bytes, inlined HTML: ${embedded} bytes.`);

const browsers = new Set();

class Chromium {
  constructor() {
    this.directory = fs.mkdtempSync(path.join(os.tmpdir(), "lava-arena-browser-"));
    this.child = spawn(process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", [
      "--headless=new", "--no-first-run", "--disable-background-networking", "--disable-sync",
      "--disable-component-update", "--no-default-browser-check", "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader", "--remote-debugging-pipe", "--disable-site-isolation-trials",
      "--user-data-dir=" + this.directory
    ], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
    browsers.add(this);
    this.sequence = 0;
    this.pending = new Map();
    this.sessions = new Map();
    this.buffer = "";
    this.child.stdio[4].setEncoding("utf8");
    this.child.stdio[4].on("data", chunk => {
      this.buffer += chunk;
      let end;
      while ((end = this.buffer.indexOf("\0")) >= 0) {
        const event = JSON.parse(this.buffer.slice(0, end));
        this.buffer = this.buffer.slice(end + 1);
        const request = this.pending.get(event.id);
        if (request) {
          this.pending.delete(event.id);
          clearTimeout(request.timeout);
          if (event.error) request.reject(Error(event.error.message));
          else request.resolve(event.result ?? {});
        } else {
          this.sessions.get(event.sessionId)?.event(event.method, event.params ?? {});
        }
      }
    });
    this.child.on("error", error => this.fail(error));
    this.child.on("exit", code => this.fail(Error("Chrome exited: " + code)));
  }

  fail(error) {
    for (const request of this.pending.values()) {
      clearTimeout(request.timeout);
      request.reject(error);
    }
    this.pending.clear();
  }

  send(method, params = {}, sessionId) {
    return new Promise((resolve, reject) => {
      if (this.child.exitCode !== null) return reject(Error("Chrome is closed"));
      const id = ++this.sequence;
      const timeout = setTimeout(() => {
        this.pending.delete(id);
        reject(Error("CDP timeout " + method));
      }, 18000);
      this.pending.set(id, { resolve, reject, timeout });
      this.child.stdio[3].write(JSON.stringify({ id, sessionId, method, params }) + "\0");
    });
  }

  async page({ width = 1280, height = 720, mobile = false, offline = true } = {}) {
    const { targetInfos } = await this.send("Target.getTargets");
    const { targetId } = targetInfos.find(target => target.type === "page");
    const { sessionId } = await this.send("Target.attachToTarget", { targetId, flatten: true });
    const page = new Page(this, sessionId);
    this.sessions.set(sessionId, page);
    await page.send("Page.enable");
    await page.send("Runtime.enable");
    await page.send("Network.enable");
    await page.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });
    if (mobile) await page.send("Emulation.setTouchEmulationEnabled", { enabled: true });
    if (offline) {
      await page.send("Network.setBypassServiceWorker", { bypass: true });
      await page.send("Network.emulateNetworkConditions", {
        offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0
      });
      await page.send("Fetch.enable", { patterns: [{ urlPattern: "http*" }] });
    }
    return page;
  }
}

class Page {
  constructor(browser, sessionId) {
    this.browser = browser;
    this.sessionId = sessionId;
    this.contexts = new Map();
    this.errors = [];
    this.requests = [];
    this.childId = undefined;
  }

  send(method, params) {
    return this.browser.send(method, params, this.sessionId);
  }

  event(method, data) {
    if (method === "Runtime.executionContextCreated" && data.context.auxData?.isDefault) {
      this.contexts.set(data.context.auxData.frameId, data.context.id);
    }
    if (method === "Runtime.exceptionThrown") this.errors.push(data.exceptionDetails.exception?.description ?? data.exceptionDetails.text);
    if (method === "Runtime.consoleAPICalled" && data.type === "error") this.errors.push(...data.args.map(arg => arg.description ?? arg.value));
    if (method === "Page.javascriptDialogOpening") {
      this.errors.push("Native JavaScript prompt: " + data.type);
      void this.send("Page.handleJavaScriptDialog", { accept: false });
    }
    if (method === "Fetch.requestPaused") {
      this.requests.push(data.request.url);
      void this.send("Fetch.failRequest", { requestId: data.requestId, errorReason: "BlockedByClient" });
    }
  }

  async evaluate(expression, inside = true) {
    const contextId = inside ? this.contexts.get(this.childId) : undefined;
    const reply = await this.send("Runtime.evaluate", { expression, contextId, returnByValue: true, awaitPromise: true });
    if (reply.exceptionDetails) throw Error(reply.exceptionDetails.exception?.description ?? reply.exceptionDetails.text);
    return reply.result.value;
  }

  async until(expression, deadline = 7500) {
    const end = Date.now() + deadline;
    do {
      if (await this.evaluate(expression)) return;
      await new Promise(resolve => setTimeout(resolve, 100));
    } while (Date.now() < end);
    const diagnostics = await this.evaluate('({url: document.URL, ready: document.readyState, scripts: [...document.scripts].map(x=>x.text.length), THREE: typeof THREE, scene: typeof scene})');
    throw Error("Condition timed out: " + expression + "\n" + JSON.stringify({ diagnostics, errors: this.errors }));
  }

  async frame(html, prefix = "") {
    if (prefix) html = html.replace("</head>", () => "<script>" + prefix + "</script></head>");
    await this.send("Page.navigate", { url: "about:blank" });
    const { frameTree } = await this.send("Page.getFrameTree");
    await this.send("Page.setDocumentContent", {
      frameId: frameTree.frame.id,
      html: '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><body style="margin:0"><iframe sandbox="allow-scripts" style="border:0;width:100vw;height:100vh"></iframe>'
    });
    await this.evaluate('document.querySelector("iframe").srcdoc = ' + JSON.stringify(html) + "; true", false);
    for (let i = 0; i < 55; i++) {
      const tree = (await this.send("Page.getFrameTree")).frameTree;
      const child = tree.childFrames?.find(entry => entry.frame.url === "about:srcdoc");
      if (child && this.contexts.has(child.frame.id)) {
        this.childId = child.frame.id;
        return;
      }
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw Error("Sandbox frame failed to load");
  }

  async press(selector, touch = false) {
    const point = await this.evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el || !el.getClientRects().length || el.disabled) throw Error("Unreachable " + ${JSON.stringify(selector)});
      el.scrollIntoView({ block: "nearest" });
      const box = el.getBoundingClientRect();
      const x = box.left + box.width / 2, y = box.top + box.height / 2;
      if (!el.contains(document.elementFromPoint(x, y))) throw Error("Obscured " + ${JSON.stringify(selector)});
      return { x, y };
    })()`);
    if (touch) await this.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ ...point, id: 1 }] });
    else await this.send("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button: "left", clickCount: 1 });
    return () => touch
      ? this.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
      : this.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...point, button: "left", clickCount: 1 });
  }

  async click(selector, touch = false) {
    await (await this.press(selector, touch))();
  }

  async key(name, down, code = name) {
    const virtual = { ArrowUp: 38, ArrowRight: 39, ArrowLeft: 37, ArrowDown: 40 }[name];
    await this.send("Input.dispatchKeyEvent", { type: down ? "keyDown" : "keyUp", key: name, code, windowsVirtualKeyCode: virtual });
  }

  async shot(name) {
    const shot = await this.send("Page.captureScreenshot", { format: "jpeg", quality: 84 });
    fs.writeFileSync(path.join(artifacts, name + ".jpg"), Buffer.from(shot.data, "base64"));
  }

  clean() {
    assert.deepEqual(this.requests, [], "Blocked external requests");
    assert.deepEqual(this.errors, [], "Page errors");
  }

  close() {
    this.browser.child.kill();
    browsers.delete(this.browser);
  }
}

const recordAccess = `
  const iuAudit = { storage: 0, fullscreen: 0 };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, get() {
    iuAudit.storage++;
    throw new DOMException("Sandbox storage blocked", "SecurityError");
  } });
  document.documentElement.requestFullscreen = () => {
    iuAudit.fullscreen++;
    return Promise.reject(new DOMException("Sandbox fullscreen blocked", "TypeError"));
  };
`;

function mockIU(blob = null) {
  return `const events = new Map();
    let stored = ${JSON.stringify(blob)}, rev = 0;
    globalThis.IUArena = {
      storage: {
        getItem(key) { if (key !== "progress.v1") throw Error(key); return stored; },
        setItem(key, value) {
          if (key !== "progress.v1" || typeof value !== "string" || value.length >= 524288) throw Error("Save format");
          setTimeout(() => {
            stored = value;
            for (const handler of events.get("saved") ?? []) handler({ rev: ++rev });
          }, 18);
        }
      },
      on(kind, listener) { const bucket = events.get(kind) ?? []; bucket.push(listener); events.set(kind, bucket); }
    };`;
}

async function checkOriginal(browser) {
  const actual = await browser.page({ offline: false });
  try {
    await actual.send("Page.navigate", { url: pathToFileURL(path.join(root, "index.html")).href });
    await actual.until('typeof scene !== "undefined" && Boolean(scene) && game.mode === "ready"');
    assert.equal(await actual.evaluate('levels.length'), 10);
    await actual.shot("original-1280");
    console.log("Original file launch passed.");
    assert.deepEqual(actual.errors, []);
  } finally { await actual.close(); }

  const isolated = await browser.page();
  try {
    await isolated.frame(original.inlined, recordAccess);
    console.log("Original sandbox frame loaded.");
    await isolated.until('typeof scene !== "undefined" && Boolean(scene) && game.mode === "ready"');
    await isolated.click("#primary");
    const baseline = await isolated.evaluate('({ mode: game.mode, storage: iuAudit.storage, fullscreen: iuAudit.fullscreen, fullscreenEnabled: document.fullscreenEnabled })');
    assert(baseline.mode === "running" && baseline.storage > 0 && (baseline.fullscreen === 1 || !baseline.fullscreenEnabled), JSON.stringify(baseline));
    assert.equal(await isolated.evaluate('typeof globalThis.IUArenaTest'), "undefined");
    isolated.clean();
    console.log("Sandboxed original attempted browser storage, depended on standalone fullscreen, contained forms and external links, and lacked Arena hooks.");
  } finally { await isolated.close(); }
}

async function checkLaunch(browser, html, touch, testProgress) {
  const layout = touch ? { width: 390, height: 844, mobile: true } : { width: 1280, height: 720 };
  const page = await browser.page(layout);
  try {
    await page.frame(html, recordAccess + (testProgress ? mockIU() : ""));
    await page.until('typeof globalThis.IUArenaTest === "object" && IUArenaTest.state() === "L1 ready"');
    const before = await page.evaluate("IUArenaTest.state()");
    await page.click("[data-iu-start]", touch);
    if (!touch) { await page.key("ArrowRight", true); await page.key("ArrowRight", false); }
    await new Promise(resolve => setTimeout(resolve, 700));
    assert.notEqual(await page.evaluate("IUArenaTest.state()"), before);
    assert(await page.evaluate("document.documentElement.scrollWidth <= innerWidth + 5"));
    assert(await page.evaluate('!levelMusic.paused && levelMusic.currentTime > 0 && audio.state === "running"'));
    assert(await page.evaluate("iuAudit.storage === 0 && iuAudit.fullscreen === 0"));

    // Drive through the first checkpoint, then hold steering until the car leaves the road.
    let release;
    if (touch) release = await page.press('.pad-direction [data-control="gas"]', true);
    else await page.key("ArrowUp", true);
    await page.until("game.checkpoint.index > 0", 14000);
    if (touch) await release();
    else await page.key("ArrowUp", false);
    const progress = await page.evaluate("IUArenaTest.progress()");
    let snapshot;
    if (testProgress) {
      assert.match(await page.evaluate("IUArenaTest.save()"), /^saved \d+$/);
      snapshot = await page.evaluate("stored");
      assert.equal(JSON.parse(snapshot).run.index, JSON.parse(progress).index);
    } else assert.equal(await page.evaluate("IUArenaTest.save()"), "temporary");
    await page.shot(touch ? "mobile-driving" : "desktop-driving");

    // Put the car on an unguarded bend so this fixture reaches the existing
    // lava-fall physics without depending on a particular rendering rate.
    const fell = await page.evaluate(`(() => {
      game.x = 2070;
      game.lane = 0;
      game.heading = course.route.sample(game.x).heading;
      game.velocity = 145;
      heldKeys.set("testGas", "gas");
      heldKeys.set("testTurn", "right");
      for (let i = 0; i < 350 && !game.edgeFall; i++) update(step);
      for (let i = 0; i < 100 && game.edgeFall?.burnTime === null; i++) update(step);
      scene.draw(game, view, sceneTime, rumble);
      return Boolean(game.edgeFall && game.edgeFall.burnTime !== null);
    })()`);
    assert(fell, "Lava fall did not reach the burn animation");
    await page.shot(touch ? "mobile-lava" : "desktop-lava");
    const crashed = await page.evaluate(`(() => {
      for (let i = 0; i < 100 && game.mode === "running"; i++) update(step);
      scene.draw(game, view, sceneTime, rumble);
      return game.mode === "crashed";
    })()`);
    assert(crashed, "Lava fall did not reach the crash outcome");
    await page.shot(touch ? "mobile-crash" : "desktop-crash");
    await page.click("#respawn", touch);
    assert(await page.evaluate("game.mode === 'running' && game.checkpoint.index > 0"));
    await page.click("#pause", touch);
    await page.evaluate(`ui["music-choice"].value = "solar-music";
      ui["music-choice"].dispatchEvent(new Event("change", { bubbles: true }))`);
    await page.until('levelMusic.id === "solar-music" && !levelMusic.paused && levelMusic.currentTime > 0');
    await page.click("#shop", touch);
    assert(await page.evaluate('ui["shop-dialog"].open'));
    await page.click("#shop-dialog .dialog-close", touch);
    await page.click("#levels-button", touch);
    assert(await page.evaluate('ui["level-board"].open && ui["level-grid"].children.length === 10'));
    await page.click("#level-board .dialog-close", touch);
    await page.click("#restart", touch);
    assert(await page.evaluate("game.mode === 'running' && game.checkpoint.index === 0"));
    page.clean();
    console.log(`${layout.width}x${layout.height}: offline sandbox launch, input, audio, checkpoint, crash, respawn, menus and replay passed.`);
    return { snapshot, progress };
  } finally { await page.close(); }
}

async function checkProgressAndContent(browser, snapshot, progress) {
  const page = await browser.page();
  try {
    await page.frame(release.inlined, recordAccess + mockIU(snapshot));
    await page.until('typeof IUArenaTest === "object" && Boolean(scene)');
    assert.equal(await page.evaluate("IUArenaTest.progress()"), progress);
    await page.click("[data-iu-start]");
    assert.equal(await page.evaluate("IUArenaTest.progress()"), progress);
    console.log("Local IU simulation: checkpoint saved event confirmed and checkpoint restored before first input and on launch.");
    await page.evaluate("globalThis.requestAnimationFrame = () => 0");

    // Exercise real completion and purchase logic at the finish line of each course.
    // Fast-forward the car to the line to cover all boards and rewards, then let the game finish.
    for (let level = 1; level <= 10; level++) {
      await page.evaluate(`(() => {
        if (!loadLevel(${level - 1})) throw Error("Level rendering failed");
        scene.draw(game, view, 0, 0);
      })()`);
      await page.shot("level-" + level + "-start");
      if (level === 7 || level === 9) {
        await page.evaluate(`(() => {
          start();
          if (course.level === 7) {
            const district = course.city[0];
            game.x = district.x - 500;
            game.cityFloods.set(district.x, 0);
            game.elapsed = 3.7;
          } else {
            game.x = 1150;
          }
          game.heading = course.route.sample(game.x).heading;
          scene.draw(game, view, game.elapsed, 0);
        })()`);
        await page.shot(level === 7 ? "city-collapse" : "cave");
      }
      await page.evaluate(`(() => {
        start();
        game.x = course.finish - 1;
        game.heading = course.route.sample(game.x).heading;
        game.elapsed = 20;
        game.velocity = 150;
        for (let i = 0; i < 10 && game.mode === "running"; i++) update(step);
        if (game.mode !== "finished") throw Error("Finish not reached");
        scene.draw(game, view, 0, 0);
      })()`);
      await page.shot("level-" + level + "-finish");
    }
    assert.equal(await page.evaluate("JSON.parse(readSetting('lava-launch-garage')).points"), 10500);
    await page.click("#shop");
    await page.shot("shop");
    for (const name of ["Glacier Blue", "Ember Gold", "Abyss Violet", "Obsidian Black"]) {
      await page.click('#shop-items button[aria-label^="Buy ' + name + '"]');
    }
    assert.equal(await page.evaluate("JSON.parse(readSetting('lava-launch-garage')).points"), 1700);
    await page.click("#shop-dialog .dialog-close");
    await page.evaluate("start(); game.elapsed = 35; complete(); start(); game.elapsed = 36; complete()");
    assert.equal(await page.evaluate("JSON.parse(readSetting('lava-launch-garage')).points"), 1700);
    await page.evaluate("IUArenaTest.save()");
    const garageSave = await page.evaluate("stored");
    assert.equal(JSON.parse(garageSave).garage.equipped, "obsidian");
    assert.equal(JSON.parse(garageSave).garage.cleared.length, 10);
    await page.click("#camera");
    await page.evaluate("scene.draw(game, view, 0, 0)");
    await page.shot("inspect-purchased-paint");
    await page.click("#camera");
    await page.click("#sky-view");
    await page.evaluate("scene.draw(game, view, 0, 0)");
    await page.shot("sky-credits");
    page.clean();

    const revisit = await browser.page();
    try {
      await revisit.frame(release.inlined, mockIU(garageSave));
      await revisit.until('typeof scene !== "undefined" && Boolean(scene)');
      const garage = await revisit.evaluate("JSON.parse(readSetting('lava-launch-garage'))");
      assert.equal(garage.points, 1700);
      assert.equal(garage.equipped, "obsidian");
      assert.equal(garage.cleared.length, 10);
      revisit.clean();
    } finally { await revisit.close(); }

    const bad = await browser.page();
    try {
      await bad.frame(release.inlined, mockIU(JSON.stringify({
        version: 1, garage: { points: 200000, cleared: [-1, 42], owned: ["obsidian"], equipped: "obsidian" },
        run: { level: 2, index: 9000 }, times: [1e12]
      })));
      await bad.until('typeof IUArenaTest === "object" && IUArenaTest.state() === "L1 ready"');
      assert.equal(await bad.evaluate("JSON.parse(readSetting('lava-launch-garage')).points"), 0);
      assert(await bad.evaluate("readBestTime(course) === Infinity"));
      bad.clean();
    } finally { await bad.close(); }
    console.log("All ten level start and finish screens, all paint purchases, invalid saves, storage reload, and replay reward deduplication passed in the local simulation.");
  } finally { await page.close(); }
}

const browser = { page: options => new Chromium().page(options) };
const cutoff = setTimeout(() => {
  console.error("Full browser suite exceeded 240 seconds");
  for (const instance of browsers) instance.child.kill();
  process.exit(1);
}, 240000);
(async () => {
  await checkOriginal(browser);
  await checkLaunch(browser, release.inlined, false, false);
  const { snapshot, progress } = await checkLaunch(browser, release.inlined, true, true);
  await checkProgressAndContent(browser, snapshot, progress);
  console.log("Offline copy and review screenshots: " + artifacts);
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => {
  clearTimeout(cutoff);
  for (const instance of browsers) instance.child.kill();
});
