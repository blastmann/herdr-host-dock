import assert from "node:assert/strict";
import test from "node:test";
import { DockSession } from "../mods/host-dock/session.js";
import { sampleDemo } from "../preview/demo.js";
import { PreviewSession } from "../preview/session.js";
import { createCollector } from "../mods/host-dock/collector.js";

// Drive UI callbacks explicitly. No clocks, processes or Herdr APIs are needed.
function callbacks(t) {
  const queue = [];
  const schedule = (ms, run) => ({ ms, run, cancel: t.mock.fn() });
  return {
    notify: t.mock.fn(),
    timer: { every: schedule, after: schedule },
    spawn: job => queue.push(job),
    async flush() {
      for (const job of queue.splice(0)) await job(this);
    },
  };
}

test("离线演示、定时刷新、按需日志与过期清理均不依赖主机", t => {
  const cx = callbacks(t);
  let visible = false;
  const session = new PreviewSession({ visible: () => visible, now: () => 1000 });
  session.start(cx);
  const watch = session.watch;
  const initial = session.snapshot();
  assert.equal(watch.interval.ms, 10_000);
  assert.equal(initial.logs, null);
  watch.interval.run(cx);
  assert.equal(session.snapshot(), initial);
  visible = true;
  watch.interval.run(cx);
  assert.notEqual(session.snapshot().data.cpu, initial.data.cpu);

  session.readLogs(watch, "service", "不存在", cx);
  assert.equal(session.snapshot().logs, null);
  session.readLogs(watch, "service", initial.data.services[1].id, cx);
  assert.match(session.snapshot().logs.lines[0], /Demo/);
  const firstExpiry = watch.expiry;
  assert.equal(firstExpiry.ms, 60_000);
  const { at, data } = session.snapshot();
  session.toggleLanguage(cx);
  assert.equal(session.lang, "zh");
  assert.match(session.snapshot().logs.lines[0], /演示/);
  assert.equal(session.snapshot().data.rx, data.rx);
  assert.equal(session.snapshot().at, at);
  assert.equal(watch.expiry, firstExpiry);
  session.toggleLanguage(cx);
  assert.equal(session.lang, "en");
  assert.match(session.snapshot().logs.lines[0], /Demo/);
  session.readLogs(watch, "container", initial.data.containers[0].id, cx);
  firstExpiry.run(cx);
  assert.equal(session.snapshot().logs.kind, "container");
  watch.expiry.run(cx);
  assert.equal(session.snapshot().logs, null);
  session.close();
  watch.interval.run(cx);
  assert.equal(session.snapshot(), null);
  assert.equal(watch.interval.cancel.mock.callCount(), 1);
});

function observe(t) {
  const cx = callbacks(t);
  const state = { ...sampleDemo(0, 0), name: "合成甲" };
  const calls = {
    select: t.mock.fn(), state: t.mock.fn(() => state),
    refresh: t.mock.fn(async () => {}), readLogs: t.mock.fn(async () => {}),
    clearLogs: t.mock.fn(),
  };
  const machines = [{ name: state.name, layout: "ready" }];
  const session = new DockSession({
    machines: () => machines, makeCollector: () => calls, visible: () => true,
  });
  return { cx, session, calls, state, machines };
}

test("无默认选择，点击时复核连接状态，首次选择立即刷新并防止重入", async t => {
  const { cx, session, calls, state, machines } = observe(t);
  assert.equal(session.snapshot(), null);
  assert.deepEqual(session.picker(), [state.name]);
  machines[0].layout = "unavailable";
  session.choose(state.name, cx);
  session.choose("", cx);
  session.choose(null, cx);
  assert.equal(session.watch, null);
  assert.equal(calls.select.mock.callCount(), 0);

  machines[0].layout = "ready";
  session.choose(state.name, cx);
  assert.deepEqual(calls.select.mock.calls[0].arguments, [state.name]);
  session.refresh(session.watch, cx);
  await cx.flush();
  assert.equal(calls.refresh.mock.callCount(), 1);
  state.busy = true;
  session.watch.interval.run(cx);
  await cx.flush();
  assert.equal(calls.refresh.mock.callCount(), 1);
  state.busy = false;
  session.refresh(session.watch, cx);
  await cx.flush();
  assert.equal(calls.refresh.mock.callCount(), 2);
  session.close();
  assert.deepEqual(calls.select.mock.calls.at(-1).arguments, [null]);
});

test("切换或关闭后不再发起已排队的采样和日志读取", async t => {
  const { cx, session, calls, state } = observe(t);
  session.choose(state.name, cx);
  const watch = session.watch;
  session.readLogs(watch, "service", state.data.services[0].id, cx);
  session.reset();
  watch.interval.run(cx);
  await cx.flush();
  assert.equal(calls.readLogs.mock.callCount(), 0);
  assert.equal(calls.refresh.mock.callCount(), 0);
  assert.deepEqual(calls.select.mock.calls.at(-1).arguments, [null]);
  session.close();
  session.choose(state.name, cx);
  assert.equal(session.watch, null);
});

