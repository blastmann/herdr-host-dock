import { SAMPLE_MS, USAGE_SAMPLES } from "../mods/host-dock/model.js";
import { workload } from "../mods/host-dock/status.js";

// The demo has no Herdr imports. The timestamps match the sampling cadence.
function traffic(step, at) {
  const pulse = Math.pow(Math.cos((step - 12) * 0.16), 12);
  const ripple = 0.25 * Math.sin(step * 0.8) + 0.14 * Math.cos(step * 2);
  return {
    at,
    rx: (2.6 + 0.44 * Math.sin(step * 0.32) + 2.3 * pulse + ripple) * 1048576,
    tx: (1.04 + 0.21 * Math.cos(step * 0.65) + 0.57 * pulse + 0.45 * ripple) * 1048576,
  };
}

function volume(used, total) {
  return { used: used * 2 ** 30, total: total * 2 ** 30 };
}

function demoUsage(step, at) {
  return {
    at,
    cpu: 18 + 9 * Math.sin(step * 0.7) + 5 * Math.sin(step * 2.4),
    memory: 46 + 6 * Math.sin(step * 0.4) + 3 * Math.sin(step * 1.7),
  };
}

export function sampleDemo(step, at, lang = "en") {
  const zh = lang === "zh";
  const history = Array.from({ length: 60 }, (_, i) => traffic(step + i, at - (59 - i) * SAMPLE_MS));
  const { rx, tx } = history[history.length - 1];
  function nic(name, index, port, points) {
    const { rx, tx } = points[points.length - 1];
    return { name, id: `${name}:${index}`, port, rx, tx, history: points };
  }
  const bridge = history.map(({ at, rx, tx }) => ({ at, rx: tx * 0.6, tx: rx * 0.7 }));
  const interfaces = [
    nic("eno1", 2, true, history),
    nic("docker0", 3, false, bridge),
    nic("veth42", 4, false, bridge.map(({ at, rx, tx }) => ({ at, rx: rx * 0.4, tx: tx * 0.5 }))),
  ];
  const usageHistory = Array.from({ length: USAGE_SAMPLES }, (_, i) => {
    const age = USAGE_SAMPLES - 1 - i;
    return demoUsage(step - age, at - age * SAMPLE_MS);
  });
  const { cpu, memory } = usageHistory[usageHistory.length - 1];
  return {
    name: zh ? "演示主机" : "Atlas", ready: true, busy: false, at, error: null, logs: null,
    data: {
      uptime: 32 * 86400 + step * SAMPLE_MS / 1000,
      cpu, usageHistory,
      memory: volume(2 * memory / 100, 2),
      disk: volume(24.8, 40),
      rx, tx, history, interfaces,
      services: [
        workload("demo-clock.service", zh ? "时间同步" : "Clock", "running"),
        workload("demo-copy.service", zh ? "夜间备份" : "Backup", "failed"),
        workload("demo-queue.service", zh ? "任务队列" : "Queue", "running"),
        workload("demo-clean.service", zh ? "清理" : "Cleanup", "completed"),
      ],
      containers: [
        workload("demo-index", zh ? "相册索引" : "worker", "restarting"),
        workload("demo-search", zh ? "全文检索" : "web", "running"),
        workload("demo-cache", zh ? "缩略图缓存" : "cache", "healthy"),
      ],
      vms: [
        { ...workload("101", zh ? "测试工作站" : "Studio", "paused"), kind: "VM" },
        { ...workload("203", zh ? "文档站" : "Docs", "running"), kind: "LXC" },
      ],
      mounts: [
        { name: "/demo/media", ...volume(904, 960) },
        { name: "/demo/archive", used: null, total: null },
      ],
    },
  };
}

export function demoLogs(kind, row, lang = "en") {
  const zh = lang === "zh";
  const note = row.issue
    ? kind === "service"
      ? (zh ? "备份超时，任务已暂停" : "Backup timed out. Job paused.")
      : (zh ? "索引未就绪，稍后重试" : "Index unavailable. Retrying.")
    : (zh ? "自检通过" : "Self-check passed.");
  const prefix = zh ? "[演示]" : "[Demo]";
  return {
    kind, id: row.id, busy: false, error: null,
    lines: [`${prefix} ${row.name} · ${zh ? "检查开始" : "Starting check"}`, `${prefix} ${note}`],
  };
}
