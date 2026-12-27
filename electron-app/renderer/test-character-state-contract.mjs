import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const rendererRoot = new URL("./", import.meta.url);

async function read(relativePath) {
  return readFile(new URL(relativePath, rendererRoot), "utf8");
}

test("public renderers share the same self-contained voice visualizer", async () => {
  const scene = await read("character-scene.js");
  assert.equal(scene, await read("../renderer-react/public/character-scene.js"));
  assert.doesNotMatch(scene, /vendor\/|GROK_TABLES/);
  const listeners = new Map();
  let nextFrame, track, stopCount = 0;
  const mount = { append() {} };
  const element = () => ({
    ...mount, setAttribute() {}, remove() {}, addEventListener() {},
    getBoundingClientRect() { return {left:300,top:200,width:400,height:400}; }
  });
  const sandbox = {
    window: {
      desktopWindow: { onPointer(cb) { track = cb; return () => {stopCount++}; } },
      addEventListener: (key, fn) => listeners.set(key,fn), dispatchEvent() {}
    },
    document: { getElementById: () => mount, createElement: element, createElementNS: element },
    innerWidth:1000, innerHeight:800, AbortController, performance,
    CustomEvent: class {}, matchMedia: () => ({matches:false}),
    requestAnimationFrame(fn) {nextFrame=fn}, cancelAnimationFrame() {}
  };
  vm.runInNewContext(scene,sandbox);
  const visual = sandbox.window.__whisperaVisual;
  track({x:-500,y:400});
  nextFrame(300);
  assert.ok(visual.getPointerState().x < -.8);
  listeners.get("pointermove")({clientX:950,clientY:400});
  nextFrame(600);
  assert.ok(visual.getPointerState().x > .7);
  for (const action of ["spin","bounce","burst"]) {
    visual.runCharacterAction(action);
    nextFrame(performance.now()+700);
  }
  visual.setPointerFollow(false);
  assert.equal(stopCount,1);
  visual.destroy();
});

test("voice renderer accepts additive visual-state events without replacing voice events", async () => {
  const appSource = await read("app.js");
  assert.match(appSource, /case "visual\.state":\s*projectVisualState\(message\)/);
  assert.match(appSource, /case "vad":/);
  assert.match(appSource, /case "asr\.started":/);
  assert.match(appSource, /case "assistant\.audio\.chunk":/);
});

test("background task UI uses the independent bridge task stream contract", async () => {
  const html = await read("index.html");
  const appSource = await read("app.js");
  const styles = await read("styles.css");
  assert.match(html, /id="backgroundTasks"/);
  assert.match(html, /id="backgroundTaskList"/);
  assert.match(html, /id="taskConnectionState"/);
  assert.match(appSource, /\/v1\/sessions\/\$\{sessionId\}\/tasks/);
  assert.match(appSource, /\/v1\/sessions\/\$\{sessionId\}\/events/);
  assert.match(appSource, /new AbortController\(\)/);
  assert.match(appSource, /data-task-cancel/);
  assert.match(appSource, /\/tasks\/\$\{encodedTaskId\}\/cancel/);
  assert.match(appSource, /task\.snapshot/);
  assert.ok(appSource.includes("task\\.(queued|started|progress|completed|failed|cancelled|interrupted)"));
  assert.match(styles, /\.background-task-list/);
  assert.match(styles, /@media \(max-width: 520px\)/);
});
