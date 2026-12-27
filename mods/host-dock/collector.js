import { proc, diskUsage, parseProc, sample, storage } from "./metrics.js";
import {
  services, containers, parseServices, parseContainers, parseGuests, logCommand,
} from "./workloads.js";
import { logLines } from "./logs.js";
import { LOG_MS, readyRemote, validName } from "./model.js";

const environment = ["-i", "PATH=/usr/sbin:/usr/bin:/sbin:/bin", "LC_ALL=C", "HOME=/nonexistent"];

function empty(name) {
  return { name, ready: false, busy: false, at: null, error: null, data: null, logs: null };
}

// Protect the log allowlist as well as history from accidental view mutations.
function snapshot(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  for (const item of Object.values(value)) snapshot(item);
  return Object.freeze(value);
}

// Views share module code but never a selection, counters, or log buffer.
export function createCollector({ machines, exec, checking, now = Date.now }) {
  let current = empty(null);
  let disconnected = false;
  let previous = null;
  let logsAt = null;

  function clearLogs() {
    current.logs = null;
    logsAt = null;
  }

  function select(name) {
    clearLogs();
    previous = null;
    disconnected = false;
    // The new object invalidates all outstanding requests, even for A → B → A.
    current = empty(validName(name) ? name : null);
  }

  function connected(name) {
    try {
      return name !== null && checking() === false && machines().some(machine =>
        readyRemote(machine) && machine.name === name);
    } catch {
      return false;
    }
  }

  function sync() {
    if (disconnected) return current;
    if (connected(current.name)) current.ready = true;
    else if (current.ready) {
      // A request can observe a disconnect and finish between two renders.
      // Latch that loss even if the remote is ready again by the next frame.
      select(current.name);
      disconnected = true;
    }
    if (logsAt !== null) {
      const age = now() - logsAt;
      if (age < 0 || age >= LOG_MS) clearLogs();
    }
    return current;
  }

  function state() {
    const { logs, ...view } = sync();
    return { ...view, logs: logs && { ...logs, lines: [...logs.lines] } };
  }

  function active(selection) {
    return current === selection && sync() === selection && selection.ready;
  }

  async function run(selection, command, timeout) {
    if (!active(selection)) return null;
    try {
      // Herdr enforces this deadline on the remote. No local fallback, shell,
      // inherited Docker context, systemd pager or user-defined PATH.
      const result = await exec("/usr/bin/env", [...environment, ...command], {
        on: selection.name, timeout,
      });
      if (active(selection) && result.code === 0 && typeof result.stdout === "string") return result;
    } catch {
      // Never forward host errors, command output or paths to the view.
    }
    return null;
  }

  async function refresh() {
    const selection = sync();
    if (!selection.ready || selection.busy) return;
    selection.busy = true;
    try {
      const core = await run(selection, proc, 3000);
      if (!active(selection)) return;
      const counters = core && parseProc(core.stdout);
      if (!counters) {
        selection.error = "sampleFailed";
        previous = null;
        return;
      }
      counters.at = now();
      const data = sample(counters, previous, selection.data?.history ?? [], selection.data?.usageHistory);
      previous = counters;
      selection.error = null;
      // Make the first core snapshot available even while optional tools wait.
      if (!selection.data) {
        selection.at = counters.at;
        selection.data = snapshot(data);
      }
      const [df, units, ps, qm, pct] = await Promise.all(
        [diskUsage, services, containers, ["qm", "list"], ["pct", "list"]]
          .map(async command => (await run(selection, command, 2500))?.stdout ?? null)
      );
      if (!active(selection)) return;
      selection.data = snapshot({
        ...data, ...storage(df, counters.shares),
        services: parseServices(units),
        containers: parseContainers(ps),
        vms: parseGuests(qm, pct),
      });
      selection.at = counters.at;
      const logs = selection.logs;
      if (logs && !logCommand(selection.data, logs.kind, logs.id)) clearLogs();
    } catch {
      if (active(selection)) {
        selection.error = "retrySample";
        previous = null;
      }
    } finally {
      selection.busy = false;
    }
  }

  async function readLogs(kind, id) {
    const selection = sync();
    const command = selection.ready && logCommand(selection.data, kind, id);
    if (!command) return clearLogs();
    const pending = selection.logs;
    if (pending?.busy && pending.kind === kind && pending.id === id) return;
    const request = { kind, id, busy: true, lines: [], error: null };
    selection.logs = request;
    logsAt = now();
    try {
      const result = await run(selection, command, 3000);
      if (!active(selection) || selection.logs !== request) return;
      if (result) request.lines = logLines(result, kind);
      else request.error = "logsUnavailable";
    } catch {
      request.error = "logsFailed";
    } finally {
      request.busy = false;
    }
  }

  return { select, state, refresh, readLogs, clearLogs };
}
