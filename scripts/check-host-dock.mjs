// Run each native check in a fresh app home, from the same bytes used for ZIPs.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { statusKeys } from "../mods/host-dock/status.js";
import { bundle, outputDirectory } from "./bundle.mjs";
import { archive } from "./zip.mjs";

const release = bundle("release");
const preview = bundle("preview");
if (process.argv.includes("--packages")) {
  for (const mod of [release, preview]) {
    const zip = readFileSync(join(outputDirectory("dist"), mod.filename));
    if (!zip.equals(archive(mod))) throw new Error("Package mismatch: " + mod.filename);
  }
}

function checkNative({ id, files }) {
  const root = mkdtempSync(join(outputDirectory(".checks"), id + "-"));
  function folder(name) {
    const path = join(root, name);
    mkdirSync(path, { recursive: true });
    return path;
  }
  const env = {
    HOME: root, USERPROFILE: root,
    HERDR_APP_HOME: folder("app"), HERDR_HOME: folder("core"),
    HERDR_APP_NO_UPDATE: "1",
    XDG_CONFIG_HOME: folder("config"), XDG_DATA_HOME: folder("data"),
    XDG_CACHE_HOME: folder("cache"), XDG_STATE_HOME: folder("state"),
    APPDATA: folder("roaming"), LOCALAPPDATA: folder("local"),
    TMPDIR: root, TEMP: root, TMP: root,
  };
  for (const key of ["PATH", "SystemRoot", "WINDIR", "PATHEXT", "ComSpec", "LANG"]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  const directory = folder(join("app", "mods", id));
  for (const [name, text] of files) writeFileSync(join(directory, name), text, { flag: "wx" });
  const check = spawnSync("herdr-app", ["check", directory], {
    cwd: root, env, encoding: "utf8", timeout: 30_000, windowsHide: true,
  });
  if (check.error) throw check.error;
  if (check.status !== 0 || check.stderr.trim()) {
    throw new Error(check.stderr.trim() || check.stdout.trim() || "Native check failed");
  }
}

for (const mod of [release, preview]) {
  checkNative(mod);
  console.log(`${mod.id} · native first frame passed`);
}

// A separate test copy exercises chart paths, localized logs and status rows.
// Neither archive includes the test entry. Use the release asset root here.
const views = new Map(release.files);
views.set("main.js", readFileSync(new URL("./check-views.js", import.meta.url), "utf8"));
views.set("demo.js", preview.files.get("demo.js"));
checkNative({ id: release.id, files: views });
console.log(`8 synthetic views and ${statusKeys.length} compact statuses passed`);
