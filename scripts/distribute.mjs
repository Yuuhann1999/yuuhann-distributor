#!/usr/bin/env node
/**
 * Unified dual-platform distributor for Yuuhann (Douyin + Xiaohongshu) via Ego Lite.
 * Usage:
 *   node scripts/distribute.mjs <manifest.json> [--platform all|xhs|douyin] [--dry-run]
 *
 * Runs strict preflight validation first, then drives each selected platform serially
 * to a verified draft state with capture-phase final-publish guards armed.
 * NEVER clicks the final Publish button automatically.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validateManifest } from "./validate-manifest.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const args = process.argv.slice(2);
const manifestArg = args.find((a) => !a.startsWith("--"));
const platFlagIdx = args.indexOf("--platform");
const platformOpt = platFlagIdx >= 0 ? args[platFlagIdx + 1] : "all";
const dryRun = args.includes("--dry-run");

if (!manifestArg) {
  console.error("Usage: node scripts/distribute.mjs <manifest.json> [--platform all|xhs|douyin] [--dry-run]");
  process.exit(2);
}

const platforms = platformOpt === "all"
  ? ["douyin", "xhs"]
  : platformOpt.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);

const allowed = new Set(["douyin", "xhs"]);
for (const p of platforms) {
  if (!allowed.has(p)) {
    console.error(`Unsupported platform "${p}". Supported: douyin, xhs, all`);
    process.exit(2);
  }
}

const absManifest = path.resolve(manifestArg);
const manifest = JSON.parse(fs.readFileSync(absManifest, "utf8"));

console.log(`[yuuhann-distributor] Preflight validating for: ${platforms.join(", ")} ...`);
const check = validateManifest(manifest, platforms);
console.log(JSON.stringify(check, null, 2));

if (!check.ok) {
  console.error("[yuuhann-distributor] Preflight failed. Fix errors above before browser run.");
  process.exit(1);
}
if (dryRun) {
  console.log("[yuuhann-distributor] Dry-run passed.");
  process.exit(0);
}

const results = {};
for (const p of platforms) {
  const script = path.join(__dirname, p === "xhs" ? "publish-xhs.mjs" : "publish-douyin.mjs");
  console.log(`\n[yuuhann-distributor] Running ${p} draft runner ...`);
  const run = spawnSync("node", [script, absManifest], { encoding: "utf8" });
  if (run.stderr) process.stderr.write(run.stderr);
  const out = (run.stdout || "").trim();
  const jsonStart = out.indexOf("{");
  try {
    results[p] = jsonStart >= 0 ? JSON.parse(out.slice(jsonStart)) : { ok: run.status === 0, rawStdout: out };
  } catch {
    results[p] = { ok: run.status === 0, rawStdout: out };
  }
  console.log(`[yuuhann-distributor] ${p} finished (exit=${run.status})`);
}

console.log("\n=== DISTRIBUTION SUMMARY (FINAL PUBLISH NOT CLICKED) ===");
console.log(JSON.stringify(results, null, 2));
