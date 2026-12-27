import { View } from "gpui-kit";
import { checking, exec, machines, settings, window as appWindow } from "herdr";
import { createCollector } from "./collector.js";
import { DockSession } from "./session.js";
import { renderDock } from "./ui.js";

export default class HostDock extends View {
  init() {
    this.session = new DockSession({
      // Native checks render the empty picker and never enumerate connections.
      machines: () => checking() === false ? machines() : [],
      makeCollector: () => createCollector({ machines, exec, checking }),
      visible: () => appWindow()?.visible,
    });
  }

  render() {
    const prefs = settings();
    const state = this.session.snapshot();
    return renderDock(this.session, state, this.width)
      .id("dock-root")
      .on_size_change(({ width }, cx) => {
        const next = Math.round(width / (prefs.zoom || 1));
        if (next !== this.width) {
          this.width = next;
          cx.notify();
        }
      });
  }

  close() {
    this.session?.close();
  }
}
