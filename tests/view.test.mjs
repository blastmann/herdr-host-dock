import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { paint_path } from "./gpui.mjs";
import { PreviewSession } from "../preview/session.js";
import { sampleDemo } from "../preview/demo.js";
import { clock } from "../mods/host-dock/model.js";
import { badge, statusKeys, workload } from "../mods/host-dock/status.js";

const hooks = registerHooks({
  resolve(name, context, next) {
    if (name === "gpui-kit" || name === "gpui-base") {
      return { shortCircuit: true, url: new URL("./gpui.mjs", import.meta.url).href };
    }
    return next(name, context);
  },
});
const { renderDock } = await import("../mods/host-dock/ui.js");
const { cardLayout } = await import("../mods/host-dock/picker.js");
const { ink } = await import("../mods/host-dock/controls.js");
hooks.deregister();
globalThis.window = { paint_path };

const long = "synthetic-".repeat(24);
const cx = { notify() {}, timer: { every() { return { cancel() {} }; }, after() { return { cancel() {} }; } } };
function flatten(node) {
  return typeof node === "string" ? [node] : [node, ...node.nodes.flatMap(flatten)];
}
const find = (view, id) => flatten(view).find(n => n.attrs?.id === id);
const words = view => flatten(view).filter(n => typeof n === "string").join(" ");
const click = (view, id) => find(view, id).attrs.on_click({}, cx);
function demo() {
  const session = new PreviewSession({ visible: () => true, now: () => 1_000_000 });
  session.start(cx);
  return session;
}

test("bounded host cards, long names and a connection-only empty state in both languages", () => {
  const names = [long, "Fixture A", "Fixture B", "Fixture C"];
  const picks = [];
  const session = { picker: () => names, choose: name => picks.push(name) };
  for (const [width, expected] of [[180, 1], [320, 1], [520, 2], [700, 2], [900, 3], [2400, 3]]) {
    const view = renderDock(session, null, width);
    const { card, columns, available } = cardLayout(width);
    assert.equal(columns, expected);
    assert.ok(columns * card + (columns - 1) * 10 <= available);
    assert.ok(card <= 294);
    const first = find(view, "host-0");
    assert.equal(first.attrs.w, card);
    assert.equal(first.attrs.tooltip, long);
    assert.ok(flatten(first).some(n => n.attrs?.truncate && n.nodes.includes(long)));
    assert.ok(flatten(first).some(n => n.type === "svg" && n.source.endsWith("/server.svg")));
    assert.match(words(first), /Ready/);
    assert.doesNotMatch(words(view), /[\u4e00-\u9fff]/);
    click(view, "host-0");
    assert.equal(picks.pop(), long);
  }
  const empty = renderDock({ ...session, picker: () => [] }, null, 320);
  assert.match(words(empty), /No hosts ready.*Connect a remote Linux host in Herdr/);
  const zh = renderDock({ ...session, picker: () => [], lang: "zh" }, null, 320);
  assert.match(words(zh), /暂无就绪主机.*连接 Linux 远端/);
  for (const view of [empty, zh]) {
    assert.equal(find(view, "demo"), undefined);
    assert.deepEqual(flatten(view).filter(n => n.attrs?.on_click).map(n => n.attrs.id), ["reload", "language"]);
  }
  assert.deepEqual(picks, []);
});

test("both layouts render localized synthetic snapshots, packaged glyphs, safe logs and switch controls", () => {
  const session = demo();
  const view = width => renderDock(session, session.snapshot(), width);
  const narrow = view(220);
  assert.ok(find(narrow, "host").attrs.truncate);
  assert.equal(find(narrow, "state-services-0").attrs.tooltip, "Failed");
  assert.match(words(narrow), /Docker.*System services.*PVE.*Mounts/);
  click(narrow, "logs-services-0");
  const wide = view(940);
  assert.match(words(wide), /System services.*\[Demo\].*Docker/);
  assert.doesNotMatch(words(wide), /[\u4e00-\u9fff]/);
  assert.ok(flatten(wide).some(n => n.attrs?.flex_row && n.nodes.length === 5));
  assert.ok(flatten(wide).some(n => n.type === "row" && n.nodes.length === 2 &&
    words(n.nodes[0]).includes("System services") && words(n.nodes[1]).includes("Docker")));
  for (const n of [...flatten(narrow), ...flatten(wide)].filter(n => n.type === "svg")) {
    assert.match(n.source, /^mods\/host-dock\/[a-z]+\.svg$/);
    assert.match(readFileSync(new URL("../" + n.source, import.meta.url), "utf8"), /^<svg/);
  }
  click(wide, "language");
  const chinese = view(340);
  assert.match(words(chinese), /演示主机.*只读.*网络速率.*日志.*系统服务.*\[演示\]/);
  click(chinese, "close-logs");
  assert.equal(session.snapshot().logs, null);
  click(view(320), "change");
  assert.equal(session.snapshot(), null);
});

