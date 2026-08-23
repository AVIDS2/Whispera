import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const rendererRoot = new URL("./", import.meta.url);

async function read(relativePath) {
  return readFile(new URL(relativePath, rendererRoot), "utf8");
}

test("vendored character catalog and production adapter expose the same 39 states", async () => {
  const tableSource = await read("vendor/grok-character/src/tables.js");
  const sandbox = { window: {} };
  vm.runInNewContext(tableSource, sandbox);
  const nativeStates = sandbox.window.GROK_TABLES.GROUPS.flatMap((group) => group.states);

  assert.equal(nativeStates.length, 39);
  assert.equal(new Set(nativeStates).size, 39);

  const adapterSource = await read("character-scene.js");
  for (const state of nativeStates) {
    const property = state.includes("-")
      ? `[\"']${state.replace("-", "\\-")}[\"']`
      : `\\b${state}`;
    assert.match(adapterSource, new RegExp(`${property}\\s*:`), `missing adapter state: ${state}`);
  }
});

test("production adapter exposes every native one-shot action", async () => {
  const adapterSource = await read("character-scene.js");
  assert.match(adapterSource, /spinOnce\(\)/);
  assert.match(adapterSource, /bounceOnce\(\)/);
  assert.match(adapterSource, /burstOnce\(\)/);
});

test("voice renderer accepts additive visual-state events without replacing voice events", async () => {
  const appSource = await read("app.js");
  assert.match(appSource, /case "visual\.state":\s*projectVisualState\(message\)/);
  assert.match(appSource, /case "vad":/);
  assert.match(appSource, /case "asr\.started":/);
  assert.match(appSource, /case "assistant\.audio\.chunk":/);
});

test("cosmic character skin stays an additive visual layer", async () => {
  const adapterSource = await read("character-scene.js");
  assert.match(adapterSource, /createCosmicBodyVisual/);
  assert.match(adapterSource, /linearGradient/);
  assert.match(adapterSource, /radialGradient/);
  assert.match(adapterSource, /sparkles/);
  assert.doesNotMatch(adapterSource, /cloudWisps|ribbonPaths|stroke-dasharray|stroke-dashoffset/);
  assert.match(adapterSource, /cloudGradients\.forEach/);
  assert.match(adapterSource, /flare\.setAttribute\("transform"/);
  assert.match(adapterSource, /cosmicBodyVisual\?\.destroy\(\)/);
  assert.match(adapterSource, /requestAnimationFrame\(animate\)/);
});

test("native character gaze follows the pointer without adding a voice-path handler", async () => {
  const adapterSource = await read("character-scene.js");
  assert.match(adapterSource, /followPointer:\s*true/);
  assert.match(adapterSource, /character\.setGazeTarget\(\{[\s\S]*centerX \+ \(event\.clientX - centerX\) \* 1\.85/);
  assert.match(adapterSource, /window\.addEventListener\("mousemove", handleGazePointerMove, \{ passive: true, capture: true \}\)/);
  assert.match(adapterSource, /stage\.addEventListener\("pointerdown"/);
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
