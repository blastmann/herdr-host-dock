import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";

export const ink = {
  base: "#0D1116", panel: "#11161C", tile: "#151C24", hover: "#202B35",
  line: "#333E49", outline: "#46515C", track: "#3B434E",
  text: "#F3F6FA", muted: "#BCC6D0", dim: "#929DAE",
  mint: "#54F2B3", violet: "#99A9FF", teal: "#85CACE",
  amber: "#FFC660", red: "#FF8685",
  rose: "#F66395", orange: "#FF984D", peach: "#FFB69B", sand: "#D6BC97",
  lime: "#ACED73", sky: "#66BCFF", lilac: "#C998FF", pink: "#F49ADA",
  aqua: "#64E4E8", lemon: "#F6E878", steel: "#9FBDDE", mauve: "#BAA6BF",
};

export function icon(name, color, size = 16) {
  return svg(`mods/host-dock/${name}.svg`).size(size).flex_none().text_color(color);
}

export function dot(color) {
  return div().size(7).rounded_full().bg(color).flex_none();
}

export function action(id, label, click, symbol, text, color = ink.text) {
  const button = h_flex().id(id).items_center().justify_center().gap(4).h(27).min_w(27)
    .px(5).rounded(5).flex_none().whitespace_nowrap().text_size(12).font_medium()
    .text_color(color).role("button").accessibility_label(label).tooltip(label);
  if (symbol) button.child(icon(symbol, color));
  if (text) button.child(text);
  if (!click) return button.opacity(0.42);
  return button.cursor_pointer().hover(s => s.bg(ink.hover)).on_click((_, cx) => click(cx));
}

export function languageButton(l, session) {
  return action("language", l.changeLanguage, cx => session.toggleLanguage(cx), null, l.toggle, ink.muted)
    .border(1).border_color(ink.line);
}

export function scroll(id, pad) {
  return v_flex().id(id).min_h(0).min_w(0).flex_1().overflow_y_scrollbar().px(pad).pb(14);
}

export function panel(wide) {
  return v_flex().min_w(0).border_color(wide ? ink.outline : ink.line)
    .border(wide ? 1 : 0).border_b(1).rounded(wide ? 9 : 0)
    .bg(wide ? ink.panel : ink.base).px(wide ? 15 : 0);
}
