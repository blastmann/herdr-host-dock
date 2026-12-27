// Small recording double. Exercising the real constructors is separately
// required via scripts/check-host-dock.mjs. This does not simulate layout.
function element(type, extra = {}) {
  const target = { type, ...extra, attrs: {}, nodes: [], attached: false };
  const proxy = new Proxy(target, {
    get(obj, key) {
      if (Object.hasOwn(obj, key)) return obj[key];
      return (...args) => {
        if (obj.attached) throw new Error(`Changed attached ${type}`);
        if (key === "child" || key === "children") {
          for (const child of key === "child" ? args : args[0]) {
            if (typeof child !== "string") {
              if (child.attached) throw new Error("Reused element");
              child.attached = true;
            }
            obj.nodes.push(child);
          }
        } else {
          obj.attrs[key] = args[0] ?? true;
        }
        return proxy;
      };
    },
  });
  return proxy;
}

export class View {}
export const h_flex = () => element("row");
export const v_flex = () => element("column");
export const div = () => element("div");
export const svg = source => element("svg", { source });
export const paint_path = (path, color) => element("path", { path, color });

function geometry(type, width) {
  return {
    type, width, points: [],
    move_to(...point) { this.points.push(point); return this; },
    line_to(...point) { this.points.push(point); return this; },
    dash_array(values) { this.dashes = values; return this; },
    close() { this.closed = true; return this; },
    build() { return this; },
  };
}
export const PathBuilder = { stroke: width => geometry("stroke", width), fill: () => geometry("fill") };
