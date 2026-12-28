import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { crc32 } from "node:zlib";
import { bundle } from "../scripts/bundle.mjs";
import { archive } from "../scripts/zip.mjs";
import { badge, statusKeys, workload } from "../mods/host-dock/status.js";
import { sampleDemo } from "../preview/demo.js";
import { paint_path } from "./gpui.mjs";
import { sdk } from "./herdr.mjs";

// Read the central directory and follow its offsets, independently checking the
// local headers, complete file contents and lack of unindexed trailing payload.
function unpack(zip) {
  const end = zip.length - 22;
  assert.equal(zip.readUInt32LE(end), 0x06054b50);
  const result = new Map();
  let cursor = zip.readUInt32LE(end + 16);
  assert.equal(cursor + zip.readUInt32LE(end + 12), end);
  let offset = 0;
  while (cursor < end) {
    assert.equal(zip.readUInt32LE(cursor), 0x02014b50);
    assert.equal(zip.readUInt32LE(cursor + 42), offset);
    assert.equal(zip.readUInt32LE(offset), 0x04034b50);
    assert.equal(zip.readUInt16LE(offset + 8), 0);
    assert.deepEqual(zip.subarray(cursor + 6, cursor + 32), zip.subarray(offset + 4, offset + 30));
    const length = zip.readUInt16LE(cursor + 28);
    const name = zip.toString("utf8", cursor + 46, cursor + 46 + length);
    assert.equal(name, zip.toString("utf8", offset + 30, offset + 30 + length));
    assert.ok(!result.has(name));
    const start = offset + 30 + length;
    const size = zip.readUInt32LE(cursor + 24);
    assert.equal(size, zip.readUInt32LE(cursor + 20));
    const data = zip.subarray(start, start + size);
    assert.equal(crc32(data), zip.readUInt32LE(cursor + 16));
    result.set(name, data.toString("utf8"));
    offset = start + size;
    cursor += 46 + length;
  }
  assert.equal(offset, zip.readUInt32LE(end + 16));
  assert.equal(cursor, end);
  assert.equal(result.size, zip.readUInt16LE(end + 10));
  return result;
}

const variants = ["release", "preview"];
const packages = variants.map(variant => {
  const mod = bundle(variant);
  return { ...mod, variant, entries: unpack(archive(mod)) };
});
const [release, preview] = packages;

