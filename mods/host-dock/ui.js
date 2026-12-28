import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { clock, stale, uptime } from "./model.js";
import { overview } from "./display-metrics.js";
import { ink, icon, dot, action, languageButton, scroll } from "./controls.js";
import { labels } from "./language.js";
import { picker } from "./picker.js";
import { resources } from "./resources.js";

function header(l, state, session, width, wide, pad) {
  const watch = session.watch;
  const old = stale(state.at, Date.now());
  const caption = !state.ready ? l.offline :
    old ? l.stale : state.error ? l.failed : l.connected;
  const color = (!state.ready || old || state.error) ? ink.amber : ink.mint;
  const narrow = width < 312;
  const bar = v_flex().flex_none().px(pad).py(wide ? 15 : 10).gap(5);
  if (!wide) bar.border_b(1).border_color(ink.line);
  const title = h_flex().items_center().min_w(0).gap(9)
    .child(div().id("host").min_w(0).font_bold().truncate().tooltip(state.name)
      .text_size(wide ? 27 : 20).child(state.name))
    .child(h_flex().items_center().gap(5).flex_none().text_color(color).text_size(12)
      .font_medium().child(dot(color)).child(caption));
  const locked = h_flex().id("readonly").tooltip(l.locked).items_center().flex_none().gap(5)
    .text_size(12).text_color(ink.muted).child(icon("lock", ink.muted, 15));
  if (width >= 245) locked.child(l.locked);
  const actions = h_flex().items_center().gap(wide ? 8 : 3).flex_none();
  if (wide) actions.child(locked);
  if (state.ready) actions.child(action("refresh", state.busy ? l.busy : l.refresh,
    state.busy ? null : cx => session.refresh(watch, cx), "refresh"));
  actions.child(action("change", l.change, cx => {
    if (session.watch !== watch) return;
    session.reset();
    cx.notify();
  }, "switch", wide ? l.change : null, wide ? ink.mint : ink.text))
    .child(languageButton(l, session));

  if (!narrow) title.child(div().flex_1()).child(actions);
  const details = h_flex().items_center().gap(7).text_size(wide ? 14 : 12).text_color(ink.muted);
  const info = state.data ? `Linux   ·   ${l.up} ${uptime(state.data.uptime, l.lang)}` : "Linux";
  details.child(div().id("uptime").min_w(0).flex_1().truncate().tooltip(info).child(info));
  if (width >= 390 && Number.isFinite(state.at)) details.child(div().child(clock(state.at)));
  if (!wide) details.child(locked);
  bar.child(title).child(details);
  if (narrow) bar.child(actions);
  if (state.error) bar.child(div().text_color(ink.amber).text_size(12)
    .child(state.error === "sampleFailed" ? l.sampleFailed : l.retrySample));
  return bar;
}

export function renderDock(session, state, width = 320, l = labels(session.lang)) {
  const wide = width >= 680;
  const pad = wide ? 18 : width < 270 ? 9 : 14;
  const root = v_flex().size_full().min_w(0).overflow_hidden()
    .bg(ink.base).text_color(ink.text).text_size(13);
  if (!state) return root.child(picker(l, session, width));
  root.child(header(l, state, session, width, wide, pad));
  if (!state.data) {
    const message = !state.ready ? l.lost : state.error ? l.retry : l.wait;
    return root.child(scroll("empty", pad).child(div().py(16).text_color(ink.muted).child(message)));
  }
  return root.child(scroll("overview", pad).gap(wide ? 12 : 0)
    .child(overview(l, state.data, width, wide, session))
    .child(resources(l, state, session, width, wide)));
}