function luminance(hex) {
  assert.match(hex, /^#[0-9a-f]{6}$/i);
  const [r, g, b] = hex.slice(1).match(/../g).map(v => parseInt(v, 16) / 255)
    .map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return r * 0.2126 + g * 0.7152 + b * 0.0722;
}

test("compact rows apply 18 distinct visible SVG tints and preserve the full localized status", () => {
  const session = demo(), state = session.snapshot();
  const colors = new Set();
  for (const key of statusKeys) {
    state.data.services = [workload("a", "a", key)];
    const row = find(renderDock(session, state, 220), "state-services-0");
    const svg = row.nodes[0];
    assert.equal(svg.source, `mods/host-dock/${badge(key).icon}.svg`);
    assert.equal(row.attrs.tooltip, badge(key).label);
    const color = svg.attrs.text_color;
    assert.equal(color, row.attrs.text_color);
    colors.add(color.toLowerCase());
    for (const bg of [ink.base, ink.panel]) {
      assert.ok((luminance(color) + 0.05) / (luminance(bg) + 0.05) >= 4.5, key);
    }
    const wide = find(renderDock({ ...session, lang: "zh" }, state, 820), "state-services-0");
    assert.equal(words(wide), badge(key, "zh").label);
    assert.equal(wide.nodes[0].attrs.text_color, color);
  }
  assert.equal(colors.size, 18);
});

test("wide meters pair large readings with sampled paths and a proportional disk strip, narrow keeps three bars", () => {
  const session = demo(), state = session.snapshot();
  const bars = view => flatten(view).filter(n => n.attrs?.bg === ink.track && n.attrs.h === 7);
  const wide = renderDock(session, state, 680);
  const large = flatten(wide).filter(n => n.attrs?.text_size === 26);
  assert.deepEqual(large.map(words), ["18%", "46%", "62%"]);
  for (const [key, color] of [["cpu", ink.mint], ["memory", ink.violet]]) {
    const chart = find(wide, key + "-trend");
    const [fill, line] = chart.nodes;
    assert.equal(fill.color, color + "28");
    assert.equal(line.color, color);
    assert.equal(line.path.points.length, state.data.usageHistory.length);
    assert.equal(line.path.points.at(-1)[1], (100 - state.data.usageHistory.at(-1)[key]).toFixed(3) + "%");
  }
  const cells = find(wide, "disk-segments").nodes;
  assert.equal(cells.length, 16);
  assert.equal(cells.reduce((sum, cell) => sum + (parseFloat(cell.nodes[0]?.attrs.w) || 0), 0), 62 * cells.length);
  const narrow = renderDock(session, state, 320);
  assert.equal(bars(narrow).length, 3);
  for (const id of ["cpu-trend", "memory-trend", "disk-segments"]) assert.equal(find(narrow, id), undefined);
  state.data.usageHistory = state.data.usageHistory.slice(-1);
  const first = renderDock(session, state, 960);
  assert.equal(bars(first).length, 2);
  assert.equal(find(first, "cpu-trend"), undefined);
  assert.equal(find(first, "memory-trend"), undefined);
});

test("chart paths have native alpha fills to the bottom, no bridge over a missing sample", () => {
  const session = demo();
  const state = session.snapshot();
  state.data.history[25].rx = null;
  const view = renderDock(session, state, 960);
  const paths = flatten(find(view, "network-plot")).filter(n => n.type === "path");
  const fills = paths.filter(n => n.path.type === "fill");
  assert.equal(fills.length, 3);
  assert.equal(new Set(fills.map(n => n.color)).size, 2);
  for (const { attrs, path, color } of fills) {
    assert.equal(attrs.opacity, undefined);
    assert.match(color, /^#[A-F0-9]{6}28$/);
    assert.ok(path.closed);
    assert.equal(path.points[0][1], "100%");
    assert.equal(path.points.at(-1)[1], "100%");
    assert.ok(path.points.slice(1, -1).every(([, y]) => parseFloat(y) < 100));
  }
  assert.equal(paths.filter(n => n.path.width === 2).length, 3);
  assert.ok(paths.some(n => n.path.dashes));
  assert.ok(words(view).includes(clock(state.at)));
  assert.ok(words(view).includes(clock(state.data.history[0].at)));
  assert.match(words(view), /MiB\/s/);
});

test("large lists sort before paging, maintain independent controls and follow an open log", () => {
  const session = demo();
  const state = session.snapshot();
  state.data.services = [
    ...Array.from({ length: 450 }, (_, i) => workload(String(i), "service-" + i, "inactive")),
    workload("x", "pending", "starting"), workload("y", long, "running"), workload("z", "broken", "failed"),
  ];
  const view = () => renderDock(session, state, 320);
  const first = view();
  assert.equal(words(find(first, "services-0")), "broken");
  assert.equal(find(first, "services-1").attrs.tooltip, long);
  assert.ok(find(first, "services-1").attrs.truncate);
  assert.equal(words(find(first, "services-2")), "pending");
  assert.equal(find(first, "services-3"), undefined);
  assert.ok(find(first, "containers-0") && find(first, "vms-0") && find(first, "mounts-0"));
  click(first, "next-services");
  const next = view();
  assert.match(words(next), /2 \/ 151/);
  click(next, "logs-services-1");
  const selected = state.logs.id;
  state.data.services.find(row => row.id === selected).status = "running";
  assert.ok(find(view(), "log-scroll"));
  click(view(), "last-services");
  assert.equal(state.logs, null);
  assert.match(words(view()), /151 \/ 151/);
  click(view(), "first-services");
  assert.equal(session.watch.pages.services, 0);
  assert.equal(session.watch.pages.containers, undefined);
});

test("the default error, unavailable, stale and disconnected branches are English", () => {
  const session = { watch: { pages: {} } };
  const state = sampleDemo(0, 0);
  state.name = long;
  state.error = "sampleFailed";
  state.data.vms = null;
  state.data.mounts = [];
  state.logs = { id: state.data.services[0].id, kind: "service", error: "logsUnavailable", lines: [] };
  const copy = () => words(renderDock(session, state, 370));
  assert.match(copy(), /Stale.*Sampling failed.*Logs unavailable.*Unavailable.*No entries/);
  assert.doesNotMatch(copy(), /[\u4e00-\u9fff]/);
  session.lang = "zh";
  assert.match(copy(), /数据过期.*采样失败.*日志不可用/);
  session.lang = "en";
  state.data = null;
  state.ready = false;
  assert.match(copy(), /Disconnected/);
});

test("NIC selection changes both readings and actual chart paths, keeps gaps and survives refresh", () => {
  const session = demo();
  const view = (width = 930) => renderDock(session, session.snapshot(), width);
  const initial = view();
  assert.equal(words(find(initial, "nic-current")), "External · eno1");
  const bridge = session.snapshot().data.interfaces[1];
  bridge.rx = 24;
  bridge.tx = 6;
  bridge.history = [1, 2, null, 3, 4].map((n, i) => ({
    at: 960000 + i * 10000, rx: n && n * 6, tx: n && n * 1.5,
  }));
  click(initial, "nic-menu");
  assert.match(find(view(), "nic-0").attrs.tooltip, /Included in external/);
  assert.match(words(find(view(), "nic-1")), /docker0.*24 B\/s.*6 B\/s/);
  click(view(), "nic-1");
  const selected = view();
  assert.equal(words(find(selected, "nic-current")), "docker0");
  assert.match(words(find(selected, "down")), /Receive.*24 B\/s/);
  assert.match(words(find(selected, "up")), /Send.*6 B\/s/);
  const lines = flatten(find(selected, "network-plot")).filter(n => n.path?.width === 2);
  assert.deepEqual(lines.map(n => n.color), [ink.mint, ink.mint, ink.violet, ink.violet]);
  assert.deepEqual(lines.map(n => n.path.points.at(-1)), [
    ["25.000%", "60.000%"], ["100.000%", "20.000%"],
    ["25.000%", "90.000%"], ["100.000%", "80.000%"],
  ]);
  click(selected, "refresh");
  click(view(), "language");
  assert.equal(words(find(view(220), "nic-current")), "docker0");
  click(view(220), "nic-menu");
  assert.match(words(find(view(220), "nic-external")), /外部合计/);
  click(view(220), "nic-external");
  assert.equal(words(find(view(220), "nic-current")), "外部合计 · eno1");
});

test("NIC menu stays bounded, missing ports still permit inspection, old callbacks are inert", () => {
  const session = demo(), data = session.snapshot().data;
  const view = () => renderDock(session, session.snapshot(), 220);
  data.interfaces = Array.from({ length: 101 }, (_, i) =>
    ({ ...data.interfaces[1], id: "ve" + i + ":" + i, name: "ve" + i }));
  data.rx = data.tx = null;
  assert.match(words(view()), /No confirmed device ports/);
  assert.equal(find(view(), "network-plot"), undefined);
  click(view(), "nic-menu");
  assert.equal(find(view(), "nic-4"), undefined);
  click(view(), "nic-next");
  const page = view();
  assert.match(words(page), /2 \/ 26/);
  click(page, "nic-1");
  assert.equal(words(find(view(), "nic-current")), "ve5");
  assert.ok(find(view(), "network-plot"));
  click(view(), "nic-menu");
  assert.equal(words(find(view(), "nic-1")), "ve5");
  click(view(), "nic-prev");
  assert.equal(words(find(view(), "nic-0")), "ve0");
  session.reset();
  session.start(cx);
  click(page, "nic-3");
  assert.equal(words(find(view(), "nic-current")), "External · eno1");
  session.snapshot().data.interfaces = [];
  assert.match(words(view()), /No network counters/);
  assert.equal(find(view(), "nic-menu"), undefined);
});
