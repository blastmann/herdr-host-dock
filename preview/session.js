import { LOG_MS, SAMPLE_MS } from "../mods/host-dock/model.js";
import { demoLogs, sampleDemo } from "./demo.js";

// Purely local state. No discovery, command runner or host identifier.
export class PreviewSession {
  constructor({ visible, now = Date.now }) {
    this.visible = visible;
    this.now = now;
    this.lang = "en";
    this.watch = null;
    this.closed = false;
  }

  start(cx) {
    if (this.closed || this.watch) return;
    const watch = { pages: {}, step: 0, state: sampleDemo(0, this.now(), this.lang) };
    this.watch = watch;
    // A native check receives no context and only builds a static first frame.
    if (cx) {
      watch.interval = cx.timer.every(SAMPLE_MS, tick => {
        if (this.watch === watch && this.visible()) this.refresh(watch, tick);
      });
    }
  }

  snapshot() {
    return this.watch?.state ?? null;
  }

  toggleLanguage(cx) {
    this.lang = this.lang === "en" ? "zh" : "en";
    const watch = this.watch;
    if (watch) {
      const { at, logs } = watch.state;
      watch.state = sampleDemo(watch.step, at, this.lang);
      if (logs) {
        const row = this.row(logs.kind, logs.id);
        if (row) watch.state.logs = demoLogs(logs.kind, row, this.lang);
      }
    }
    cx.notify();
  }

  refresh(watch, cx) {
    if (!watch || watch !== this.watch) return;
    watch.state = { ...sampleDemo(++watch.step, this.now(), this.lang), logs: watch.state.logs };
    cx.notify();
  }

  row(kind, id) {
    const data = this.snapshot()?.data;
    const rows = kind === "service" ? data?.services : kind === "container" ? data?.containers : null;
    return rows?.find(item => item.id === id);
  }

  readLogs(watch, kind, id, cx) {
    if (!watch || watch !== this.watch) return;
    const row = this.row(kind, id);
    if (!row) return;
    watch.expiry?.cancel();
    watch.state.logs = demoLogs(kind, row, this.lang);
    const expiry = cx.timer.after(LOG_MS, tick => {
      if (watch.expiry === expiry) this.clearLogs(watch, tick);
    });
    watch.expiry = expiry;
    cx.notify();
  }

  clearLogs(watch, cx) {
    if (!watch || watch !== this.watch) return;
    watch.expiry?.cancel();
    watch.expiry = null;
    watch.state.logs = null;
    cx.notify();
  }

  reset() {
    this.watch?.interval?.cancel();
    this.watch?.expiry?.cancel();
    this.watch = null;
  }

  close() {
    this.closed = true;
    this.reset();
  }
}
