import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { ink, icon, dot, action, languageButton, scroll } from "./controls.js";

const GAP = 10;
const MAX_CARD = 294;
const MAX_GRID = 3 * MAX_CARD + GAP * 2;

export function cardLayout(width) {
  const pad = width < 280 ? 10 : width < 560 ? 16 : 24;
  const available = Math.min(MAX_GRID, Math.max(0, width - pad * 2 - 8));
  const columns = Math.min(3, Math.max(1, Math.floor((available + GAP) / (224 + GAP))));
  return { pad, available, columns, card: Math.min(MAX_CARD, Math.floor((available + GAP) / columns) - GAP) };
}

function hostCard(name, index, width, l, session) {
  const tiny = width < 210;
  const enter = h_flex().gap(3).items_center().flex_none().text_size(12)
    .text_color(ink.mint).font_semibold();
  if (!tiny) enter.child(l.open);
  enter.child(icon("next", ink.mint, 14));
  return h_flex().id(`host-${index}`).role("button").accessibility_label(`${l.open} · ${name}`)
    .tooltip(name).cursor_pointer().w(width).max_w("100%").min_w(0).flex_none()
    .h(74).items_center().gap(tiny ? 6 : 10).px(tiny ? 8 : 12).rounded(9)
    .border(1).border_color(ink.outline).bg(ink.tile)
    .hover(s => s.border_color(ink.mint).bg(ink.hover))
    .on_click((_, cx) => session.choose(name, cx))
    .child(h_flex().items_center().justify_center().size(tiny ? 30 : 38).flex_none()
      .bg("#183530").rounded(8).child(icon("server", ink.mint, tiny ? 18 : 22)))
    .child(v_flex().flex_1().min_w(0).gap(4)
      .child(div().truncate().font_semibold().text_size(15).child(name))
      .child(h_flex().items_center().gap(6).text_size(11).text_color(ink.muted)
        .child(dot(ink.mint)).child(l.ready)))
    .child(enter);
}

export function picker(l, session, width) {
  const names = session.picker();
  const { pad, card } = cardLayout(width);
  const content = v_flex().w_full().max_w(MAX_GRID).self_center().flex_none().min_w(0)
    .pt(width > 600 ? 32 : 14).gap(16);
  content.child(h_flex().items_center().gap(7)
    .child(icon("server", ink.mint, 19))
    .child(div().flex_1().min_w(0).truncate().font_semibold().text_size(15).child(l.title))
    .child(action("reload", l.reload, cx => cx.notify(), "refresh"))
    .child(languageButton(l, session)));
  content.child(v_flex().gap(5)
    .child(div().text_size(width >= 560 ? 26 : 21).font_bold().child(l.choose))
    .child(div().text_color(ink.muted).child(l.hint)));
  if (!names.length) {
    content.child(v_flex().w_full().max_w(420).gap(9).p(15).rounded(9)
      .border(1).border_color(ink.line).bg(ink.panel)
      .child(icon("server", ink.dim, 24))
      .child(div().font_semibold().text_size(15).child(l.empty))
      .child(div().text_color(ink.muted).child(l.connect)));
  } else {
    content.child(h_flex().border_t(1).border_color(ink.line).pt(14).gap(8).items_center()
      .child(div().font_semibold().child(l.hosts))
      .child(div().text_size(12).text_color(ink.muted).child(String(names.length))));
    content.child(h_flex().flex_wrap().gap(GAP).min_w(0).children(
      names.map((name, index) => hostCard(name, index, card, l, session))));
  }
  return scroll("picker", pad).child(content);
}
