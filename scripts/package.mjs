import { createHash } from "node:crypto";
import { lstatSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { bundle, outputDirectory } from "./bundle.mjs";
import { archive } from "./zip.mjs";

const mod = bundle(process.argv[2]);
const bytes = archive(mod);
const path = join(outputDirectory("dist"), mod.filename);
const existing = lstatSync(path, { throwIfNoEntry: false });
if (existing) {
  if (!existing.isFile() || !readFileSync(path).equals(bytes)) {
    throw new Error(`Move the conflicting dist/${mod.filename} aside before rebuilding`);
  }
} else {
  writeFileSync(path, bytes, { flag: "wx" });
}
console.log(`dist/${mod.filename}  mods/${mod.id}/  ${mod.files.size} files`);
console.log("SHA-256", createHash("sha256").update(bytes).digest("hex"));
