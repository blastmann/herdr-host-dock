import { div, PathBuilder } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { bytes, capacity, clock, percent, trend, usage, usageTrend } from "./model.js";
import { action, icon, ink, panel } from "./controls.js";

function bar(value, color) {
  const track = div().w_full().h(7).flex_none().rounded_full().bg(ink.track).overflow_hidden();
  if (value) track.child(div().h(7).w(`${value}%`).bg(color));
  return track;
}

function diskSegments(value, color) {
  const count = 16;
  const strip = h_flex().id("disk-segments").w_full().gap(1).flex_none().h(11);
  for (let i = 0; i < count; i++) {
    const cell = div().flex_1().min_w(0).h_full().rounded(1).overflow_hidden().bg(ink.track);
    const fill = Math.min(100, value * count - i * 100);
    if (fill > 0) cell.child(div().h_full().w(`${fill}%`).bg(color));
    strip.child(cell);
  }
  return strip;
}

function miniature(key, history, value, color) {
  if (key === "disk") return diskSegments(value, color);
  const run = usageTrend(history, key);
  if (value === null || !run.length) return bar(value, color);
  const chart = div().id(`${key}-trend`).relative().w_full().h(key === "cpu" ? 34 : 24).flex_none();
  drawSeries(chart, [{ segments: [run], color }], true);
  return chart;
}

function meter(key, label, data, tint, wide, narrow) {
  const volume = key === "cpu" ? null : data[key];
  const value = percent(key === "cpu" ? data.cpu : usage(volume));
  const color = value >= 90 ? ink.amber : tint;
  const reading = value === null ? "—" : `${value}%`;
  const box = v_flex().gap(6).min_w(0);
  const caption = div().font_semibold().text_size(wide ? 15 : 13).child(label);
  if (wide) {
    const side = v_flex().flex_1().min_w(0).gap(5);
    if (volume) side.child(div().min_w(0).truncate().text_size(12)
      .text_color(ink.muted).child(capacity(volume)));
    side.child(miniature(key, data.usageHistory, value, color));
    const detail = h_flex().items_center().gap(10).min_w(0).min_h(46)
      .child(div().font_bold().text_size(26).flex_none().child(reading))
      .child(side);
    return box.flex_1().px(14).py(12).child(caption).child(detail);
  }
  return box.child(h_flex().gap(5).items_center()
    .child(caption.flex_none())
    .child(div().flex_1().min_w(0).text_right().truncate().text_size(narrow ? 12 : 13)
      .child(volume ? capacity(volume) : reading))).child(bar(value, color));
}

const coord = n => `${n.toFixed(3)}%`;

function paint(path, color) {
  return window.paint_path(path.build(), color).absolute().size_full().inset(0);
}

function point(x, y, color, radius) {
  return div().absolute().left(coord(x)).top(coord(y)).ml(-radius).mt(-radius)
    .size(2 * radius).rounded_full().border(1).border_color(ink.base).bg(color);
}

// Paint both translucent areas before either stroke, so the second fill
// cannot dim the first trace. Alpha belongs to the GPUI path color itself.
function drawSeries(chart, series, small = false) {
  const strokes = [], dots = [];
  for (const { segments, color } of series) {
    for (const run of segments) {
      const [x, y] = run[0];
      const [end, last] = run[run.length - 1];
      if (run.length > 1) {
        const fill = PathBuilder.fill().move_to(coord(x), "100%").line_to(coord(x), coord(y));
        const line = PathBuilder.stroke(small ? 1.7 : 2).move_to(coord(x), coord(y));
        for (let i = 1; i < run.length; i++) {
          const [left, top] = run[i].map(coord);
          fill.line_to(left, top);
          line.line_to(left, top);
        }
        fill.line_to(coord(end), "100%").close();
        chart.child(paint(fill, color + "28"));
        strokes.push(paint(line, color));
      }
      const final = run === segments[segments.length - 1];
      if (!small && (final || run.length === 1)) dots.push(point(end, last, color, final ? 4.5 : 3));
    }
  }
  chart.children(strokes).children(dots);
}

function plot(graph, wide) {
  const height = wide ? 142 : 86;
  const chart = div().id("network-plot").relative().flex_none().h(height).ml(65).mr(28).mt(12).mb(23)
    .text_size(11).text_color(ink.muted);
  const grid = PathBuilder.stroke(0.8).dash_array([2, 3]);
  for (let i = 0; i <= 3; i++) {
    const y = coord(100 - i * 100 / 3);
    if (i) grid.move_to("0%", y).line_to("100%", y);
    const value = graph.step * i;
    const label = !i ? "0" : value < 1024 ? `${Number(value.toPrecision(3))} B/s` : `${bytes(value)}/s`;
    chart.child(div().absolute().top(y).mt(-8).left(-66).w(60).text_right().whitespace_nowrap()
      .child(label));
  }
  for (const { x, at } of graph.ticks) {
    const left = coord(x);
    if (x > 0) grid.move_to(left, "0%").line_to(left, "100%");
    chart.child(div().absolute().top(height + 6).left(left).w(58).ml(-29).text_center()
      .whitespace_nowrap().child(clock(at)));
  }
  chart.child(paint(grid, "#BAC8D560"))
    .child(div().absolute().left(0).h_full().w(1).bg(ink.dim))
    .child(div().absolute().top("100%").h(1).w_full().bg(ink.dim));
  drawSeries(chart, [{ segments: graph.rx, color: ink.mint }, { segments: graph.tx, color: ink.violet }]);
  return chart;
}

function rateText(value) {
  return Number.isFinite(value) && value >= 0 ? `${bytes(value)}/s` : "—";
}

