import { SAMPLE_MS, USAGE_SAMPLES, usage } from "./model.js";

// Fixed program, no shell. Only a validated single path component comes
// from procfs. Never emit device metadata, mount sources or options.
export const proc = ["awk", `
function numberAt(path,    v, ok) {
  ok = (getline v < path)
  close(path)
  return (ok == 1 && v ~ /^[0-9]+$/) ? v : 0
}
function hasDevice(path,    ignored, ok) {
  ok = (getline ignored < path)
  close(path)
  return (ok >= 0)
}
BEGIN {
  if ((getline < "/proc/sys/kernel/ostype") != 1 || $1 != "Linux") exit 1
  if ((getline < "/proc/uptime") == 1) print "uptime", $1
  while ((getline < "/proc/stat") > 0)
    if ($1 == "cpu" || $1 == "btime") print
  while ((getline < "/proc/meminfo") > 0)
    if ($1 == "MemTotal:" || $1 == "MemAvailable:") print
  while ((getline < "/proc/net/dev") > 0) {
    sub(/:/, ": ")
    if (NF < 17 || $1 !~ /^[a-zA-Z0-9_.@+-]+:$/ || length($1) > 16) continue
    name = substr($1, 1, length($1)-1)
    if (name == "lo" || name == "." || name == "..") continue
    dir = "/sys/class/net/" name "/"
    if (numberAt(dir "type") == 772) continue
    idx = numberAt(dir "ifindex")
    port = (idx > 0 && numberAt(dir "iflink") == idx && hasDevice(dir "device/uevent"))
    print "net", $1, $2, $10, idx, port
  }
  while ((getline < "/proc/self/mounts") > 0)
    if ($3 ~ /^(nfs|nfs4|cifs|smb3|ceph|fuse[.]sshfs|fuse[.]glusterfs|davfs|9p)$/)
      print "mount", $2
}
`];

export const diskUsage = ["df", "-l", "-P", "-k"];

function counter(value) {
  return /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : null;
}

// Linux byte totals are unsigned 64-bit integers. Only convert deltas to
// floating point. BigInts stay in the collector, never in view snapshots.
function netBytes(value) {
  if (!/^[0-9]{1,20}$/.test(value)) return null;
  const n = BigInt(value);
  return n <= 18446744073709551615n ? n : null;
}

function bytes(value) {
  const kib = counter(value);
  return kib !== null && Number.isSafeInteger(kib * 1024) ? kib * 1024 : null;
}

