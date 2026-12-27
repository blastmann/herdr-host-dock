export { issuesFirst } from "./status.js";

export const SAMPLE_MS = 10_000;
export const USAGE_SAMPLES = 32;
export const STALE_MS = 3 * SAMPLE_MS;
export const LOG_MS = 60_000;

export function validName(name) {
  return typeof name === "string" && name.trim() !== "" && name === name.trim()
    && !/[\x00-\x1f\x7f-\x9f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/.test(name);
}

export function readyRemote(machine) {
  return machine?.layout === "ready" && !machine.temporary && validName(machine.name);
}

export function readyNames(machines) {
  return [...new Set((machines ?? []).filter(readyRemote).map(m => m.name))];
}

export function stale(at, now) {
  return Number.isFinite(at) && (now < at || now - at >= STALE_MS);
}

export function uptime(seconds, lang = "en") {
  if (!Number.isFinite(seconds) || seconds < 0) return "—";
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  if (lang !== "zh") {
    if (hours >= 24) return `${Math.floor(hours / 24)}d ${hours % 24}h`;
    if (hours) return `${hours}h ${minutes % 60}m`;
    return minutes ? `${minutes}m` : "<1m";
  }
  if (hours >= 24) return `${Math.floor(hours / 24)} 天 ${hours % 24} 小时`;
  if (hours) return `${hours} 小时 ${minutes % 60} 分`;
  return minutes ? `${minutes} 分钟` : "不足 1 分钟";
}

export function clock(at) {
  const d = new Date(at);
  return [d.getHours(), d.getMinutes(), d.getSeconds()]
    .map(n => String(n).padStart(2, "0")).join(":");
}

const units = ["B", "KiB", "MiB", "GiB", "TiB", "PiB"];

function scale(value) {
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    i++;
    value /= 1024;
  }
  return { value, divisor: 1024 ** i, unit: units[i] };
}

export function bytes(raw) {
  if (!Number.isFinite(raw) || raw < 0) return "—";
  const { value, divisor, unit } = scale(raw);
  return `${value.toFixed(divisor > 1 && value < 100 ? 1 : 0)} ${unit}`;
}

// Keep the numerator and denominator in the same unit, including below 1 GiB.
export function capacity(volume) {
  if (usage(volume) === null) return "—";
  const { value, divisor, unit } = scale(volume.total);
  const used = volume.used / divisor;
  const shown = used > 0 && used < 0.01 ? "<0.01" : Number(used.toFixed(used < 1 ? 2 : 1));
  return `${shown} / ${Number(value.toFixed(1))} ${unit}`;
}

export function usage(volume) {
  if (!Number.isFinite(volume?.used) || volume.used < 0 ||
      !Number.isFinite(volume.total) || volume.total <= 0) return null;
  return volume.used / volume.total * 100;
}

export function percent(value) {
  return Number.isFinite(value) ? Math.max(0, Math.min(100, Math.round(value))) : null;
}

// A miniature chart needs at least two consecutive readings. Use elapsed
// time for x and a fixed 0–100% domain for y, even for nearly idle hosts.
export function usageTrend(history, key) {
  const points = [];
  for (let i = (history?.length ?? 0) - 1; i >= 0; i--) {
    const point = history[i];
    const value = point[key];
    if (!Number.isFinite(point.at) || !Number.isFinite(value) || value < 0 || value > 100) break;
    if (points.length) {
      const elapsed = points[points.length - 1].at - point.at;
      if (elapsed <= 0 || elapsed >= SAMPLE_MS * 2) break;
    }
    points.push(point);
  }
  if (points.length < 2) return [];
  const first = points[points.length - 1].at;
  const span = points[0].at - first;
  return points.reverse().map(p => [100 * (p.at - first) / span, 100 - p[key]]);
}

// Use a common, round step in the relevant binary unit for all three divisions.
function rateStep(peak) {
  const { value, divisor } = scale(peak);
  const raw = value / 3;
  const power = 10 ** Math.floor(Math.log10(raw || 1));
  return [1, 2, 2.5, 5, 10].find(n => n * power >= raw) * power * divisor;
}

// Coordinate units are percentages. Both paths rise from y=100. A time
// label always belongs to a real sample, including after manual refreshes.
export function trend(history, tickCount = 4) {
  const points = (history ?? []).slice(-60);
  const valid = n => Number.isFinite(n) && n >= 0;
  const peak = points.reduce((max, p) => Math.max(max,
    valid(p.rx) ? p.rx : 0, valid(p.tx) ? p.tx : 0), 0);
  const step = rateStep(peak);
  const start = points[0]?.at;
  const span = points[points.length - 1]?.at - start;
  const xs = points.map((p, i) => span > 0 && Number.isFinite(p.at)
    ? 100 * (p.at - start) / span : points.length > 1 ? 100 * i / (points.length - 1) : 100);
  const ticks = [];
  const spacing = 100 / (tickCount - 1);
  for (let i = 0; i < points.length; i++) {
    const { at } = points[i];
    if (!Number.isFinite(at)) continue;
    const x = xs[i], prev = ticks[ticks.length - 1];
    if (prev && i < points.length - 1 &&
        (x < prev.x + spacing * 0.85 || x > 100 - spacing * 0.85 || ticks.length >= tickCount - 1)) continue;
    ticks.push({ x, at });
  }
  function segments(key) {
    const runs = [];
    let run = null;
    points.forEach((point, i) => {
      if (!valid(point[key])) {
        run = null;
        return;
      }
      if (!run || (i && point.at - points[i - 1].at >= SAMPLE_MS * 2)) {
        run = [];
        runs.push(run);
      }
      run.push([xs[i], 100 - 100 * point[key] / (3 * step)]);
    });
    return runs;
  }
  return { peak, step, ticks, rx: segments("rx"), tx: segments("tx") };
}
