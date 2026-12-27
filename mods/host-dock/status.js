// One vocabulary for systemd, Docker and PVE. Rank is independent of
// language. A successfully exited job does not belong among live services.
const statuses = {
  failed:      [0, "failed",  "red",    "Failed",      "失败"],
  dead:        [0, "ban",     "rose",   "Dead",        "失效"],
  badExit:     [0, "bolt",    "orange", "Bad exit",    "异常退出"],
  unhealthy:   [0, "warning", "peach",  "Unhealthy",   "不健康"],
  restarting:  [0, "retry",   "amber",  "Restarting",  "重启中"],
  unknown:     [0, "question", "sand",  "Unknown",     "未知"],
  running:     [1, "play",    "mint",   "Running",     "运行中"],
  healthy:     [1, "check",   "lime",   "Healthy",     "健康"],
  starting:    [2, "clock",   "violet", "Starting",    "启动中"],
  reloading:   [2, "reload",  "sky",    "Reloading",   "重载中"],
  stopping:    [2, "hourglass", "lilac", "Stopping",   "停止中"],
  removing:    [2, "trash",   "pink",   "Removing",    "移除中"],
  created:     [2, "create",  "aqua",   "Created",     "已创建"],
  paused:      [2, "pause",   "lemon",  "Paused",      "已暂停"],
  completed:   [3, "done",    "teal",   "Completed",   "已完成"],
  exited:      [3, "exit",    "steel",  "Exited",      "已退出"],
  stopped:     [3, "stop",    "dim",    "Stopped",     "已停止"],
  inactive:    [3, "moon",    "mauve",  "Inactive",    "未运行"],
};

export const statusKeys = Object.freeze(Object.keys(statuses));

function info(status) {
  return Object.hasOwn(statuses, status) ? statuses[status] : statuses.unknown;
}

export function workload(id, name, status) {
  return { id, name, status, issue: info(status)[0] === 0 };
}

export function badge(status, lang) {
  const [, icon, tone, en, zh] = info(status);
  return { icon, tone, label: lang === "zh" ? zh : en };
}

function compare(a, b) {
  const tier = info(a.status)[0] - info(b.status)[0];
  if (tier) return tier;
  const left = a.name.toLowerCase(), right = b.name.toLowerCase();
  return left < right ? -1 : left > right ? 1 : 0;
}

// A snapshot can be frozen. Sort a copy only when needed. Equal keys
// keep their input order, including guests with the same display name.
export function issuesFirst(rows) {
  return rows.every((row, i) => !i || compare(rows[i - 1], row) <= 0)
    ? rows : [...rows].sort(compare);
}
