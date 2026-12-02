#!/usr/bin/env node
/**
 * Xiaohongshu (小红书) automated draft filler via Ego Lite (`ego-browser nodejs`).
 * NEVER clicks the final Publish button (`发布` / `发布笔记`); mounts a capture-phase
 * safety guard and leaves the verified tab open for human review & manual publish.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { validateManifest } from "./validate-manifest.mjs";

const manifestPath = process.argv[2];
if (!manifestPath) {
  console.error("Usage: node publish-xhs.mjs <manifest.json>");
  process.exit(2);
}

const absManifest = path.resolve(manifestPath);
const manifest = JSON.parse(fs.readFileSync(absManifest, "utf8"));
const check = validateManifest(manifest, ["xhs"]);
if (!check.ok) {
  console.error("[XHS Preflight Failed]", JSON.stringify(check, null, 2));
  process.exit(1);
}
if (check.warnings.length) {
  console.warn("[XHS Preflight Warnings]", check.warnings);
}

const outDir = manifest.verifyDir || "/tmp/yuuhann-distributor";
fs.mkdirSync(outDir, { recursive: true });

const payload = {
  video: path.resolve(manifest.video),
  cover3x4: manifest.cover3x4 ? path.resolve(manifest.cover3x4) : null,
  cover4x3: manifest.cover4x3 ? path.resolve(manifest.cover4x3) : null,
  xhsCover: manifest.xhs?.cover ? path.resolve(manifest.xhs.cover) : null,
  preferRatio: manifest.xhs?.coverRatio || "3:4", // Always default to 3:4 portrait cover on Xiaohongshu
  title: manifest.xhs.title,
  body: manifest.xhs.body || "",
  topics: manifest.xhs.topics || [],
  original: manifest.xhs.original !== false,
  outDir,
};

const egoScript = `
const P = ${JSON.stringify(payload)};
const task = await taskSpace("yuuhann-xhs-draft-" + Date.now());
const page = task.page("p1");

await page.goto("https://creator.xiaohongshu.com/publish/publish?from=menu&target=video", { timeout: 30000 });
await page.waitForTimeout(3000);

// Verify authenticated session
const curUrl = await page.url();
if (/login/i.test(curUrl)) {
  console.error(JSON.stringify({ ok: false, blocker: "AUTH_REQUIRED", url: curUrl }));
  await task.finish({ keep: ["p1"] });
  process.exit(1);
}

// Arm capture-phase publish safety guard
await page.evaluate(() => {
  window.__yuuhannPublishGuard = { armed: true, blocked: 0 };
  document.addEventListener("click", (e) => {
    const btn = e.target?.closest?.('button, [role="button"]');
    const txt = (btn?.innerText || "").trim();
    if (/^(发布|发布笔记|立即发布)$/.test(txt)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      window.__yuuhannPublishGuard.blocked++;
      console.warn("[YUUHANN GUARD] Blocked final publish click:", txt);
    }
  }, true);
});

// 1. Upload video
await page.setInputFiles('loc=css:input.upload-input[type="file"]', P.video);
let uploaded = false;
for (let i = 0; i < 90; i++) {
  await page.waitForTimeout(2000);
  const st = await page.evaluate(() => {
    const t = document.body.innerText;
    const hasTitle = !!document.querySelector('input[placeholder*="标题"]');
    const uploading = /上传中|取消上传|转码中|正在上传/.test(t);
    const done = /上传成功|重新上传|替换视频/.test(t);
    return { hasTitle, uploading, done };
  });
  if (st.hasTitle && st.done && !st.uploading) {
    uploaded = true;
    break;
  }
}
if (!uploaded) {
  console.error(JSON.stringify({ ok: false, blocker: "UPLOAD_TIMEOUT" }));
  await task.finish({ keep: ["p1"] });
  process.exit(1);
}

// Activate foreground focus so TipTap suggestion timers never throttle
await page.cdp("Page.bringToFront");
await page.cdp("Emulation.setFocusEmulationEnabled", { enabled: true });

// 2. Fill title (<= 20 chars)
const titleSel = 'loc=css:input[placeholder*="填写标题"]';
await page.evaluate(() => {
  const el = document.querySelector('input[placeholder*="填写标题"]');
  if (el) el.scrollIntoView({ behavior: "instant", block: "center" });
});
await page.waitForTimeout(300);
await page.fill(titleSel, P.title);
await page.waitForTimeout(300);

// 3. Clear & fill SEO prose body line-by-line (never intercepted by sticky publish bar)
async function focusEditorEnd() {
  await page.evaluate(() => {
    const ed = document.querySelector(".tiptap.ProseMirror");
    if (!ed) return;
    ed.scrollIntoView({ behavior: "instant", block: "center" });
    ed.focus();
    const r = document.createRange();
    r.selectNodeContents(ed);
    r.collapse(false);
    const s = window.getSelection();
    s.removeAllRanges();
    s.addRange(r);
  });
}

await page.evaluate(() => {
  const ed = document.querySelector(".tiptap.ProseMirror");
  if (ed) {
    ed.scrollIntoView({ behavior: "instant", block: "center" });
    ed.focus();
  }
});
await page.waitForTimeout(200);
await page.keyboard.down("Meta");
await page.keyboard.press("a");
await page.keyboard.up("Meta");
await page.keyboard.press("Backspace");
await page.waitForTimeout(250);

if (P.body && P.body.trim()) {
  const lines = P.body.replace(/\\r\\n/g, "\\n").split("\\n");
  for (const line of lines) {
    if (line) await page.cdp("Input.insertText", { text: line });
    await page.keyboard.press("Enter");
    await page.waitForTimeout(50);
  }
  await page.keyboard.press("Enter");
  await page.waitForTimeout(350);
}

// 4. Add real clickable topic entities one by one
const topicResults = [];
for (const rawTopic of P.topics) {
  const compact = String(rawTopic).replace(/^#/, "").replace(/\\s+/g, "");
  if (!compact) continue;
  await focusEditorEnd();
  await page.waitForTimeout(150);
  await page.evaluate(() => {
    const btn = document.querySelector("button.contentBtn.topic-btn");
    if (btn) btn.click();
  });
  await page.waitForTimeout(350);
  await focusEditorEnd();
  await page.cdp("Input.insertText", { text: compact });

  let picked = null;
  for (let w = 0; w < 22; w++) {
    await page.waitForTimeout(300);
    picked = await page.evaluate(({ target, allowPrefix }) => {
      const norm = (s) => (s || "").replace(/^#/, "").replace(/\\s+/g, "").toLowerCase();
      const tNorm = norm(target);
      const items = Array.from(document.querySelectorAll('#creator-editor-topic-container .item')).filter((el) => el.offsetWidth > 0);
      if (!items.length) return null;
      const getName = (el) => (el.querySelector(".name") || el).textContent?.trim() || "";
      // Strict exact match first (avoids clicking stale default recommendations like #AI漫剧howto before search resolves!)
      const exact = items.find((el) => norm(getName(el)) === tNorm);
      if (exact) {
        exact.click();
        return getName(exact);
      }
      if (allowPrefix) {
        const partial = items.find((el) => norm(getName(el)).includes(tNorm) || tNorm.includes(norm(getName(el))));
        if (partial) {
          partial.click();
          return getName(partial);
        }
      }
      return null;
    }, { target: compact, allowPrefix: w >= 12 });
    if (picked) break;
  }
  topicResults.push({ requested: rawTopic, picked });
  await page.waitForTimeout(350);
}

// 5. Upload custom 3:4 cover & explicitly switch crop ratio via left sidebar 「裁剪」 -> 「3:4」 -> 「完成」
let chosenCover = P.xhsCover;
if (!chosenCover) {
  if (P.preferRatio === "4:3" && P.cover4x3) chosenCover = P.cover4x3;
  else chosenCover = P.cover3x4 || P.cover4x3;
}
let cropRatioResult = { skipped: true };

if (chosenCover) {
  await page.evaluate(() => {
    const el = document.querySelector(".default.row, .default.column");
    if (el) el.scrollIntoView({ behavior: "instant", block: "center" });
  });
  await page.waitForTimeout(400);
  await page.hover('loc=css:.default.row, .default.column', { label: "Hover cover preview" });
  await page.waitForTimeout(400);
  await page.click('loc=css:.cover-edit-entry', { label: "Open XHS cover editor" });
  await page.waitForTimeout(1500);

  // Switch to 上传封面 tab if exposed (older/alternate XHS UI)
  await page.evaluate(() => {
    const tab = Array.from(document.querySelectorAll("div, span, button")).find(
      (e) => e.textContent?.trim() === "上传封面" && e.offsetWidth > 0
    );
    if (tab) tab.click();
  });
  await page.waitForTimeout(600);

  await page.setInputFiles('loc=css:input[type="file"][accept*="image"]', chosenCover);
  await page.waitForTimeout(2800);

  // Explicitly click left sidebar 「裁剪」 -> select target ratio (default 「3:4」) so horizontal videos don't crop 3:4 covers!
  const targetRatio = P.preferRatio === "4:3" ? "4:3" : "3:4";
  const clickedCropTab = await page.evaluate(() => {
    const candidates = Array.from(document.querySelectorAll("div, span, button, li")).filter(
      (el) => el.textContent?.trim() === "裁剪" && el.offsetWidth > 0 && el.offsetHeight > 0
    );
    // Pick deepest/clickable sidebar tab item
    candidates.sort((a, b) => a.innerText.length - b.innerText.length);
    const el = candidates[0];
    if (!el) return false;
    (el.closest('button, li, [role="tab"], [class*="menu"], [class*="tab"], [class*="item"]') || el).click();
    return true;
  });
  await page.waitForTimeout(900);

  const clickedRatio = await page.evaluate((ratioText) => {
    const candidates = Array.from(document.querySelectorAll("div, span, button")).filter(
      (el) => el.textContent?.trim() === ratioText && el.offsetWidth > 0 && el.offsetHeight > 0
    );
    candidates.sort((a, b) => a.innerText.length - b.innerText.length);
    const el = candidates[0];
    if (!el) return false;
    // Click the ratio card wrapper (which contains the outline box + "3:4" label)
    const card = el.parentElement && el.parentElement.offsetHeight >= 40 ? el.parentElement : el;
    card.click();
    el.click();
    return true;
  }, targetRatio);
  await page.waitForTimeout(900);
  cropRatioResult = { targetRatio, clickedCropTab, clickedRatio };

  await page.click('loc=role:button[name="完成"]', { label: "Confirm 3:4 cover" });
  await page.waitForTimeout(2500);
}

// 6. Enable 原创声明 if requested
if (P.original) {
  await page.evaluate(() => {
    const rows = Array.from(document.querySelectorAll("div")).filter(
      (d) => d.innerText?.includes("原创声明") && d.innerText.length < 60
    );
    rows.sort((a, b) => a.innerText.length - b.innerText.length);
    const row = rows.find((r) => r.querySelector('.d-switch, [role="switch"], input[type="checkbox"]')) || rows[0];
    if (row) {
      row.scrollIntoView({ behavior: "instant", block: "center" });
      const already = !!row.querySelector('.checked, [aria-checked="true"], input:checked');
      if (!already) {
        const sw = row.querySelector('.d-switch, [role="switch"], input[type="checkbox"], .d-switch-simulator');
        if (sw) sw.click();
      }
    }
  });
  await page.waitForTimeout(1200);

  const hasOrigDialog = await page.evaluate(() => {
    const has = /声明原创|原创声明须知|本人承诺/.test(document.body.innerText);
    if (has) {
      const cbs = Array.from(document.querySelectorAll('.d-modal input[type="checkbox"], [role="dialog"] input[type="checkbox"], .d-checkbox-simulator')).filter((el) => el.offsetWidth > 0);
      cbs.forEach((cb) => cb.click());
    }
    return has;
  });
  if (hasOrigDialog) {
    await page.waitForTimeout(500);
    await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll("button")).find((b) => /声明原创/.test(b.innerText.trim()) && b.offsetWidth > 0);
      if (btn) btn.click();
    });
    await page.waitForTimeout(1200);
  }
}

// 7. Capture verification screenshots & collect read-only evidence
await page.evaluate(() => {
  Array.from(document.querySelectorAll("*")).forEach((el) => {
    if (el.scrollHeight > el.clientHeight + 100) el.scrollTop = 0;
  });
  window.scrollTo(0, 0);
});
await page.waitForTimeout(400);
const shotTop = P.outDir + "/xhs_verify_top.png";
await page.screenshot({ path: shotTop });

await page.evaluate(() => {
  const el = document.querySelector('input[placeholder*="填写标题"]');
  if (el) el.scrollIntoView({ behavior: "instant", block: "start" });
});
await page.waitForTimeout(400);
const shotBody = P.outDir + "/xhs_verify_body.png";
await page.screenshot({ path: shotBody });

const evidence = await page.evaluate(() => {
  const title = document.querySelector('input[placeholder*="填写标题"]')?.value || "";
  const ed = document.querySelector(".tiptap.ProseMirror");
  const entities = Array.from(ed?.querySelectorAll("a.tiptap-topic, [data-topic]") || []).map((e) => e.textContent?.trim());
  return {
    title,
    bodyLength: (ed?.innerText || "").length,
    entityCount: entities.length,
    entities,
    guard: window.__yuuhannPublishGuard,
  };
});

// KEEP TAB OPEN so user can review & manually click 发布!
await task.finish({ keep: ["p1"] });

console.log(JSON.stringify({
  ok: true,
  platform: "xiaohongshu",
  finalPublishClicked: false,
  chosenCover,
  cropRatioResult,
  topicResults,
  evidence,
  screenshots: [shotTop, shotBody],
}, null, 2));
`;

const res = spawnSync("ego-browser", ["nodejs"], {
  input: egoScript,
  encoding: "utf8",
  maxBuffer: 10 * 1024 * 1024,
});
process.stdout.write(res.stdout || "");
process.stderr.write(res.stderr || "");
process.exit(res.status ?? 1);