// Selection is local to this watch. Always render from the same snapshot
// as the labels and chart. Only attach a bounded page of native controls.
function interfacePicker(l, data, selected, ports, width, session) {
  const watch = session.watch;
  const rows = data.interfaces;
  const size = 4;
  const pages = Math.ceil(rows.length / size);
  const open = watch.nicPage != null;
  const page = Math.min(watch.nicPage ?? 0, pages - 1);
  const caption = ports.length ? l.external + " · " + ports.join(" + ") : l.external;
  function update(cx, nextPage, id = watch.nic) {
    if (session.watch !== watch || watch.offline) return;
    watch.nic = id;
    watch.nicPage = nextPage;
    cx.notify();
  }
  const current = selected?.name ?? caption;
  const box = v_flex().min_w(0).gap(3);
  const head = h_flex().items_center().gap(6).min_w(0)
    .child(div().id("nic-current").min_w(0).flex_1().truncate().text_color(ink.muted)
      .text_size(12).tooltip(current).child(current))
    .child(action("nic-menu", open ? l.close : l.chooseNic, cx => {
      const start = selected ? Math.floor(rows.indexOf(selected) / size) : 0;
      update(cx, open ? null : start);
    }, "switch", open ? l.close : l.interfaces, ink.mint));
  box.child(head);
  if (!open) return box;
  function option(id, row, label, key) {
    const active = (selected?.id ?? null) === id;
    const rx = rateText(row.rx), tx = rateText(row.tx);
    const hint = [label, row.port ? l.included : "", l.rx + " " + rx, l.tx + " " + tx]
      .filter(Boolean).join(" · ");
    const item = h_flex().id(key).min_w(0).items_center().gap(5).h(27).px(5)
      .rounded(5).text_size(12).role("button").accessibility_label(hint).tooltip(hint)
      .cursor_pointer().hover(s => s.bg(ink.hover)).on_click((_, cx) => update(cx, null, id));
    if (active) item.bg(ink.tile).child(icon("check", ink.mint, 14));
    item.child(div().flex_1().min_w(0).truncate().text_color(active ? ink.mint : ink.text).child(label));
    if (width >= 320) {
      item.child(div().whitespace_nowrap().text_color(ink.mint).child("↓ " + rx))
        .child(div().whitespace_nowrap().text_color(ink.violet).child("↑ " + tx));
    }
    return item;
  }
  box.child(option(null, data, caption, "nic-external"));
  rows.slice(page * size, (page + 1) * size).forEach((row, i) => {
    box.child(option(row.id, row, row.name, "nic-" + i));
  });
  if (pages > 1) box.child(h_flex().items_center().justify_center().gap(4)
    .child(action("nic-prev", l.previous, page ? cx => update(cx, page - 1) : null, "previous"))
    .child(div().text_size(12).text_color(ink.muted).child(`${page + 1} / ${pages}`))
    .child(action("nic-next", l.next, page + 1 < pages ? cx => update(cx, page + 1) : null, "next")));
  return box;
}

function network(l, data, width, wide, session) {
  const rows = data.interfaces ?? [];
  const selected = rows.find(row => row.id === session.watch?.nic);
  const ports = rows.filter(row => row.port).map(row => row.name);
  const source = selected ?? data;
  const graph = trend(source.history, width >= 540 ? 6 : width >= 380 ? 4 : width >= 300 ? 3 : 2);
  const title = div().font_semibold().text_size(wide ? 18 : 15).child(l.network);
  const label = (arrow, name, value, color) => {
    const rate = rateText(value);
    const text = width >= 510 ? `${name}  ${rate}` : rate;
    return h_flex().id(arrow).tooltip(name).items_center().gap(3).text_color(color)
      .font_semibold().whitespace_nowrap().text_size(wide ? 17 : width < 280 ? 12 : 14)
      .child(icon(arrow, color, wide ? 19 : 15)).child(text);
  };
  const pair = h_flex().items_center().flex_wrap().gap(width < 320 ? 8 : 20)
    .child(label("down", l.rx, source.rx, ink.mint))
    .child(label("up", l.tx, source.tx, ink.violet));
  const head = h_flex().flex_wrap().items_center().gap(6);
  if (wide) head.gap(28);
  else head.justify_between();
  const section = panel(wide).flex_none().py(wide ? 15 : 12).gap(8)
    .child(head.child(title).child(pair));
  if (rows.length) section.child(interfacePicker(l, data, selected, ports, width, session));
  if (!selected && !ports.length) {
    return section.child(div().text_size(12).text_color(ink.muted)
      .child(rows.length ? l.noPorts : l.noInterfaces));
  }
  if (graph.rx.length || graph.tx.length) return section.child(plot(graph, wide));
  return section.child(div().text_size(12).text_color(ink.muted).child(l.waiting));
}

export function overview(l, data, width, wide, session) {
  const narrow = width < 280;
  const meters = panel(wide).flex_none();
  if (wide) meters.flex_row().items_stretch().px(0);
  else meters.py(12).gap(10);
  const separator = () => div().flex_none().my(12).w(1).bg(ink.line);
  meters.child(meter("cpu", "CPU", data, ink.mint, wide, narrow));
  if (wide) meters.child(separator());
  meters.child(meter("memory", l.memory, data, ink.violet, wide, narrow));
  if (wide) meters.child(separator());
  meters.child(meter("disk", l.disk, data, ink.mint, wide, narrow));
  return v_flex().flex_none().min_w(0).gap(wide ? 12 : 0)
    .child(meters).child(network(l, data, width, wide, session));
}
