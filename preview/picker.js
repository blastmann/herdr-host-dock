import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { action, icon, ink, languageButton, scroll } from "../mods/host-dock/controls.js";

export function picker(l, session) {
  const zh = l.lang === "zh";
  const open = zh ? "打开离线预览" : "Open offline preview";
  return scroll("picker", 14).pt(16).gap(12)
    .child(h_flex().items_center().gap(6)
      .child(icon("server", ink.mint, 19))
      .child(div().flex_1().font_bold().child(l.title))
      .child(languageButton(l, session)))
    .child(div().text_color(ink.muted).child(zh
      ? "指标和日志均为虚构数据。不会连接任何主机。"
      : "Metrics and logs are fictional. No hosts are contacted."))
    .child(action("demo", open, cx => {
      session.start(cx);
      cx.notify();
    }, "play", open, ink.mint).h(32).bg("#183530"));
}
