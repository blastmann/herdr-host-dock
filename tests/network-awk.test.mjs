import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { proc, parseProc } from "../mods/host-dock/metrics.js";

// Exercise the fixed program with local synthetic files only. Keep the
// Node-only suite usable on development machines without awk.
test("awk identifies device ports, ignores loopback and never emits private sysfs contents", t => {
  const root = mkdtempSync(join(tmpdir(), "host-dock-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  function write(path, value) {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, String(value) + "\n");
  }
  write("proc/sys/kernel/ostype", "Linux");
  write("proc/uptime", "123.50 200");
  write("proc/stat", "btime 123");
  write("proc/meminfo", "MemTotal: 128 kB\nMemAvailable: 32 kB");
  write("proc/self/mounts", "private /share nfs defaults 0 0");
  const rows = ["Inter-| Receive | Transmit", " face |bytes packets"];
  function add(name, idx, link, device, type = 1) {
    rows.push(`  ${name}:9007199254740993 1 0 0 0 0 0 0  345 1 0 0 0 0 0 0`);
    if (!idx) return;
    const dir = "sys/class/net/" + name;
    write(dir + "/type", type);
    write(dir + "/ifindex", idx);
    write(dir + "/iflink", link);
    if (device) write(dir + "/device/uevent", "DRIVER=private");
  }
  add("lo");
  add("local", 1, 1, false, 772);
  add("lan", 2, 2, true);
  add("enp2s0", 3, 3, true);
  add("bond0", 4, 4, false);
  add("bond0.10", 5, 4, true);
  add("docker0", 6, 6, false);
  add("veth123", 7, 83, false);
  add("eth0", 8, 8, false);
  add("missing");
  add("../invalid");
  add("..");
  write("proc/net/dev", rows.join("\n"));
  const script = proc[1].replaceAll('"/proc/', '"proc/').replaceAll('"/sys/', '"sys/');
  assert.doesNotMatch(script, /"\/(proc|sys)\//);
  const result = spawnSync(proc[0], [script], { cwd: root, encoding: "utf8", timeout: 3000 });
  if (result.error?.code === "ENOENT") return t.skip("awk unavailable");
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stdout, /private|DRIVER|invalid|\.\.:/);
  const { net, memory, shares } = parseProc(result.stdout);
  assert.deepEqual([...net.keys()], ["lan", "enp2s0", "bond0", "bond0.10", "docker0", "veth123", "eth0", "missing"]);
  assert.deepEqual([...net.values()].filter(n => n.port).map(n => n.id), ["lan:2", "enp2s0:3"]);
  assert.equal(net.get("lan").rx, 9007199254740993n);
  assert.equal(net.get("missing").tx, 345n);
  assert.equal(net.get("missing").id, "missing:0");
  assert.equal(memory.used, 96 * 1024);
  assert.ok(shares.has("/share"));
});
