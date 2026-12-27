// Only used as a native check entry, never shipped as a mod.
import { div, View } from "gpui-kit";
import { renderDock } from "./ui.js";
import { sampleDemo, demoLogs } from "./demo.js";
import { statusKeys, workload } from "./status.js";

export default class SyntheticViews extends View {
  render() {
    const long = "synthetic-".repeat(24);
    const names = [long, "Fixture A", "Fixture B", "Fixture C", "Fixture D"];
    const en = { picker: () => names, watch: { pages: {} }, lang: "en" };
    const zh = { ...en, lang: "zh" };
    const live = sampleDemo(1, 0);
    live.name = long;
    live.data.services[0].name = long;
    live.data.history[20].rx = null;
    live.logs = demoLogs("container", live.data.containers[0]);
    const localized = sampleDemo(0, 0, "zh");
    localized.logs = demoLogs("service", localized.data.services[1], "zh");
    const views = [
      [en, null, 220], [en, null, 1240], [{ ...zh, picker: () => [] }, null, 320],
      [en, live, 210], [en, live, 1080], [zh, localized, 740],
      [en, { name: long, ready: false }, 300],
      [zh, { name: long, ready: true, error: "sampleFailed" }, 450],
    ];
    // Exercise every status through the actual compact row renderer.
    const services = statusKeys.map(key => workload(key, key, key));
    const data = { ...live.data, services, containers: [], vms: [], mounts: [], history: [] };
    for (let i = 0; i < services.length; i += 3) {
      const watch = { pages: { services: i / 3 } };
      views.push([{ ...en, watch }, { ...live, data, logs: null }, 230]);
    }
    return div().children(views.map(([session, state, width], i) =>
      renderDock(session, state, width).id(`case-${i}`)));
  }
}
