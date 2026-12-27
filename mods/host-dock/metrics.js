import { SAMPLE_MS, USAGE_SAMPLES, usage } from "./model.js";

// Fixed program, no shell and no substitutions. Only send the counters and
// mount points we use, never mount sources, options, or command lines.
export const proc = ["awk", `
BEGIN {
  if ((getline < "/proc/sys/kernel/ostype") != 1 || $1 != "Linux") exit 1
  if ((getline < "/proc/uptime") == 1) print "uptime", $1
  while ((getline < "/proc/stat") > 0)
    if ($1 == "cpu" || $1 == "btime") print
  while ((getline < "/proc/meminfo") > 0)
    if ($1 == "MemTotal:" || $1 == "MemAvailable:") print
  while ((getline < "/proc/net/dev") > 0)
    if ($1 ~ /:$/ && $1 != "lo:" && NF >= 17) print "net", $1, $2, $10
  while ((getline < "/proc/self/mounts") > 0)
    if ($3 ~ /^(nfs|nfs4|cifs|smb3|ceph|fuse[.]sshfs|fuse[.]glusterfs|davfs|9p)$/)
      print "mount", $2
}
`];

export const diskUsage = ["df", "-l", "-P", "-k"];

function counter(value) {
  return /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : null;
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
    } else if (field === "net" && value?.endsWith(":") && value !== "lo:") {
      const rx = counter(rest[0]), tx = counter(rest[1]);
      if (rx !== null && tx !== null) net.set(value, { rx, tx });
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

function rates(net, previous, seconds) {
  // Reject the whole interval on a reset, even if another interface's traffic
  // would conceal it in the aggregate.
  if (!net.size || net.size !== previous.size) return null;
  let rx = 0, tx = 0;
  for (const [id, next] of net) {
    const old = previous.get(id);
    if (!old || next.rx < old.rx || next.tx < old.tx) return null;
    rx += next.rx - old.rx;
    tx += next.tx - old.tx;
  }
  return { rx: rx / seconds, tx: tx / seconds };
}

export function sample(current, previous, history, usageHistory = []) {
  const { uptime, boot, at, cpu, net, memory } = current;
  const continuous = previous && at > previous.at && at - previous.at < 2 * SAMPLE_MS && boot === previous.boot
    && (uptime === null || previous.uptime === null || uptime >= previous.uptime);
  const traffic = continuous && rates(net, previous.net, (at - previous.at) / 1000);
  // Keep timed gaps between valid runs. Never extend the graph backwards
  // across a clock change, or invent a zero for a skipped interval.
  const past = history.length && history[history.length - 1].at < at ? history.slice(-59) : [];
  const point = { at, rx: traffic?.rx ?? null, tx: traffic?.tx ?? null };
  // CPU and memory remain available on machines without network counters.
  // A new selection, failed sample or reboot starts a fresh window.
  const load = continuous ? cpuLoad(cpu, previous.cpu) : null;
  const recent = continuous ? usageHistory.slice(1 - USAGE_SAMPLES) : [];
  return {
    uptime, memory, cpu: load,
    usageHistory: [...recent, { at, cpu: load, memory: usage(memory) }],
    rx: point.rx, tx: point.tx,
    history: traffic || past.length ? [...past, point] : [],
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
