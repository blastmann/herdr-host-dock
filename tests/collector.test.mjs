import { test } from "node:test";
import assert from "node:assert/strict";
import { createCollector } from "../mods/host-dock/collector.js";
import { usageTrend, USAGE_SAMPLES } from "../mods/host-dock/model.js";

// Pure fixtures only. The "exec" below records argv and returns synthetic output.
const alpha = { name: "alpha", layout: "ready" };
const beta = { name: "beta", layout: "ready" };
const id = "a".repeat(64);
const otherId = "b".repeat(64);
const ok = (stdout, stderr = "") => ({ code: 0, stdout, stderr });
const denied = { code: 1, stdout: "private-output", stderr: "private-error" };
const timeout = () => { throw new Error("timeout: private-error"); };

const core = [
  "uptime 120.25",
  "btime 41",
  "cpu  100 0 50 800 50 0 0 0 30 0",
  "MemTotal:       4096 kB",
  "MemAvailable:   1024 kB",
  "net eth0: 1000 2000 2 1",
  "net eth1: 1200 1300 3 1",
  "mount /mnt/file\\040share",
].join("\n");
const units = [
  "sync@daily.service loaded active running Example",
  "check.service loaded active exited Completed",
  "● alert.service loaded failed failed Failure",
  "queue.service loaded activating auto-restart Retrying",
  "idle.service loaded inactive dead Idle",
].join("\n");
const ps = [
  id + "\tcache\trunning\tUp 2 hours (healthy)",
  otherId + "\tqueue\trunning\tUp 1 day (unhealthy)",
  "c".repeat(64) + "\tjob\texited\tExited (1) 5 hours ago",
  "d".repeat(64) + "\tfinished\texited\tExited (0) 1 minute ago",
].join("\n");
const df = [
  "Filesystem 1024-blocks Used Available Capacity Mounted on",
  "/dev/vda1 2048 1024 1024 50% /",
  "tmpfs 256 128 128 50% /run",
  "fixture/volume 8192 2048 6144 25% /mnt/test volume",
  "/dev/loop1 100 100 0 100% /snap/pkg/1",
].join("\n");
const qm = "  VMID NAME STATUS MEM(MB) BOOTDISK(GB) PID\n   101 iris running 2048 8.00 42\n";
const pct = "VMID Status Lock Name\n201 stopped backup fern\n202 running       moss\n";

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

function fixture() {
  const f = {
    now: 5000, checking: false, machines: [{ name: null, layout: "ready" }, alpha, beta],
    probes: 0, calls: [],
    responses: {
      awk: ok(core), df: ok(df), systemctl: ok(units), ps: ok(ps), qm: ok(qm), pct: ok(pct),
      journalctl: ok("event"), logs: ok("container"),
    },
  };
  f.c = createCollector({
    checking: () => f.checking,
    machines: () => { f.probes++; return f.machines; },
    now: () => f.now,
    exec: async (program, args, options) => {
      const argv = args.slice(4);
      const key = argv[0] === "docker" ? argv[3] : argv[0];
      f.calls.push({ program, args, options, argv, key });
      const response = f.responses[key];
      return typeof response === "function" ? response() : response;
    },
  });
  return f;
}

test("no implicit local choice or probe during checking, loading, missing or invalid machine state", async () => {
  const f = fixture(), c = f.c;
  assert.deepEqual(c.state(), { name: null, ready: false, busy: false, error: null, at: null, data: null, logs: null });
  for (const value of [null, "", " ", "\t", "\nalpha", "alpha ", 1, {}, undefined]) {
    c.select(value);
    await c.refresh();
    assert.equal(c.state().name, null);
  }
  f.checking = true;
  c.select("alpha");
  await c.refresh();
  await c.readLogs("service", "alert.service");
  assert.equal(c.state().ready, false);
  assert.equal(f.probes, 0);
  f.checking = false;
  for (f.machines of [[], null, [beta], [{ ...alpha, temporary: true }],
    [{ ...alpha, layout: "loading" }], [{ ...alpha, layout: "unavailable" }]]) {
    await c.refresh();
    assert.equal(c.state().ready, false);
  }
  assert.equal(f.calls.length, 0);
  f.machines = [alpha];
  c.select("alpha");
  assert.equal(c.state().ready, true);
  assert.equal(f.calls.length, 0);
});

