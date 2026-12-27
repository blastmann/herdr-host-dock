import { lstatSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const root = fileURLToPath(new URL("../", import.meta.url));
const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error("Expected a numeric release version");

// The complete allowlist. Never enumerate a mod directory or copy a previous build.
const icons = [
  "ban", "bolt", "check", "clock", "create", "done", "down", "exit", "failed",
  "first", "hourglass", "last", "lock", "logs", "moon", "next", "pause", "play",
  "previous", "question", "refresh", "reload", "retry", "server", "stop", "switch",
  "trash", "up", "warning",
].map(name => name + ".svg");
const shared = [
  "controls.js", "display-metrics.js", "language.js", "model.js",
  "resources.js", "status.js", "ui.js", ...icons,
];
const entry = ["main.js", "mod.json", "picker.js", "session.js"];
const release = [...entry, "collector.js", "logs.js", "metrics.js", "workloads.js"];
const preview = [...entry, "demo.js"];

function source(dir, name) {
  const path = join(dir, name);
  if (!lstatSync(path).isFile()) throw new Error("Expected a regular file: " + name);
  return readFileSync(path, "utf8").replaceAll("\r\n", "\n");
}

// Refuse symlinks and directory junctions for both inputs and output folders.
function directory(path) {
  if (!lstatSync(path).isDirectory()) throw new Error("Expected a regular directory");
  return path;
}

export function outputDirectory(name) {
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  return directory(dir);
}

export function bundle(variant) {
  if (!["release", "preview"].includes(variant)) throw new Error("Expected release or preview");
  const dev = variant === "preview";
  const id = dev ? "host-dock-dev" : "host-dock";
  const mod = directory(join(directory(join(root, "mods")), "host-dock"));
  const files = new Map();
  for (const name of [...shared, ...(dev ? preview : release)].sort()) {
    const overlay = dev && preview.includes(name);
    let text = source(overlay ? directory(join(root, "preview")) : mod, name);
    // Flatten only the preview's imports. Keep production sources untouched.
    if (overlay) text = text.replaceAll('from "../mods/host-dock/', 'from "./');
    if (dev && name === "controls.js") text = text.replace("mods/host-dock/", "mods/host-dock-dev/");
    files.set(name, text);
  }
  return { id, files, filename: `${id}-v${version}.zip` };
}
