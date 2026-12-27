import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { bytes, percent, usage } from "./model.js";
import { badge, issuesFirst } from "./status.js";
import { displayLine } from "./language.js";
import { ink, icon, action, panel } from "./controls.js";

const PAGE_SIZE = 3;
const targets = { services: "service", containers: "container" };

function logBox(l, logs, session, watch) {
  const box = v_flex().min_w(0).gap(6).bg("#090C10").p(8).rounded(5)
    .child(h_flex().items_center().gap(4)
      .child(div().flex_1().min_w(0).text_size(11).text_color(ink.muted).child(l.recent))
      .child(action("close-logs", l.close, cx => session.clearLogs(watch, cx), null, l.close)));
  if (logs.busy) return box.child(div().text_color(ink.muted).child(l.loading));
  if (logs.error) return box.child(div().text_color(ink.amber)
    .child(logs.error === "logsUnavailable" ? l.logsUnavailable : l.logsFailed));
  if (!logs.lines.length) return box.child(div().text_color(ink.muted).child(l.noLogs));
  // Plain text only. A long token must not resize the card or its neighbour.
  return box.child(div().id("log-scroll").overflow_x_scrollbar().w_full().min_w(0).pb(8)
    .child(v_flex().gap(3).text_size(12).whitespace_nowrap().children(
      logs.lines.slice(-30).map(line => div().child(displayLine(line, l.lang))))));
}

function rowView(l, key, index, row, logs, session, watch, compact) {
  const id = `${key}-${index}`;
  const name = row.kind ? `${row.kind} ${row.id} · ${row.name}` : row.name;
  const item = h_flex().items_center().min_w(0).gap(6).min_h(35)
    .border_t(1).border_color(ink.line)
    .child(div().id(id).flex_1().min_w(0).font_medium().truncate().tooltip(name).child(name));
  if (key === "mounts") {
    const value = percent(usage(row));
    const summary = value === null ? l.unknown : `${value}% · ${bytes(row.total)}`;
    return item.child(div().id(`size-${id}`).max_w("62%").truncate().tooltip(summary)
      .text_size(12).text_color(value >= 90 ? ink.amber : ink.muted).child(summary));
  }
  const { icon: symbol, tone, label } = badge(row.status, l.lang);
  const status = h_flex().id(`state-${id}`).items_center().gap(5).flex_none()
    .w(compact ? 18 : 93).text_size(12).text_color(ink[tone]).tooltip(label)
    .child(icon(symbol, ink[tone], compact ? 17 : 15));
  if (!compact) status.child(div().min_w(0).truncate().child(label));
  item.child(status);
  const kind = targets[key];
  if (!kind) return item;
  const show = logs?.kind === kind && logs.id === row.id;
  const caption = show ? l.hide : l.logs;
  item.child(action(`logs-${id}`, `${caption} · ${name}`,
    cx => show ? session.clearLogs(watch, cx) : session.readLogs(watch, kind, row.id, cx),
    compact ? "logs" : null, compact ? null : caption));
  if (!show) return item;
  return v_flex().min_w(0).gap(3).pb(6).child(item).child(logBox(l, logs, session, watch));
}

function pager(l, key, page, count, session, watch, active, compact) {
  const controls = h_flex().justify_center().items_center().gap(4).pt(4)
    .border_t(1).border_color(ink.line);
  function button(symbol, index) {
    const disabled = index < 0 || index >= count || page === index;
    return action(`${symbol}-${key}`, l[symbol], disabled ? null : cx => {
      if (watch !== session.watch) return;
      watch.pages[key] = index;
      if (active) session.clearLogs(watch, cx);
      else cx.notify();
    }, symbol);
  }
  if (!compact && count > 2) controls.child(button("first", 0));
  controls.child(button("previous", page - 1))
    .child(div().text_size(12).text_color(ink.muted).child(`${page + 1} / ${count}`))
    .child(button("next", page + 1));
  if (!compact && count > 2) controls.child(button("last", count - 1));
  return controls;
}

function section(l, key, state, session, wide, compact) {
  const watch = session?.watch;
  const rows = state.data[key];
  const list = panel(wide).pt(5).pb(7);
  if (wide) list.flex_1();
  else list.flex_none();
  const head = h_flex().items_center().min_h(38).gap(6)
    .child(div().min_w(0).font_semibold().text_size(wide ? 16 : 15).truncate().child(l[key]));
  if (rows) head.child(div().text_color(ink.dim).text_size(12).child(String(rows.length)));
  if (!rows?.length) {
    return list.child(head).child(div().text_size(12).text_color(ink.muted).pb(7)
      .child(rows ? l.none : l.unavailable));
  }
  const ordered = key === "mounts" ? rows : issuesFirst(rows);
  const issues = ordered.filter(row => row.issue).length;
  if (issues) {
    head.child(div().flex_1()).child(h_flex().items_center().gap(4).flex_none()
      .text_size(12).font_medium().text_color(ink.amber)
      .child(icon("warning", ink.amber, 15)).child(l.issues(issues)));
  }
  list.child(head);

  // Bound every section independently, even for hundreds of services.
  // Follow the open log if its row moves across a page boundary on refresh.
  const active = targets[key] && targets[key] === state.logs?.kind
    ? ordered.findIndex(row => row.id === state.logs.id) : -1;
  const count = Math.ceil(ordered.length / PAGE_SIZE);
  const page = active >= 0 ? Math.floor(active / PAGE_SIZE)
    : Math.min(watch?.pages?.[key] ?? 0, count - 1);
  const start = page * PAGE_SIZE;
  ordered.slice(start, start + PAGE_SIZE).forEach((row, i) => {
    list.child(rowView(l, key, i, row, state.logs, session, watch, compact));
  });
  if (count > 1) list.child(pager(l, key, page, count, session, watch, active >= 0, compact));
  return list;
}

export function resources(l, state, session, width, wide) {
  const list = v_flex().flex_none().min_w(0);
  const block = key => section(l, key, state, session, wide, width < 270);
  if (wide) {
    for (const [a, b] of [["services", "containers"], ["vms", "mounts"]]) {
      list.gap(12).child(h_flex().items_stretch().gap(12).min_w(0).child(block(a)).child(block(b)));
    }
  } else {
    for (const key of ["containers", "services", "vms", "mounts"]) list.child(block(key));
  }
  return list;
}