test("versioned ZIPs are deterministic, self-contained and limited to their runtime allowlists", () => {
  assert.throws(() => bundle("other"));
  for (const mod of packages) {
    const { entries, id, variant, filename } = mod;
    assert.equal(id, variant === "release" ? "host-dock" : "host-dock-dev");
    assert.equal(filename, id + "-v0.1.0.zip");
    const reversed = new Map([...bundle(variant).files].reverse());
    assert.deepEqual(archive(mod), archive({ id, files: reversed }));
    const icons = new Set([
      ...statusKeys.map(key => badge(key).icon), "down", "first", "last", "lock", "logs",
      "next", "previous", "refresh", "server", "switch", "up", "warning",
    ]);
    assert.equal(icons.size, 29);
    const expected = [
      "main.js", "mod.json", "controls.js", "display-metrics.js", "language.js",
      "model.js", "picker.js", "resources.js", "session.js", "status.js", "ui.js",
      ...(variant === "release" ? ["collector.js", "logs.js", "metrics.js", "workloads.js"] : ["demo.js"]),
      ...[...icons].map(name => name + ".svg"),
    ];
    const prefix = "mods/" + id + "/";
    assert.deepEqual([...entries.keys()], expected.sort().map(name => prefix + name));
    const manifest = JSON.parse(entries.get(prefix + "mod.json"));
    assert.equal(manifest.place, "none");
    assert.equal(manifest.palette.length, 1);
    const [item] = manifest.palette;
    assert.equal(item.command, "pane.split");
    assert.deepEqual(item.args, { direction: "right", mod: id });
    if (mod === preview) assert.match(item.title, /DEV.*Offline preview/);
    for (const [path, text] of entries) {
      assert.doesNotMatch(text, /\r/);
      if (mod === release || path.endsWith(".svg")) {
        const source = new URL("../mods/host-dock/" + path.slice(prefix.length), import.meta.url);
        assert.equal(text, readFileSync(source, "utf8").replaceAll("\r\n", "\n"));
      }
      if (mod === release) assert.doesNotMatch(text, /demo|synthetic|preview|fixture|演示|示例|合成|预览/i);
      if (mod === preview) {
        assert.doesNotMatch(text, /mods\/host-dock\/|createCollector|\bexec\b|machines\s*\(|\/proc\/|journalctl|docker\.sock/);
      }
      if (path.endsWith(".svg")) {
        assert.match(text, /^<svg [^>]+>[\s\S]*<\/svg>\s*$/);
        assert.match(text, /<path [^>]*\bd="[^"]+"|<rect [^>]*width="\d+" height="\d+"/);
        assert.doesNotMatch(text, /<image|<script|href=|<text/);
      }
    }
  }
});

// Resolve relative imports against actual ZIP entries only. A development build
// cannot accidentally import a sibling module from the checkout or other ZIP.
const hooks = registerHooks({
  resolve(name, context, next) {
    if (["herdr", "gpui-kit", "gpui-base"].includes(name)) {
      const stub = name === "herdr" ? "./herdr.mjs" : "./gpui.mjs";
      return { shortCircuit: true, url: new URL(stub, import.meta.url).href };
    }
    if (name.startsWith("zip:") || context.parentURL?.startsWith("zip:")) {
      return { shortCircuit: true, url: new URL(name, context.parentURL).href };
    }
    return next(name, context);
  },
  load(url, context, next) {
    if (!url.startsWith("zip:")) return next(url, context);
    const { hostname, pathname } = new URL(url);
    const mod = packages.find(entry => entry.id === hostname);
    const source = mod.entries.get(pathname.slice(1));
    assert.ok(source, "Missing module " + url);
    return { shortCircuit: true, format: "module", source };
  },
});
try {
  for (const mod of packages) {
    const base = "zip://" + mod.id + "/mods/" + mod.id + "/";
    mod.View = (await import(base + "main.js")).default;
    mod.renderDock = (await import(base + "ui.js")).renderDock;
  }
} finally {
  hooks.deregister();
}
globalThis.window = { paint_path };

function flatten(node) {
  return typeof node === "string" ? [node] : [node, ...node.nodes.flatMap(flatten)];
}
const words = view => flatten(view).filter(n => typeof n === "string").join(" ");
const find = (view, id) => flatten(view).find(n => n.attrs?.id === id);
const click = (view, id, cx) => find(view, id).attrs.on_click({}, cx);

function context(checking) {
  Object.assign(sdk, { checking, calls: [], hosts: [{ name: "fixture", layout: "ready" }] });
  const tasks = [], timers = [];
  function schedule(ms, run) {
    const timer = { ms, run, cancel() { this.cancelled = true; } };
    timers.push(timer);
    return timer;
  }
  return {
    timers, tasks, notify() {}, timer: { every: schedule, after: schedule },
    spawn: job => tasks.push(job),
    async flush() { for (const job of tasks.splice(0)) await job(this); },
  };
}

test("both packaged entries render under checking without discovery, commands, tasks or timers", () => {
  for (const mod of packages) {
    const cx = context(true);
    const pane = new mod.View();
    pane.init({}, cx);
    for (const width of [220, 930]) {
      pane.width = width;
      const view = pane.render();
      if (mod === release) {
        assert.match(words(view), /No hosts ready.*Connect a remote Linux host/);
        assert.equal(find(view, "host-0"), undefined);
        assert.equal(pane.session.watch, null);
      } else {
        assert.match(words(view), /DEV · Offline demo.*Atlas.*Synthetic/);
        assert.ok(find(view, "network-plot"));
      }
    }
    pane.close();
    assert.deepEqual(sdk.calls, []);
    assert.deepEqual(cx.tasks, []);
    assert.deepEqual(cx.timers, []);
  }
});

test("packaged release requires an explicit selection, drops state on loss and never falls back", async () => {
  const cx = context(false);
  const pane = new release.View();
  pane.init({}, cx);
  const picker = pane.render();
  assert.deepEqual(sdk.calls, ["machines"]);
  assert.equal(cx.timers.length, 0);
  click(picker, "host-0", cx);
  await cx.flush();
  assert.match(words(pane.render()), /fixture.*Connected/);
  const commands = () => sdk.calls.filter(Array.isArray);
  assert.equal(commands().length, 6);
  assert.ok(commands().every(([name]) => name === "fixture"));
  click(pane.render(), "nic-menu", cx);
  click(pane.render(), "nic-1", cx);
  assert.equal(words(find(pane.render(), "nic-current")), "docker0");
  assert.equal(commands().length, 6);
  assert.deepEqual(cx.tasks, []);
  sdk.hosts = [];
  const lost = pane.render();
  assert.match(words(lost), /Disconnected/);
  assert.equal(find(lost, "network-plot"), undefined);
  sdk.hosts = [{ name: "fixture", layout: "ready" }];
  cx.timers[0].run(cx);
  await cx.flush();
  assert.equal(commands().length, 6);
  click(lost, "change", cx);
  assert.equal(cx.timers[0].cancelled, true);
  assert.match(words(pane.render()), /Choose a host/);
  pane.close();
});

test("packaged preview stays offline across refresh, logs, localization, exit and restart", () => {
  const cx = context(false);
  const pane = new preview.View();
  pane.init({}, cx);
  click(pane.render(), "nic-menu", cx);
  click(pane.render(), "nic-2", cx);
  assert.equal(words(find(pane.render(), "nic-current")), "veth42");
  const initial = pane.session.snapshot().data.cpu;
  cx.timers[0].run(cx);
  assert.notEqual(initial, pane.session.snapshot().data.cpu);
  click(pane.render(), "refresh", cx);
  click(pane.render(), "logs-services-0", cx);
  assert.match(words(pane.render()), /\[Demo\]/);
  click(pane.render(), "language", cx);
  assert.match(words(pane.render()), /开发版 · 离线演示.*演示主机.*\[演示\]/);
  click(pane.render(), "change", cx);
  assert.ok(cx.timers.every(timer => timer.cancelled));
  assert.match(words(pane.render()), /开发版.*打开离线预览/);
  click(pane.render(), "demo", cx);
  assert.match(words(pane.render()), /开发版.*演示主机/);
  pane.close();
  assert.ok(cx.timers.every(timer => timer.cancelled));
  assert.deepEqual(cx.tasks, []);
  assert.deepEqual(sdk.calls, []);
});

test("every rendered SVG resolves within its ZIP, including all 18 status paths", () => {
  for (const mod of packages) {
    const seen = new Set();
    const session = { picker: () => ["fixture"], watch: { pages: {} } };
    function collect(view) {
      for (const { source } of flatten(view).filter(n => n.type === "svg")) {
        assert.ok(mod.entries.has(source), "Missing asset " + source);
        seen.add(source);
      }
    }
    collect(mod.renderDock(session, null, 320));
    const state = sampleDemo(0, Date.now());
    state.data.services = statusKeys.map(key => workload(key, key, key));
    for (const width of [220, 820]) {
      for (let page = 0; page < statusKeys.length / 3; page++) {
        session.watch.pages.services = page;
        collect(mod.renderDock(session, state, width));
      }
    }
    for (const key of statusKeys) assert.ok(seen.has("mods/" + mod.id + "/" + badge(key).icon + ".svg"));
    assert.equal(seen.size, 29);
  }
});
