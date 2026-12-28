import { LOG_MS, readyNames, SAMPLE_MS } from "./model.js";

// One session per pane. A new choice always creates a fresh watch, even for
// the same name. A queued callback must still belong to that exact watch.
export class DockSession {
  constructor({ machines, makeCollector, visible }) {
    this.machines = machines;
    this.makeCollector = makeCollector;
    this.visible = visible;
    this.watch = null;
    this.closed = false;
    this.lang = "en";
  }

  picker() {
    try {
      return readyNames(this.machines());
    } catch {
      return [];
    }
  }

  toggleLanguage(cx) {
    this.lang = this.lang === "en" ? "zh" : "en";
    cx.notify();
  }

  reset() {
    const watch = this.watch;
    this.watch = null;
    watch?.interval?.cancel();
    watch?.expiry?.cancel();
    watch?.collector?.select(null);
  }

  close() {
    this.closed = true;
    this.reset();
  }

  choose(name, cx) {
    if (this.closed || !this.picker().includes(name)) return;
    this.reset();
    const watch = { name, pages: {}, collector: this.makeCollector() };
    watch.collector.select(name);
    this.watch = watch;
    watch.interval = cx.timer.every(SAMPLE_MS, tick => {
      if (this.watch === watch && !watch.offline && this.visible()) this.refresh(watch, tick);
    });
    this.refresh(watch, cx);
    cx.notify();
  }

  snapshot() {
    const watch = this.watch;
    if (!watch) return null;
    if (!watch.offline) {
      const state = watch.collector.state();
      if (state.name === watch.name && state.ready) {
        if (watch.nic && !state.data?.interfaces?.some(row => row.id === watch.nic)) {
          watch.nic = null;
          watch.nicPage = null;
        }
        return state;
      }
      // Preserve the disconnected label but require a new explicit selection.
      watch.offline = true;
      watch.nic = null;
      watch.nicPage = null;
      watch.collector.select(null);
    }
    return { name: watch.name, ready: false, data: null, logs: null };
  }

  refresh(watch, cx) {
    if (watch !== this.watch || watch.pending) return;
    const state = this.snapshot();
    if (!state.ready) {
      cx.notify();
      return;
    }
    if (state.busy) return;
    watch.pending = true;
    cx.spawn(async task => {
      if (this.watch !== watch) return;
      try {
        if (this.snapshot().ready) {
          const pending = watch.collector.refresh();
          task.notify();
          await pending;
        }
      } finally {
        watch.pending = false;
        if (this.watch === watch) task.notify();
      }
    });
  }

  clearLogs(watch, cx) {
    if (watch !== this.watch) return;
    watch.expiry?.cancel();
    watch.expiry = null;
    watch.collector.clearLogs();
    cx.notify();
  }

  readLogs(watch, kind, id, cx) {
    if (watch !== this.watch) return;
    const state = this.snapshot();
    const rows = kind === "service" ? state.data?.services :
      kind === "container" ? state.data?.containers : null;
    const row = rows?.find(item => item.id === id);
    if (!row || !state.ready) return;
    this.clearLogs(watch, cx);
    const expiry = cx.timer.after(LOG_MS, tick => {
      if (watch.expiry === expiry) this.clearLogs(watch, tick);
    });
    watch.expiry = expiry;
    cx.spawn(async task => {
      if (this.watch !== watch || watch.expiry !== expiry || !this.snapshot().ready) return;
      const pending = watch.collector.readLogs(kind, id);
      task.notify();
      await pending;
      if (this.watch === watch && watch.expiry === expiry) task.notify();
    });
  }
}