test("argv are isolated, read-only and timed, with a fixed local Docker socket on the selected remote", async () => {
  const { c, calls } = fixture();
  c.select("beta");
  await c.refresh();
  await c.readLogs("service", "sync@daily.service");
  await c.readLogs("container", id);
  assert.deepEqual(calls.map(call => call.key), ["awk", "df", "systemctl", "ps", "qm", "pct", "journalctl", "logs"]);
  for (const { program, args, options, key } of calls) {
    assert.equal(program, "/usr/bin/env");
    assert.deepEqual(args.slice(0, 4), ["-i", "PATH=/usr/sbin:/usr/bin:/sbin:/bin", "LC_ALL=C", "HOME=/nonexistent"]);
    assert.deepEqual(options, { on: "beta", timeout: ["awk", "journalctl", "logs"].includes(key) ? 3000 : 2500 });
  }
  const [awk, disk, service, docker, vm, lxc, journal, logs] = calls.map(call => call.argv);
  assert.equal(awk.length, 2);
  assert.match(awk[1], /"\/proc\/sys\/kernel\/ostype".*"Linux"/);
  for (const name of ["uptime", "stat", "meminfo", "net/dev", "self/mounts"]) {
    assert.ok(awk[1].includes('getline < "/proc/' + name + '"'));
  }
  assert.ok(awk[1].includes('print "net", $1, $2, $10, idx, port'));
  assert.ok(awk[1].includes('dir = "/sys/class/net/" name "/"'));
  assert.ok(awk[1].includes('numberAt(dir "iflink") == idx'));
  assert.ok(awk[1].includes('print "mount", $2'));
  assert.doesNotMatch(awk[1], /system\s*\(|\b(?:exec|sudo|curl|wget)\b|print[^\n]*[>|]/);
  assert.deepEqual(disk, ["df", "-l", "-P", "-k"]);
  assert.deepEqual(service, ["systemctl", "list-units", "--type=service", "--all", "--plain", "--no-pager", "--no-legend", "--full"]);
  const socket = ["docker", "--host", "unix:///var/run/docker.sock"];
  assert.deepEqual(docker, [...socket, "ps", "--all", "--no-trunc", "--format", "{{.ID}}\t{{.Names}}\t{{.State}}\t{{.Status}}"]);
  assert.deepEqual(vm, ["qm", "list"]);
  assert.deepEqual(lxc, ["pct", "list"]);
  assert.deepEqual(journal, ["journalctl", "--no-pager", "--quiet", "--output=cat", "--lines=30", "--unit", "sync@daily.service"]);
  assert.deepEqual(logs, [...socket, "logs", "--tail", "30", "--", id]);
});

test("first snapshot has no fake rates, uses bytes and prioritizes anomalies", async () => {
  const { c } = fixture();
  c.select("alpha");
  await c.refresh();
  const { data, at, error, busy } = c.state();
  assert.equal(at, 5000);
  assert.equal(error, null);
  assert.equal(busy, false);
  assert.equal(data.uptime, 120.25);
  assert.deepEqual([data.cpu, data.rx, data.tx, data.history], [null, null, null, []]);
  assert.deepEqual(data.memory, { total: 4096 * 1024, used: 3072 * 1024 });
  assert.deepEqual(data.disk, { total: 2048 * 1024, used: 1024 * 1024 });
  assert.deepEqual(data.mounts, [
    { name: "/mnt/file share", total: null, used: null },
    { name: "/mnt/test volume", total: 8192 * 1024, used: 2048 * 1024 },
  ]);
  assert.deepEqual(data.services.map(s => [s.name, s.issue]), [
    ["alert", true], ["queue", true], ["sync@daily", false], ["check", false], ["idle", false],
  ]);
  assert.deepEqual(data.containers.map(s => [s.name, s.issue]), [
    ["job", true], ["queue", true], ["cache", false], ["finished", false],
  ]);
  assert.deepEqual(data.vms.map(v => [v.id, v.kind, v.name, v.status]), [
    ["101", "VM", "iris", "running"], ["202", "LXC", "moss", "running"], ["201", "LXC", "fern", "stopped"],
  ]);
});

test("CPU excludes duplicate guest ticks, network sums both directions and resets on discontinuities", async () => {
  const f = fixture(), c = f.c;
  c.select("alpha");
  await c.refresh();
  async function next(output, ms = 2000) {
    f.now += ms;
    f.responses.awk = ok(output);
    await c.refresh();
    return c.state().data;
  }
  const second = core.replace("100 0 50 800 50 0 0 0 30 0", "110 5 55 860 60 5 5 0 40 5")
    .replace("1000 2000", "1400 2400").replace("1200 1300", "1300 1600");
  const data = await next(second);
  assert.equal(data.cpu, 30);
  assert.deepEqual([data.rx, data.tx], [250, 350]);
  assert.deepEqual(data.history, [{ at: 7000, rx: 250, tx: 350 }]);
  const reset = second.replace("1400", "1").replace("1300", "9000");
  assert.deepEqual((await next(reset)).history, [
    { at: 7000, rx: 250, tx: 350 }, { at: 9000, rx: null, tx: null },
  ]);
  assert.equal((await next(reset)).rx, 0);
  assert.equal((await next(reset.replace("eth1", "eth2"))).tx, null);
  assert.equal((await next(second)).rx, null);
  assert.equal((await next(second, 0)).rx, null);
  assert.equal((await next(second, -1000)).rx, null);
  assert.equal((await next(second.replace("120.25", "1.0"))).rx, null);
  assert.equal((await next(second.replace("btime 41", "btime 42"))).rx, null);
  assert.equal((await next(core)).cpu, null);
  for (let i = 1; i <= 65; i++) await next(core.replace("1000 2000", (1000 + i * i) + " 2000"), 1000);
  const history = c.state().data.history;
  assert.equal(history.length, 60);
  assert.deepEqual(history[0], { at: f.now - 59000, rx: 11, tx: 0 });
  assert.deepEqual(history[59], { at: f.now, rx: 129, tx: 0 });
  c.select("alpha");
  assert.equal(c.state().data, null);
  await c.refresh();
  assert.equal(c.state().data.rx, null);
});

test("CPU and memory history uses the selected host's samples even without network counters", async () => {
  const f = fixture(), c = f.c;
  async function take(busy, idle, available) {
    f.now += 1000;
    f.responses.awk = ok(`cpu ${busy} 0 0 ${idle}\nMemTotal: 4096 kB\nMemAvailable: ${available} kB`);
    await c.refresh();
    assert.deepEqual(c.state().data.history, []);
    return c.state().data.usageHistory;
  }
  c.select("alpha");
  assert.deepEqual(await take(10, 90, 3072), [{ at: 6000, cpu: null, memory: 25 }]);
  const second = await take(30, 170, 2048);
  assert.deepEqual(usageTrend(second, "cpu"), []);
  assert.deepEqual(usageTrend(second, "memory"), [[0, 75], [100, 50]]);
  const third = await take(90, 210, 1024);
  assert.deepEqual(usageTrend(third, "cpu"), [[0, 80], [100, 40]]);
  assert.deepEqual(usageTrend(third, "memory"), [[0, 75], [50, 50], [100, 25]]);
  assert.throws(() => { third[0].cpu = 88; }, TypeError);
  for (let i = 1; i <= 40; i++) await take(90 + i, 210 + i, 1024);
  assert.equal(c.state().data.usageHistory.length, USAGE_SAMPLES);
  f.responses.awk = denied;
  await c.refresh();
  assert.deepEqual(await take(180, 300, 2048), [{ at: f.now, cpu: null, memory: 50 }]);
  await take(200, 400, 1024);
  c.select("beta");
  assert.equal(c.state().data, null);
  assert.deepEqual(await take(290, 410, 3072), [{ at: f.now, cpu: null, memory: 25 }]);
  f.machines = [];
  assert.equal(c.state().data, null);
});

test("missing, refused or timed-out optional tools leave core metrics and known shares available", async () => {
  const f = fixture(), c = f.c;
  c.select("alpha");
  const entered = deferred(), pending = deferred();
  Object.assign(f.responses, {
    df: () => { entered.resolve(); return pending.promise; },
    systemctl: timeout, ps: denied, qm: undefined, pct: timeout,
  });
  const refresh = c.refresh();
  await entered.promise;
  assert.equal(c.state().busy, true);
  assert.equal(c.state().data.memory.total, 4194304);
  await c.refresh();
  assert.equal(f.calls.length, 6);
  pending.resolve(Promise.reject(new Error("timeout: private-error")));
  await refresh;
  const { data, busy, error } = c.state();
  assert.equal(busy, false);
  assert.equal(error, null);
  assert.deepEqual([data.disk, data.services, data.containers, data.vms], [null, null, null, null]);
  assert.deepEqual(data.mounts, [{ name: "/mnt/file share", total: null, used: null }]);
  assert.doesNotMatch(JSON.stringify(c.state()), /private/);
});

test("empty lists require a successful command, unknown or inconsistent data degrades to null", async () => {
  const f = fixture(), c = f.c;
  c.select("alpha");
  Object.assign(f.responses, {
    awk: ok("uptime 0\nMemTotal: 1 kB\nMemAvailable: 2 kB\ncpu NaN 5 7 3\nnet lo: 11 12"),
    df: ok("disk 256 128 128 50% /\n"), ps: ok(""), systemctl: ok(" \n"),
    qm: ok("VMID NAME STATUS\n"), pct: ok("VMID Status Lock Name\n"),
  });
  await c.refresh();
  let { data } = c.state();
  assert.deepEqual([data.services, data.containers, data.mounts, data.vms], [[], [], [], []]);
  assert.deepEqual([data.uptime, data.memory, data.cpu, data.rx], [0, null, null, null]);
  Object.assign(f.responses, {
    df: ok("not df"), ps: ok("not docker"), systemctl: ok("not a unit"), qm: denied,
  });
  await c.refresh();
  data = c.state().data;
  assert.deepEqual([data.services, data.containers, data.disk, data.mounts, data.vms], [null, null, null, null, null]);
  f.responses.pct = ok(pct);
  await c.refresh();
  assert.deepEqual(c.state().data.vms.map(row => row.kind), ["LXC", "LXC"]);
});

test("core failure never triggers optional calls and preserves the last good timestamp and data", async () => {
  const f = fixture(), c = f.c;
  c.select("alpha");
  await c.refresh();
  const old = c.state();
  for (const result of [timeout, denied, ok("private-output"), ok(""), { stdout: core }, null]) {
    f.now += 5000;
    const count = f.calls.length;
    f.responses.awk = result;
    await c.refresh();
    assert.equal(f.calls.length, count + 1);
    const { data, at, error, busy } = c.state();
    assert.equal(data, old.data);
    assert.equal(at, old.at);
    assert.equal(busy, false);
    assert.equal(error, "sampleFailed");
    assert.doesNotMatch(JSON.stringify(c.state()), /private/);
  }
  f.responses.awk = ok(core);
  await c.refresh();
  assert.equal(c.state().at, f.now);
  assert.equal(c.state().error, null);
});

test("a stale core response cannot launch follow-up work or overwrite an A → B → A selection", async () => {
  const f = fixture(), c = f.c;
  c.select("alpha");
  const pending = deferred();
  f.responses.awk = pending.promise;
  const stale = c.refresh();
  assert.equal(c.state().busy, true);
  await c.refresh();
  assert.equal(f.calls.length, 1);
  c.select("beta");
  assert.equal(c.state().busy, false);
  c.select("alpha");
  f.responses.awk = ok("uptime 1");
  await c.refresh();
  pending.resolve(ok(core));
  await stale;
  assert.equal(c.state().data.uptime, 1);
  assert.equal(f.calls.length, 7);
});

test("disconnect while optional work is pending clears state and invalidates late completions", async () => {
  const f = fixture(), c = f.c;
  c.select("alpha");
  await c.refresh();
  await c.readLogs("service", "alert.service");
  const entered = deferred(), pending = deferred();
  f.responses.ps = () => { entered.resolve(); return pending.promise; };
  f.now += 2000;
  const stale = c.refresh();
  await entered.promise;
  f.machines = [{ ...alpha, layout: "unavailable" }];
  assert.deepEqual(c.state(), { name: "alpha", ready: false, busy: false, error: null, at: null, data: null, logs: null });
  f.machines = [alpha];
  pending.resolve(ok(ps));
  await stale;
  assert.equal(c.state().data, null);
  assert.equal(c.state().ready, false);
  c.select("alpha");
  await c.refresh();
  assert.equal(c.state().data.rx, null);
  f.checking = true;
  assert.equal(c.state().data, null);
});

test("each exec rechecks readiness and copies have independent histories", async () => {
  const f = fixture(), c = f.c;
  const other = fixture().c;
  c.select("alpha");
  other.select("alpha");
  await other.refresh();
  f.responses.df = () => { f.machines = [beta]; return ok(df); };
  await c.refresh();
  assert.equal(c.state().data, null);
  assert.deepEqual(f.calls.map(call => call.key), ["awk", "df"]);
  assert.equal(other.state().data.uptime, 120.25);
  c.select(null);
  assert.equal(other.state().name, "alpha");
});

test("log targets require strict IDs from the current list, unaffected by view edits", async () => {
  const f = fixture(), c = f.c;
  c.select("alpha");
  await c.readLogs("service", "alert.service");
  assert.equal(f.calls.length, 0);
  const invalid = ["bad;id.service", "--help.service", "bad*.service", "x".repeat(256) + ".service"];
  f.responses.systemctl = ok(units + "\n" + invalid.map(value => value + " loaded active running name").join("\n"));
  await c.refresh();
  const { data } = c.state();
  assert.equal(data.services.length, 5);
  assert.throws(() => data.services.push({ id: "unknown.service" }), TypeError);
  assert.throws(() => { data.containers[0].id = "e".repeat(64); }, TypeError);
  for (const value of [...invalid, "unknown.service", "alert.service\n", id, null, {}, "alert"]) {
    await c.readLogs("service", value);
  }
  for (const value of [id.slice(0, 12), "e".repeat(64), id + ";id", "cache", "alert.service", ""]) {
    await c.readLogs("container", value);
  }
  await c.readLogs("unknown", "alert.service");
  assert.equal(c.state().logs, null);
  assert.equal(f.calls.length, 6);
  c.select("beta");
  await c.readLogs("container", id);
  assert.equal(f.calls.length, 6);
});

test("logs are bounded, strip controls and obvious sensitive content, expire, and never expose failures", async () => {
  const f = fixture(), c = f.c;
  c.select("alpha");
  await c.refresh();
  // Reserved documentation addresses and .invalid domains, all generated here.
  f.responses.journalctl = ok([
    ...Array.from({ length: 40 }, (_, i) => "public event " + i),
    "\x1b[31mred\x1b[0m\0\u202e\x9b0m",
    "\x1b]8;;https://private.invalid/\x07text\x1b]8;;\x07",
    "pass\x1b[30mword=private", "api_key: private", "Authorization: Bearer private",
    '{"access_token":"private"}', "cookie=private", "ssh://private@example.invalid:100",
    "private@example.invalid 192.0.2.10 2001:db8::1", "a ".repeat(180), "x".repeat(8192),
  ].join("\n") + "\n", "private-diagnostic");
  await c.readLogs("service", "alert.service");
  const { lines, error } = c.state().logs;
  assert.equal(error, null);
  assert.equal(lines.length, 30);
  assert.ok(lines.includes("red"));
  assert.ok(lines.includes("text"));
  assert.ok(lines.every(line => line.length <= 240));
  assert.ok(lines.includes("[Sensitive line hidden]"));
  assert.ok(lines.includes("[Long line hidden]"));
  assert.ok(lines.includes("[Link]"));
  assert.doesNotMatch(lines.join(""), /private|192\.0\.2|2001:db8|[\x00-\x1f\x7f-\x9f\u202e]/);
  f.now += 59999;
  assert.ok(c.state().logs);
  f.now++;
  assert.equal(c.state().logs, null);
  f.responses.logs = ok("out\n", "err\n");
  await c.readLogs("container", id);
  assert.deepEqual(c.state().logs.lines, ["out", "err"]);
  for (const response of [denied, timeout]) {
    f.responses.logs = response;
    await c.readLogs("container", id);
    assert.deepEqual(c.state().logs.lines, []);
    assert.equal(c.state().logs.error, "logsUnavailable");
    assert.doesNotMatch(JSON.stringify(c.state()), /private/);
  }
});

test("closing, replacing, switching, removal or disconnect discards any pending logs", async () => {
  for (const action of ["close", "replace", "switch", "remove", "disconnect", "expire"]) {
    const f = fixture(), c = f.c;
    c.select("alpha");
    await c.refresh();
    const pending = deferred();
    f.responses.logs = pending.promise;
    const read = c.readLogs("container", id);
    assert.equal(c.state().logs.busy, true);
    await c.readLogs("container", id);
    assert.equal(f.calls.length, 7);
    if (action === "close") c.clearLogs();
    if (action === "replace") await c.readLogs("service", "alert.service");
    if (action === "switch") c.select("beta");
    if (action === "remove") {
      f.responses.ps = ok("");
      await c.refresh();
    }
    if (action === "disconnect") f.machines = [];
    if (action === "expire") f.now += 61000;
    pending.resolve(ok("late response"));
    await read;
    if (action === "replace") assert.deepEqual(c.state().logs.lines, ["event"]);
    else assert.equal(c.state().logs, null, action);
  }
});

test("sanitization keeps timestamps, hides short credential fields and discards truncated prefixes", async () => {
  const f = fixture(), c = f.c;
  c.select("alpha");
  await c.refresh();
  f.responses.logs = ok([
    "x".repeat(70000) + "private",
    "2026-01-01T08:24:09Z worker initialized",
    "pwd=private", "pass: private", "X-Auth: private", "密码：private",
    "a\u061cb\u2066c\ufeff", "message with IPv6 ::1 or 2001:db8:0:0:0:0:0:1",
  ].join("\n"));
  await c.readLogs("container", id);
  const { lines } = c.state().logs;
  assert.equal(lines[0], "2026-01-01T08:24:09Z worker initialized");
  assert.ok(lines.includes("abc"));
  assert.doesNotMatch(lines.join(""), /private|::1|2001:db8/);
});

// Each tuple is [name, ifindex, device port, RX bytes, TX bytes] in the
// monitored namespace. Reuse the same remote double, clock and refresh path.
function networkFixture() {
  const f = fixture();
  f.c.select("alpha");
  async function take(rows, ms = 1000, header = "uptime 120\nbtime 41") {
    f.now += ms;
    f.responses.awk = rows === null ? denied : ok([header, ...rows.map(([name, idx, port, rx, tx]) =>
      `net ${name}: ${rx} ${tx} ${idx} ${Number(port)}`)].join("\n"));
    await f.c.refresh();
    return f.c.state().data;
  }
  return { f, take };
}

const pair = row => [row.rx, row.tx];
const nic = (data, name) => data.interfaces.find(row => row.name === name);

for (const [title, expected, rows] of [
  ["Docker NAT, bridge and reversed veth", [1000, 200], [
    ["eno1", 2, true, 1000, 200], ["docker0", 3, false, 200, 1000],
    ["veth0", 4, false, 200, 1000], ["lo", 1, false, 6000, 6000],
  ]],
  ["east-west container traffic on a user bridge", [0, 0], [
    ["lan", 2, true, 0, 0], ["br-12abc", 4, false, 900, 900],
    ["vethA", 5, false, 900, 0], ["vethB", 6, false, 0, 900],
  ]],
  ["PVE bridge, guest tap and VLAN over one port", [800, 50], [
    ["enp2s0", 2, true, 800, 50], ["enp2s0.20", 3, false, 750, 40],
    ["vmbr0", 4, false, 750, 40], ["tap101i0", 5, false, 40, 750],
  ]],
  ["bond members under a VLAN and bridge", [1200, 600], [
    ["eno1", 2, true, 400, 500], ["eno2", 3, true, 800, 100],
    ["bond0", 4, false, 1200, 600], ["bond0.4", 5, false, 1000, 500],
    ["br0", 6, false, 1000, 500],
  ]],
  ["two uplinks and VPN with nonstandard names", [540, 720], [
    ["wan", 3, true, 540, 0], ["wlan0", 4, true, 0, 720],
    ["office", 5, false, 500, 660], ["eth0", 9, false, 60, 50],
  ]],
  ["container namespace with only a renamed veth", [null, null], [
    ["eth0", 8, false, 90, 70],
  ]],
  ["loopback only", [null, null], [["lo", 1, false, 40, 30]]],
]) {
  test("network boundary: " + title, async () => {
    const { take } = networkFixture();
    const first = await take(rows.map(([n, i, p]) => [n, i, p, 100, 50]));
    assert.ok(first.interfaces.every(row => row.rx === null && row.tx === null && !row.history.length));
    const data = await take(rows.map(([n, i, p, r, t]) => [n, i, p, 100 + 2 * r, 50 + 2 * t]).reverse(), 2000);
    assert.deepEqual(pair(data), expected);
    assert.equal(nic(data, "lo"), undefined);
    for (const [name, , port, rx, tx] of rows) {
      if (name === "lo") continue;
      const row = nic(data, name);
      assert.equal(row.port, port);
      assert.deepEqual(pair(row), [rx, tx]);
      assert.deepEqual(row.history, [{ at: 8000, rx, tx }]);
    }
  });
}

test("veth churn, resets and ifindex reuse do not interrupt other histories", async () => {
  const { take } = networkFixture();
  const port = n => ["wan", 2, true, n * 120, n * 5];
  const veth = (n, index = 3) => ["side", index, false, n, n];
  await take([port(1)]);
  await take([port(2), veth(8)]);
  const good = await take([port(3), veth(10)]);
  assert.deepEqual(pair(nic(good, "side")), [2, 2]);
  const reset = await take([port(4), veth(1)]);
  assert.deepEqual(nic(reset, "side").history.map(pair), [[2, 2], [null, null]]);
  const replaced = await take([port(5), veth(5000, 9)]);
  assert.deepEqual(nic(replaced, "side").history, []);
  assert.deepEqual(pair(nic(replaced, "side")), [null, null]);
  const removed = await take([port(6)]);
  assert.equal(removed.interfaces.length, 1);
  const back = await take([port(7), veth(7000, 9)]);
  assert.deepEqual(nic(back, "side").history, []);
  assert.deepEqual(back.history.map(pair), Array(6).fill([120, 5]));
  assert.throws(() => { back.interfaces[0].history[0].rx = 1; }, TypeError);
  assert.throws(() => back.interfaces.pop(), TypeError);
});

test("port membership changes, recreation and rollback break the total but spare stable ports", async () => {
  const { take } = networkFixture();
  const a = n => ["a", 2, true, 20 * n, 4 * n];
  const b = (n, i = 3) => ["b", i, true, 10 * n, n];
  await take([a(1)]);
  assert.deepEqual(pair(await take([a(2), b(1)])), [null, null]);
  assert.deepEqual(pair(await take([b(2), a(3)])), [30, 5]);
  assert.deepEqual(pair(await take([a(4), b(1)])), [null, null]);
  assert.deepEqual(pair(await take([a(5), b(20, 6)])), [null, null]);
  const removed = await take([a(6)]);
  assert.deepEqual(pair(removed), [null, null]);
  assert.deepEqual(nic(removed, "a").history.map(pair), Array(5).fill([20, 4]));
  assert.deepEqual(pair(await take([a(7)])), [20, 4]);
});

test("per-interface gaps, rollback, 60-point limit, failed sample and host isolation", async () => {
  const { f, take } = networkFixture();
  const rows = n => [["wan", 2, true, n, n], ["vpn", 3, false, n * 3, n * 4]];
  let data;
  for (let i = 0; i <= 65; i++) data = await take(rows(i));
  assert.equal(nic(data, "vpn").history.length, 60);
  assert.deepEqual(nic(data, "vpn").history[0], { at: f.now - 59000, rx: 3, tx: 4 });
  await take(null);
  for (const sample of [await take(rows(67)), await take(rows(68), 20000),
    await take(rows(69), 1000, "uptime 2\nbtime 50")]) {
    assert.ok(sample.interfaces.every(row => row.history.at(-1).rx === null));
  }
  assert.ok((await take(rows(70), -10)).interfaces.every(row => !row.history.length));
  await take(rows(71));
  f.c.select("beta");
  assert.ok((await take(rows(72))).interfaces.every(row => !row.history.length));
  f.machines = [];
  assert.equal(f.c.state().data, null);
});

test("missing sysfs never implies external and uint64 deltas stay exact above 2^53", async () => {
  const { take } = networkFixture();
  const rows = n => [["eth0", 0, false, 9007199254740992n + n, 18446744073709551614n + n],
    ["bad/name", 9, true, 1, 2], ["..", 7, true, 1, 2], ["bad", 8, true, -1, 5],
    ["over", 4, true, "18446744073709551616", 0]];
  await take(rows(0n));
  const data = await take(rows(1n), 500);
  assert.deepEqual(pair(data), [null, null]);
  assert.deepEqual(data.interfaces.map(pair), [[2, 2]]);
  assert.doesNotThrow(() => JSON.stringify(data));
});

test("loss of device evidence cannot silently change the sum or erase a known interface's rate", async () => {
  const { take } = networkFixture();
  const rows = (n, confirmed) => [["lan", 2, true, n, n], ["wifi", 3, confirmed, 2 * n, 4 * n]];
  await take(rows(1, true));
  assert.deepEqual(pair(await take(rows(2, true))), [3, 5]);
  const changed = await take(rows(3, false));
  assert.deepEqual(pair(changed), [null, null]);
  assert.deepEqual(pair(nic(changed, "wifi")), [2, 4]);
  assert.deepEqual(pair(await take(rows(4, false))), [1, 1]);
  assert.deepEqual(pair(await take(rows(5, true))), [null, null]);
  assert.deepEqual(pair(await take(rows(6, true))), [3, 5]);
});