function mountName(path) {
  if (!path?.startsWith("/") || path.length > 1024) return null;
  if (/[\x00-\x1f\x7f-\x9f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/.test(path)) return null;
  return path.replace(/\\040/g, " ").replace(/\\134/g, "\\");
}

export function parseProc(output) {
  let uptime = null, boot = null, cpu = null, total = null, available = null;
  const net = new Map();
  const shares = new Set();
  for (const line of output.split("\n")) {
    const [field, value, ...rest] = line.trim().split(/\s+/);
    if (field === "uptime" && /^\d+(\.\d+)?$/.test(value) && Number.isFinite(Number(value))) {
      uptime = Number(value);
    } else if (field === "btime") {
      boot = counter(value);
    } else if (field === "cpu") {
      // The last two fields, guest and guest_nice, are already part of user and nice.
      const ticks = [value, ...rest].slice(0, 8).map(counter);
      if (ticks.length >= 4 && !ticks.includes(null)) cpu = ticks;
    } else if (field === "MemTotal:" && rest[0] === "kB") {
      total = bytes(value);
    } else if (field === "MemAvailable:" && rest[0] === "kB") {
      available = bytes(value);
    } else if (field === "net" && /^[a-zA-Z0-9_.@+-]{1,15}:$/.test(value)) {
      const name = value.slice(0, -1);
      if (name === "lo" || name === "." || name === "..") continue;
      const rx = netBytes(rest[0]), tx = netBytes(rest[1]);
      if (rx === null || tx === null) continue;
      const index = counter(rest[2]) ?? 0;
      const port = index > 0 && rest.length === 4 && rest[3] === "1";
      net.set(name, { name, id: `${name}:${index}`, port, rx, tx });
    } else if (field === "mount") {
      const name = mountName(value);
      if (name && name !== "/") shares.add(name);
    }
  }
  const memory = total > 0 && available !== null && available <= total
    ? { used: total - available, total } : null;
  if (uptime === null && !cpu && !memory && !net.size) return null;
  return { uptime, boot, cpu, memory, net, shares };
}

function cpuLoad(ticks, previous) {
  if (!ticks || ticks.length !== previous?.length) return null;
  const delta = ticks.map((tick, i) => tick - previous[i]);
  if (delta.some(n => n < 0)) return null;
  const sum = delta.reduce((a, b) => a + b, 0);
  const idle = delta[3] + (delta[4] ?? 0);
  return sum ? 100 * (sum - idle) / sum : null;
}

function series(at, rate, history = []) {
  const point = { at, rx: rate?.rx ?? null, tx: rate?.tx ?? null };
  const past = history.length && history[history.length - 1].at < at ? history.slice(-59) : [];
  return { rx: point.rx, tx: point.tx, history: rate || past.length ? [...past, point] : [] };
}

// The host boundary is the set of confirmed device ports. Never combine a
// logical interface with the device carrying its packets. Check membership
// independently of the other interfaces, which may churn on every refresh.
function network({ net, at }, previous, last) {
  const histories = new Map(last?.interfaces?.map(row => [row.id, row.history]));
  const interfaces = [];
  const seconds = previous && (at - previous.at) / 1000;
  const ports = new Set();
  for (const old of previous?.net.values() ?? []) {
    if (old.port) ports.add(old.id);
  }
  let complete = ports.size > 0;
  let rx = 0n, tx = 0n;
  for (const row of net.values()) {
    const { name, id, port } = row;
    const old = previous?.net.get(name);
    const valid = old?.id === id && row.rx >= old.rx && row.tx >= old.tx;
    const down = valid ? row.rx - old.rx : null;
    const up = valid ? row.tx - old.tx : null;
    const rate = valid ? { rx: Number(down) / seconds, tx: Number(up) / seconds } : null;
    interfaces.push({ name, id, port, ...series(at, rate, histories.get(id)) });
    if (!port) continue;
    if (!valid || !ports.delete(id)) complete = false;
    else {
      rx += down;
      tx += up;
    }
  }
  interfaces.sort((a, b) => Number(b.port) - Number(a.port)
    || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  // Any unmatched old port disappeared. Leave a gap instead of a partial sum.
  const external = complete && !ports.size ? { rx: Number(rx) / seconds, tx: Number(tx) / seconds } : null;
  return { interfaces, ...series(at, external, last?.history) };
}

export function sample(current, previous, last) {
  const { uptime, boot, at, cpu, memory } = current;
  const continuous = previous && at > previous.at && at - previous.at < 2 * SAMPLE_MS && boot === previous.boot
    && (uptime === null || previous.uptime === null || uptime >= previous.uptime);
  // CPU and memory remain available on machines without network counters.
  // A new selection, failed sample or reboot starts a fresh window.
  const load = continuous ? cpuLoad(cpu, previous.cpu) : null;
  const recent = continuous ? last.usageHistory.slice(1 - USAGE_SAMPLES) : [];
  return {
    uptime, memory, cpu: load,
    usageHistory: [...recent, { at, cpu: load, memory: usage(memory) }],
    ...network(current, continuous ? previous : null, last),
    disk: null, mounts: null, services: null, containers: null, vms: null,
  };
}

export function storage(output, shares) {
  let disk = null;
  const mounts = Array.from(shares, name => ({ name, used: null, total: null }));
  // -l skips remote filesystems. Network shares only come from /proc above.
  for (const row of output?.split("\n") ?? []) {
    const match = row.match(/^(.+?)\s+(\d+)\s+(\d+)\s+-?\d+\s+\d+%\s+(\/.*)$/);
    if (!match) continue;
    const [, source, size, taken, path] = match;
    const name = mountName(path);
    const total = bytes(size), used = bytes(taken);
    if (!name || !total || used === null || used > total || shares.has(name)) continue;
    if (name === "/") disk = { used, total };
    else if (!/^(tmpfs|devtmpfs|udev|overlay|shm|\/dev\/loop\d+)$/.test(source)
      && !/^\/(dev|sys|proc|run|snap|etc)(\/|$)/.test(name)) {
      mounts.push({ name, used, total });
    }
  }
  return { disk, mounts: (disk || mounts.length) ? mounts : null };
}
