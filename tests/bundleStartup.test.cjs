const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

test("classic bundle resolves all modules before app startup", () => {
  const source = fs.readFileSync(path.join(__dirname, "../src/app.bundle.js"), "utf8");
  let loaded = false;
  const context = {
    window: { FlowlineCompatibility: {
      markModuleLoaded() { loaded = true; }, showStartupLoading() {}
    } },
    document: { querySelector: () => ({}) },
    // Leave API reads pending: this checks synchronous module initialization without modifying data.
    fetch: () => new Promise(() => {}),
    console
  };
  assert.doesNotThrow(() => vm.runInNewContext(source, context, { timeout: 1000 }));
  assert.equal(loaded, true);
});

test("canvas wheel scrolls the page and background drag pans the canvas", async () => {
  const source = fs.readFileSync(path.join(__dirname, "../src/app.bundle.js"), "utf8");
  const listen = () => {
    const handlers = new Map();
    return {
      addEventListener(event, handler) {
        if (!handlers.has(event)) handlers.set(event, []);
        handlers.get(event).push(handler);
      },
      fire(event, payload) { handlers.get(event)?.forEach(handler => handler({ type: event, ...payload })); }
    };
  };
  const root = { ...listen(), querySelector: () => null, querySelectorAll: () => [] };
  const document = { ...listen(), querySelector: () => root, createElement: listen, body: { append() {} } };
  const state = { activeView: "workflows", workflows: [], instances: [] };
  const pageScrolls = [];
  let ready;
  let startupFailure;
  const startup = new Promise((resolve, reject) => { ready = resolve; startupFailure = reject; });
  vm.runInNewContext(source, {
    window: {
      FlowlineCompatibility: { markModuleLoaded() {}, showStartupLoading() {}, markStartupComplete: ready, showStartupError: startupFailure },
      scrollBy: options => pageScrolls.push(options.top)
    },
    document, structuredClone, console,
    localStorage: { getItem: () => null },
    fetch: async url => ({
      ok: true, headers: { get: () => "application/json" },
      json: async () => url === "/api/state" ? { state } : { user: { name: "Tester", provider: "local" } }
    })
  });
  await startup;

  const area = {
    scrollLeft: 100, scrollTop: 80, clientLeft: 0, clientTop: 0, clientWidth: 600, clientHeight: 500,
    isConnected: true, getBoundingClientRect: () => ({ left: 0, top: 0 }),
    setPointerCapture() {}, classList: { add() {}, remove() {} }
  };
  const target = { closest: selector => selector === "[data-zoom-area]" ? area : null };
  let prevented = false;
  root.fire("wheel", { target, deltaY: 3, deltaMode: 1, cancelable: true, preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.deepEqual(pageScrolls, [48]);
  assert.equal(area.scrollTop, 80);

  root.fire("pointerdown", { target, pointerId: 1, pointerType: "mouse", button: 0, clientX: 180, clientY: 180 });
  document.fire("pointermove", { pointerId: 1, clientX: 130, clientY: 150 });
  assert.equal(area.scrollLeft, 150);
  assert.equal(area.scrollTop, 110);
  document.fire("pointerup", { pointerId: 1 });
  document.fire("pointermove", { pointerId: 1, clientX: 100, clientY: 100 });
  assert.equal(area.scrollTop, 110);
});
