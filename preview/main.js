import { div, View } from "gpui-kit";
import { v_flex } from "gpui-base";
import { checking, settings, window as appWindow } from "herdr";
import { ink } from "../mods/host-dock/controls.js";
import { labels } from "../mods/host-dock/language.js";
import { renderDock } from "../mods/host-dock/ui.js";
import { PreviewSession } from "./session.js";

export default class HostDockPreview extends View {
  init(_props, cx) {
    this.session = new PreviewSession({ visible: () => appWindow()?.visible });
    this.session.start(checking() === false ? cx : null);
  }

  render() {
    const zoom = settings().zoom || 1;
    const zh = this.session.lang === "zh";
    const copy = {
      ...labels(this.session.lang),
      connected: zh ? "合成数据" : "Synthetic",
      change: zh ? "退出预览" : "Exit preview",
    };
    const banner = zh ? "开发版 · 离线演示" : "DEV · Offline demo";
    return v_flex().id("preview-root").size_full().bg(ink.base)
      .child(div().flex_none().px(10).py(6).bg(ink.amber).text_color(ink.base)
        .font_bold().text_size(13).child(banner))
      .child(renderDock(this.session, this.session.snapshot(), this.width, copy).flex_1())
      .on_size_change(({ width }, cx) => {
        const next = Math.round(width / zoom);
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
