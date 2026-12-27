import { issuesFirst, workload } from "./status.js";

export const services = [
  "systemctl", "list-units", "--type=service", "--all", "--plain",
  "--no-pager", "--no-legend", "--full",
];

// Invoked through env -i, with no inherited Docker host, context or TLS settings.
const docker = ["docker", "--host", "unix:///var/run/docker.sock"];
export const containers = [
  ...docker, "ps", "--all", "--no-trunc", "--format",
  "{{.ID}}\t{{.Names}}\t{{.State}}\t{{.Status}}",
];

const serviceId = /^[a-zA-Z0-9_][a-zA-Z0-9_.@:-]*\.service$/;
const containerId = /^[0-9a-f]{64}$/;
const serviceStates = new Map([
  ["active", "running"], ["activating", "starting"], ["deactivating", "stopping"],
  ["reloading", "reloading"], ["inactive", "inactive"], ["refreshing", "reloading"],
]);
const containerStates = new Set(["dead", "restarting", "exited", "running", "paused", "created", "removing"]);
const guestStates = new Set(["running", "stopped", "paused", "starting", "stopping"]);

export function logCommand(data, kind, id) {
  if (typeof id !== "string" || id.length > 255) return null;
  if (kind === "service" && serviceId.test(id) && data?.services?.some(row => row.id === id)) {
    return ["journalctl", "--no-pager", "--quiet", "--output=cat", "--lines=30", "--unit", id];
  }
  if (kind === "container" && containerId.test(id) && data?.containers?.some(row => row.id === id)) {
    return [...docker, "logs", "--tail", "30", "--", id];
  }
  return null;
}

function list(output, parseLine) {
  if (output === null) return null;
  if (!output.trim()) return [];
  const rows = output.trim().split("\n").map(line => parseLine(line.trim())).filter(Boolean);
  return rows.length ? rows : null;
}

function sorted(rows) {
  return rows && issuesFirst(rows);
}

export function parseServices(output) {
  return sorted(list(output, line => {
    const [id, load, active, sub] = line.replace(/^●\s+/, "").split(/\s+/, 4);
    if (!sub || id.length > 255 || !serviceId.test(id)) return null;
    let status = serviceStates.get(active) ?? "unknown";
    if (["error", "bad-setting"].includes(load) || active === "failed" || sub === "failed") status = "failed";
    else if (sub === "auto-restart") status = "restarting";
    else if (active === "active" && sub === "exited") status = "completed";
    return workload(id, id.replace(/\.service$/, ""), status);
  }));
}

export function parseContainers(output) {
  return sorted(list(output, line => {
    const [id, name, state, detail] = line.split("\t");
    if (!containerId.test(id) || !name || name.length > 255 || !/^\w[\w.-]*$/.test(name)) return null;
    let status = containerStates.has(state) ? state : "unknown";
    if (state === "exited" && !/^Exited \(0\)/.test(detail)) status = "badExit";
    else if (/\(unhealthy\)/.test(detail)) status = "unhealthy";
    else if (state === "running" && /\(health: starting\)/.test(detail)) status = "starting";
    else if (state === "running" && /\(healthy\)/.test(detail)) status = "healthy";
    return workload(id, name, status);
  }));
}

function guests(output, kind) {
  if (output === null) return null;
  const [header, ...lines] = output.trim().split("\n");
  if (!/^VMID\s+/i.test(header)) return null;
  return list(lines.join("\n"), line => {
    // qm: VMID NAME STATUS ...   pct: VMID Status [Lock] Name
    const parts = line.split(/\s+/);
    const id = parts[0], state = parts[kind === "VM" ? 2 : 1];
    const name = kind === "VM" ? parts[1] : parts[parts.length - 1];
    if (parts.length < 3 || !/^\d+$/.test(id) || !/^[\w.-]{1,255}$/.test(name)) return null;
    const status = state === "suspended" ? "paused" : guestStates.has(state) ? state : "unknown";
    return { kind, ...workload(id, name, status) };
  });
}

export function parseGuests(qm, pct) {
  const vm = guests(qm, "VM"), lxc = guests(pct, "LXC");
  const rows = [...(vm ?? []), ...(lxc ?? [])];
  // A missing tool cannot certify the absence of guests of that kind.
  if (!rows.length && (!vm || !lxc)) return null;
  return issuesFirst(rows);
}
