import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { sampleDemo } from "../preview/demo.js";
import {
  bytes, capacity, clock, issuesFirst, percent, readyNames, stale, trend, uptime, usage, usageTrend,
} from "../mods/host-dock/model.js";

test("仅在命令面板注册向右分屏，保留当前终端", () => {
  const manifest = JSON.parse(readFileSync(new URL("../mods/host-dock/mod.json", import.meta.url)));
  assert.equal(manifest.place, "none");
  assert.equal(manifest.palette.length, 1);
  const [entry] = manifest.palette;
  assert.match(entry.title, /^Host Dock · Open in right split$/);
  assert.match(entry.words, /主机坞/);
  assert.match(entry.words, /监控/);
  assert.equal(entry.command, "pane.split");
  assert.deepEqual(entry.args, { direction: "right", mod: "host-dock" });
});

test("仅列出已就绪的非空远端名称，不擅自修剪标识", () => {
  const ready = name => ({ name, layout: "ready" });
  assert.deepEqual(readyNames([
    ready(null), ready(""), ready(" \t"), ready("演示甲"), ready("演示甲"), ready(" beta "),
    { name: "加载", layout: "loading" }, { name: "断开", layout: "unavailable" },
    { ...ready("temporary"), temporary: true }, ready("one\ntwo"), ready("bad\u202ename"),
  ]), ["演示甲"]);
});

test("区分未知、零用量和异常输入，容量及时间有明确单位", () => {
  assert.equal(usage(null), null);
  assert.equal(usage({ used: null, total: null }), null);
  assert.equal(usage({ used: 1, total: 0 }), null);
  assert.equal(usage({ used: 0, total: 8 }), 0);
  assert.equal(usage({ used: 5, total: 8 }), 62.5);
  assert.equal(percent(null), null);
  assert.equal(percent(NaN), null);
  assert.equal(percent(0), 0);
  assert.equal(percent(140), 100);
  assert.equal(bytes(0), "0 B");
  assert.equal(bytes(1536), "1.5 KiB");
  assert.equal(bytes(2 ** 40), "1.0 TiB");
  assert.equal(bytes(null), "—");
  assert.equal(capacity(null), "—");
  assert.equal(capacity({ used: 1, total: 2 ** 30 }), "<0.01 / 1 GiB");
  assert.equal(capacity({ used: 0.92 * 2 ** 30, total: 2 ** 31 }), "0.92 / 2 GiB");
  assert.equal(uptime(null), "—");
  assert.equal(uptime(0), "<1m");
  assert.equal(uptime(7320), "2h 2m");
  assert.equal(uptime(97200), "1d 3h");
  assert.equal(uptime(0, "zh"), "不足 1 分钟");
  assert.equal(uptime(7320, "zh"), "2 小时 2 分");
  assert.equal(uptime(97200, "zh"), "1 天 3 小时");
  assert.equal(clock(new Date(2020, 1, 1, 2, 3, 4).getTime()), "02:03:04");
});

test("以最近成功时间判断过期，保留尚无样本的状态", () => {
  assert.equal(stale(null, 50_000), false);
  assert.equal(stale(0, 29_999), false);
  assert.equal(stale(0, 30_000), true);
  assert.equal(stale(50_000, 1), true);
});

test("收发曲线从底部同向上升，按真实不等距时间绘制，缺失处断开，最多 60 点", () => {
  const { peak, rx, tx, ticks } = trend([
    { at: 0, rx: 0, tx: 10 }, { at: 3000, rx: null, tx: 20 }, { at: 12000, rx: 10, tx: null },
  ]);
  assert.equal(peak, 20);
  assert.equal(rx.length, 2);
  assert.deepEqual(rx[0], [[0, 100]]);
  assert.equal(rx[1][0][1], tx[0][0][1]);
  assert.equal(tx[0][1][0], 25);
  assert.ok(tx[0][1][1] < tx[0][0][1] && tx[0][0][1] < 100);
  assert.deepEqual(ticks, [{ x: 0, at: 0 }, { x: 100, at: 12000 }]);
  assert.deepEqual(trend(null), { peak: 0, step: 1, ticks: [], rx: [], tx: [] });
  assert.equal(trend([{ rx: 0, tx: 0 }]).tx[0][0][1], 100);
  const gap = trend([{ at: 1, rx: 1, tx: 0 }, { at: 30001, rx: 2, tx: 1 }]);
  assert.equal(gap.rx.length, 2);
  assert.equal(gap.tx.length, 2);
  const many = Array.from({ length: 61 }, (_, i) => ({ rx: i ? i : 500, tx: null }));
  assert.equal(trend(many).peak, 60);
  assert.equal(trend(many).rx[0].length, 60);
});

test("迷你趋势只绘制最近连续的有效样本，按时间定位且不跨缺口", () => {
  const samples = [{ at: 50, cpu: 0 }, { at: 150, cpu: 40 }, { at: 450, cpu: 100 }];
  assert.deepEqual(usageTrend(samples, "cpu"), [[0, 100], [25, 60], [100, 0]]);
  assert.deepEqual(usageTrend(samples, "memory"), []);
  assert.deepEqual(usageTrend([...samples, { at: 500, cpu: null }], "cpu"), []);
  assert.deepEqual(usageTrend([...samples, { at: 30000, cpu: 25 }], "cpu"), []);
  samples[1].cpu = null;
  assert.deepEqual(usageTrend(samples, "cpu"), []);
  assert.deepEqual(usageTrend([...samples, { at: 550, cpu: 50 }], "cpu"), [[0, 0], [100, 50]]);
});

test("演示数据独立且可重复，异常优先不会修改原始样本", () => {
  const { data } = sampleDemo(0, 0);
  assert.deepEqual(sampleDemo(0, 0).data, data);
  assert.notEqual(sampleDemo(1, 10_000).data.rx, data.rx);
  assert.deepEqual(data.usageHistory.at(-1), { at: 0, cpu: data.cpu, memory: usage(data.memory) });
  assert.deepEqual(sampleDemo(1, 10_000).data.usageHistory.slice(0, -1), data.usageHistory.slice(1));
  assert.equal(issuesFirst(data.services)[0].issue, true);
  assert.equal(data.services[0].issue, false);
  assert.equal(data.containers.some(c => c.issue), true);
  assert.deepEqual(data.vms.map(v => v.kind), ["VM", "LXC"]);
  assert.equal(usage(data.mounts[1]), null);
});
