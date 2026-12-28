const en = {
  lang: "en", title: "Host Dock", changeLanguage: "Switch to Chinese", toggle: "ZH",
  choose: "Choose a host", hint: "Select a connected Linux host for read-only monitoring.",
  ready: "Ready", hosts: "Ready hosts", open: "Open", reload: "Refresh host list",
  empty: "No hosts ready", connect: "Connect a remote Linux host in Herdr, then refresh the host list.",
  change: "Switch host",
  connected: "Connected", offline: "Offline", stale: "Stale", failed: "Error",
  locked: "Read-only", up: "Up", refresh: "Refresh", busy: "Sampling…",
  lost: "Disconnected. Snapshots and logs cleared. Select a host to reconnect.",
  wait: "Reading first snapshot…", retry: "No snapshot yet. Refresh to try again.",
  sampleFailed: "Sampling failed. Check Linux support, permissions and connection.",
  retrySample: "Sampling failed. Try again later.",
  memory: "Memory", disk: "Disk", network: "Network", rx: "Receive", tx: "Send",
  external: "External", interfaces: "NICs", chooseNic: "Choose a network interface",
  noPorts: "No confirmed device ports. Select an interface to inspect its traffic.",
  noInterfaces: "No network counters available.", included: "Included in external traffic",
  waiting: "Waiting for two consecutive samples…", unknown: "Capacity unknown",
  services: "System services", containers: "Docker", vms: "PVE · VM / LXC", mounts: "Mounts",
  unavailable: "Unavailable. Check tools and permissions.", none: "No entries",
  issues: n => n === 1 ? "1 issue" : `${n} issues`,
  previous: "Previous page", next: "Next page", first: "First page", last: "Last page",
  logs: "Logs", hide: "Hide", recent: "Logs · Clear after 60s", close: "Close",
  loading: "Loading…", noLogs: "No recent logs",
  logsUnavailable: "Logs unavailable. Check permissions and connection.", logsFailed: "Could not read logs.",
};
const zh = {
  lang: "zh", title: "主机坞", changeLanguage: "切换为英文", toggle: "EN",
  choose: "选择主机", hint: "选择已连接的 Linux 远端，开始只读监控。",
  ready: "就绪", hosts: "就绪主机", open: "打开", reload: "刷新主机列表",
  empty: "暂无就绪主机", connect: "请在 Herdr 中连接 Linux 远端，然后刷新主机列表。",
  change: "切换主机",
  connected: "已连接", offline: "已离线", stale: "数据过期", failed: "采样异常",
  locked: "只读", up: "运行", refresh: "刷新", busy: "采样中…",
  lost: "连接已断开，快照与日志已清空。请重新选择主机。",
  wait: "正在读取首个快照…", retry: "尚无快照，请刷新重试。",
  sampleFailed: "采样失败，请检查 Linux 环境、权限或连接。",
  retrySample: "采样失败，请稍后重试。",
  memory: "内存", disk: "磁盘", network: "网络速率", rx: "接收", tx: "发送",
  external: "外部合计", interfaces: "网卡", chooseNic: "选择网络接口",
  noPorts: "未识别到设备端口，可选择单个接口查看流量。",
  noInterfaces: "暂无网卡计数器。", included: "已计入外部合计",
  waiting: "等待连续两次采样…", unknown: "容量未知",
  services: "系统服务", containers: "Docker 容器", vms: "PVE · 虚拟机与容器", mounts: "挂载点",
  unavailable: "不可用，请检查工具和权限。", none: "暂无条目", issues: n => `${n} 项异常`,
  previous: "上一页", next: "下一页", first: "首页", last: "末页",
  logs: "日志", hide: "收起", recent: "最近日志 · 60 秒清空", close: "关闭",
  loading: "读取中…", noLogs: "暂无日志",
  logsUnavailable: "日志不可用，请检查权限或连接。", logsFailed: "日志读取失败。",
};

export function labels(lang) {
  return lang === "zh" ? zh : en;
}

export function displayLine(line, lang) {
  const safe = line.slice(0, 240);
  return lang === "zh" ? safe.replace(/\[Long line hidden\]/g, "［已隐藏过长日志］")
    .replace(/\[Sensitive line hidden\]/g, "［已隐藏敏感日志］")
    .replace(/\[Link\]/g, "[链接]").replace(/\[Address\]/g, "[地址]") : safe;
}
