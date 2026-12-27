import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parseServices, parseContainers, parseGuests } from "../mods/host-dock/workloads.js";
import { badge, issuesFirst, statusKeys, workload } from "../mods/host-dock/status.js";

function checkOrder(rows, expected) {
  assert.deepEqual(rows.map(row => [row.name, row.status]), expected);
  assert.deepEqual(rows.filter(row => row.issue).map(row => row.name), ["alert", "retry"]);
  assert.deepEqual(issuesFirst([...rows].reverse()), rows);
}

test("systemd ranks failures, running, transitions and inactive or completed jobs before pagination", () => {
  const rows = parseServices([
    "done.service loaded active exited", "zulu.service loaded active running",
    "cool.service loaded deactivating stop", "retry.service loaded activating auto-restart",
    "alpha.service loaded active running", "alert.service loaded failed failed",
    "away.service loaded inactive dead", "boot.service loaded activating start",
  ].join("\n"));
  checkOrder(rows, [
    ["alert", "failed"], ["retry", "restarting"], ["alpha", "running"], ["zulu", "running"],
    ["boot", "starting"], ["cool", "stopping"], ["away", "inactive"], ["done", "completed"],
  ]);
});

test("Docker health checks, graceful exits and pauses belong to distinct tiers", () => {
  const rows = parseContainers([
    "done\texited\tExited (0)", "retry\trestarting\tRestarting (1)",
    "web\trunning\tUp", "job\tpaused\tUp (Paused)", "cache\trunning\tUp (healthy)",
    "init\trunning\tUp (health: starting)", "alert\trunning\tUp (unhealthy)",
  ].map((entry, i) => String(i).repeat(64) + "\t" + entry).join("\n"));
  checkOrder(rows, [
    ["alert", "unhealthy"], ["retry", "restarting"], ["cache", "healthy"], ["web", "running"],
    ["init", "starting"], ["job", "paused"], ["done", "exited"],
  ]);
});

test("VM and LXC share a single tier and name ordering, with stable ties", () => {
  const rows = parseGuests(
    "VMID NAME STATUS\n1 done stopped\n2 zulu running\n3 job paused\n4 alert error",
    "VMID Status Lock Name\n5 starting init\n6 running alpha\n7 unknown retry\n8 stopped away",
  );
  checkOrder(rows, [
    ["alert", "unknown"], ["retry", "unknown"], ["alpha", "running"], ["zulu", "running"],
    ["init", "starting"], ["job", "paused"], ["away", "stopped"], ["done", "stopped"],
  ]);
  const ties = Object.freeze([workload("2", "Same", "running"), workload("1", "same", "healthy")]);
  assert.deepEqual(issuesFirst([...ties, workload("3", "z", "dead")]).slice(1), ties);
});

test("all 18 bilingual statuses ship distinct vector geometry, independent of filenames or tint", () => {
  const states = ["failed", "dead", "badExit", "unhealthy", "restarting", "unknown", "running", "healthy",
    "starting", "reloading", "stopping", "removing", "created", "paused", "completed", "exited", "stopped", "inactive"];
  assert.deepEqual(new Set(statusKeys), new Set(states));
  assert.equal(new Set(states.map(s => badge(s).icon)).size, states.length);
  assert.equal(new Set(states.map(s => badge(s).tone)).size, states.length);
  const outlines = new Set();
  for (const state of states) {
    const { icon, label } = badge(state);
    assert.match(label, /^[A-Za-z ]+$/);
    assert.match(badge(state, "zh").label, /[\u4e00-\u9fff]/);
    const svg = readFileSync(new URL(`../mods/host-dock/${icon}.svg`, import.meta.url), "utf8");
    assert.match(svg, /<(path|rect|circle) /);
    assert.doesNotMatch(svg, /<image|<script|href=|<text/);
    const geometry = [...svg.matchAll(/<(path|rect|circle)\b([^>]+)>/g)].map(([, shape, attrs]) =>
      [shape, ...[...attrs.matchAll(/\b(d|x|y|width|height|rx|cx|cy|r)="([^"]+)"/g)]
        .map(([, name, value]) => name + "=" + value.replace(/[\s,]/g, "")).sort()]);
    outlines.add(JSON.stringify(geometry));
  }
  assert.equal(outlines.size, states.length);
});