test("在途刷新完成后不会通知或修改新选择的主机", async t => {
  const { cx, session, calls, state, machines } = observe(t);
  let finish;
  calls.refresh.mock.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  session.choose(state.name, cx);
  const pending = cx.flush();
  const next = { ...state, name: "合成乙" };
  machines.push({ name: next.name, layout: "ready" });
  session.makeCollector = () => ({ ...calls, state: () => next });
  session.choose(next.name, cx);
  assert.equal(session.snapshot(), next);
  const count = cx.notify.mock.callCount();
  finish();
  await pending;
  assert.equal(cx.notify.mock.callCount(), count);
  assert.equal(session.snapshot(), next);
  session.close();
});

test("只允许读取当前列表，关闭使排队请求失效，后续采样不自动刷新日志", async t => {
  const { cx, session, calls, state } = observe(t);
  session.choose(state.name, cx);
  const watch = session.watch;
  const id = state.data.containers[0].id;
  session.readLogs(watch, "service", id, cx);
  session.readLogs(watch, "other", id, cx);
  session.readLogs(watch, "container", id, cx);
  session.clearLogs(watch, cx);
  await cx.flush();
  assert.equal(calls.readLogs.mock.callCount(), 0);
  assert.ok(calls.clearLogs.mock.callCount() > 0);
  session.readLogs(watch, "container", id, cx);
  await cx.flush();
  watch.interval.run(cx);
  await cx.flush();
  assert.deepEqual(calls.readLogs.mock.calls.map(c => c.arguments), [["container", id]]);
});

test("渲染前发现断线即丢弃快照和日志，连接恢复仍需用户重新选择", async t => {
  const { cx, session, calls, state } = observe(t);
  session.choose(state.name, cx);
  state.ready = false;
  state.logs = { lines: ["合成行"] };
  assert.deepEqual(session.snapshot(), { name: state.name, ready: false, data: null, logs: null });
  assert.deepEqual(calls.select.mock.calls.at(-1).arguments, [null]);
  state.ready = true;
  session.watch.interval.run(cx);
  await cx.flush();
  assert.equal(session.snapshot().ready, false);
  assert.equal(calls.refresh.mock.callCount(), 0);
  session.choose(state.name, cx);
  await cx.flush();
  assert.equal(calls.refresh.mock.callCount(), 1);
});

test("采集器在日志回调中发现断线后，即使下帧前已重连也必须重新选择", async t => {
  const cx = callbacks(t);
  const machine = { name: "fixture", layout: "ready" };
  const machines = () => [machine];
  const commands = [];
  let finish;
  const exec = async (_, args, options) => {
    assert.equal(options.on, machine.name);
    const cmd = args[4];
    commands.push(cmd);
    if (cmd === "journalctl") return new Promise(resolve => { finish = resolve; });
    const output = { awk: "uptime 42", systemctl: "task.service loaded active running" };
    return { code: 0, stdout: output[cmd] ?? "" };
  };
  const session = new DockSession({
    machines, visible: () => true,
    makeCollector: () => createCollector({ checking: () => false, machines, exec }),
  });
  session.choose(machine.name, cx);
  await cx.flush();
  const watch = session.watch;
  session.readLogs(watch, "service", "task.service", cx);
  const pending = cx.flush();
  machine.layout = "unavailable";
  finish({ code: 0, stdout: "late" });
  await pending;
  machine.layout = "ready";
  assert.deepEqual(session.snapshot(), { name: "fixture", ready: false, data: null, logs: null });
  const count = commands.length;
  watch.interval.run(cx);
  await cx.flush();
  assert.equal(commands.length, count);
  session.choose(machine.name, cx);
  await cx.flush();
  assert.equal(session.snapshot().data.uptime, 42);
  assert.equal(session.snapshot().logs, null);
  session.close();
});

test("网卡选择跟随接口身份，重建、断线或切换主机后回到外部合计", async t => {
  const { cx, session, state } = observe(t);
  session.choose(state.name, cx);
  await cx.flush();
  const watch = session.watch;
  watch.nic = state.data.interfaces[1].id;
  state.data.interfaces.reverse();
  session.snapshot();
  assert.equal(watch.nic, "docker0:3");
  state.data.interfaces[1].id = "docker0:10";
  session.snapshot();
  assert.equal(watch.nic, null);
  watch.nic = "docker0:10";
  watch.nicPage = 0;
  state.ready = false;
  session.snapshot();
  assert.equal(watch.nic, null);
  assert.equal(watch.nicPage, null);
  state.ready = true;
  session.choose(state.name, cx);
  assert.ok(!session.watch.nic);
  session.close();
});
