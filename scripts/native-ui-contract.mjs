import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const html = await readFile(resolve(root, "electron-app", "renderer", "index.html"), "utf8");
const app = await readFile(resolve(root, "electron-app", "renderer", "app.js"), "utf8");
const styles = await readFile(resolve(root, "electron-app", "renderer", "styles.css"), "utf8");
const preload = await readFile(resolve(root, "electron-app", "preload.js"), "utf8");
const main = await readFile(resolve(root, "electron-app", "main.js"), "utf8");

const withoutComments = html.replace(/<!--[\s\S]*?-->/g, "");
assert.doesNotMatch(withoutComments, /id=["']pingBtn["']/, "dead Ping control must not return as a visible native button");
assert.match(styles, /Native desktop shell refinement/, "native renderer shell refinement layer is missing");
assert.match(styles, /grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\)/, "resource surface must keep its responsive grid");
assert.match(styles, /\.text-composer[\s\S]*?transform:\s*none/, "composer must not depend on a fixed horizontal transform");
assert.match(html, /id="pointerFollowToggle"/, "native character pointer-follow control is missing");
assert.match(app, /applyPointerFollowPreference\(event\.target\.checked\)/, "pointer-follow control is not wired");
const buttonTags = [...withoutComments.matchAll(/<button\b[^>]*>/gi)].map((match) => match[0]);
const buttonIds = buttonTags
  .map((tag) => tag.match(/\bid="([^"]+)"/i)?.[1])
  .filter(Boolean);

const delegatedDataAttributes = new Set([
  "log-filter",
  "panel-target",
  "music-action",
  "start-netease-login",
  "copy-netease-login",
  "extension-refresh",
  "music-volume",
]);
const formSubmitIds = new Set(["sendTextBtn"]);
const missingBindings = [];
for (const id of buttonIds) {
  const hasElement = app.includes(`document.getElementById("${id}")`);
  const hasDirectHandler = app.includes(`els.${id}.addEventListener(`);
  const hasOptionalHandler = app.includes(`els.${id}?.addEventListener(`);
  const buttonTag = buttonTags.find((tag) => tag.includes(`id="${id}"`)) || "";
  const delegatedAttribute = buttonTag.match(/\bdata-([a-z-]+)/i)?.[1];
  const hasDelegatedHandler = delegatedAttribute && delegatedDataAttributes.has(delegatedAttribute);
  const isToolTab = buttonTag.includes("data-panel-target=");
  const hasFormHandler = formSubmitIds.has(id) && app.includes("els.textComposer.addEventListener(\"submit\"");
  if ((!hasElement && !isToolTab) || (!hasDirectHandler && !hasOptionalHandler && !hasDelegatedHandler && !isToolTab && !hasFormHandler)) missingBindings.push(id);
}
assert.deepEqual(missingBindings, [], `unbound native buttons: ${missingBindings.join(", ")}`);

for (const attribute of delegatedDataAttributes) {
  assert.match(app, new RegExp(`data-${attribute.replace("-", "\\-")}`), `missing delegated binding for data-${attribute}`);
}

const invokeChannels = [...preload.matchAll(/ipcRenderer\.invoke\("([^"]+)"/g)].map((match) => match[1]);
const missingIpcHandlers = invokeChannels.filter((channel) => !main.includes(`ipcMain.handle("${channel}"`));
assert.deepEqual(missingIpcHandlers, [], `preload channels without main handlers: ${missingIpcHandlers.join(", ")}`);
assert.match(app, /button\.disabled = !actions\.has\(command\)/, "local music controls must not be gated by online login");
assert.match(app, /本机播放控制仍可用/, "music auth copy must distinguish local controls from online login");

for (const method of [...app.matchAll(/window\.desktop(App|Window)\.([A-Za-z0-9_]+)/g)].map((match) => `${match[1]}:${match[2]}`)) {
  const [surface, name] = method.split(":");
  const source = surface === "App" ? preload.match(/contextBridge\.exposeInMainWorld\("desktopApp", \{([\s\S]*?)\n\}\);/)?.[1] : preload.match(/contextBridge\.exposeInMainWorld\("desktopWindow", \{([\s\S]*?)\n\}\);/)?.[1];
  assert.ok(source?.includes(`${name}:`), `renderer calls missing preload method desktop${surface}.${name}`);
}

console.log(JSON.stringify({
  ok: true,
  button_count: buttonIds.length,
  button_ids: buttonIds,
  delegated_data_attributes: [...delegatedDataAttributes],
  ipc_channel_count: invokeChannels.length,
}, null, 2));
