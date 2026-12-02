#!/usr/bin/env node
/**
 * Douyin (抖音) automated draft filler via Ego Lite (`ego-browser nodejs`).
 * NEVER clicks the final Publish button (`发布`); mounts a capture-phase safety guard,
 * uploads video + 3:4 & 4:3 custom covers + title + optional body + 1-5 real topic entities
 * + optional collection (合集), captures verification screenshots, and leaves the tab open.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { validateManifest } from "./validate-manifest.mjs";

const manifestPath = process.argv[2];
if (!manifestPath) {
  console.error("Usage: node publish-douyin.mjs <manifest.json>");
  process.exit(2);
}

const absManifest = path.resolve(manifestPath);
const manifest = JSON.parse(fs.readFileSync(absManifest, "utf8"));
const check = validateManifest(manifest, ["douyin"]);
if (!check.ok) {
  console.error("[Douyin Preflight Failed]", JSON.stringify(check, null, 2));
  process.exit(1);
}
if (check.warnings.length) {
  console.warn("[Douyin Preflight Warnings]", check.warnings);
}

const outDir = manifest.verifyDir || "/tmp/yuuhann-distributor";
fs.mkdirSync(outDir, { recursive: true });

const payload = {
  video: path.resolve(manifest.video),
  cover3x4: manifest.cover3x4 ? path.resolve(manifest.cover3x4) : null,
  cover4x3: manifest.cover4x3 ? path.resolve(manifest.cover4x3) : null,
  title: manifest.douyin.title,
  body: manifest.douyin.body || "",
  topics: (manifest.douyin.topics || []).slice(0, 5),
  collection: manifest.douyin.collection || "",
  outDir,
};

const egoScript = `
const P = ${JSON.stringify(payload)};
const task = await taskSpace("yuuhann-douyin-draft-" + Date.now());
const page = task.page("p1");

await page.goto("https://creator.douyin.com/creator-micro/content/upload", { timeout: 30000 });
await page.waitForTimeout(3000);

const curUrl = await page.url();
if (/login|passport/i.test(curUrl)) {
  console.error(JSON.stringify({ ok: false, blocker: "AUTH_REQUIRED", url: curUrl }));
  await task.finish({ keep: ["p1"] });
  process.exit(1);
}

// Arm capture-phase safety guard blocking any final 发布 click
await page.evaluate(() => {
  window.__yuuhannPublishGuard = { armed: true, blocked: 0 };
  document.addEventListener("click", (e) => {
    const btn = e.target?.closest?.('button, [role="button"]');
    const txt = (btn?.innerText || "").trim();
    if (/^(发布|立即发布|定时发布)$/.test(txt)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      window.__yuuhannPublishGuard.blocked++;
      console.warn("[YUUHANN GUARD] Blocked final Douyin publish click:", txt);
    }
  }, true);
});

// Discard any stale unpublished-video prompt if visible
await page.evaluate(() => {
  const discard = Array.from(document.querySelectorAll("button")).find(
    (b) => /取消|放弃|重新上传/.test(b.innerText.trim()) && b.offsetWidth > 0 && /未发布|继续编辑/.test(document.body.innerText)
  );
  if (discard) discard.click();
});
await page.waitForTimeout(500);

// 1. Upload video
await page.setInputFiles('loc=css:input[type="file"][accept*="video"], input[type="file"]', P.video);
let uploaded = false;
for (let i = 0; i < 100; i++) {
  await page.waitForTimeout(2000);
  const st = await page.evaluate(() => {
    const t = document.body.innerText;
    const failed = /上传失败/.test(t);
    const hasTitle = !!document.querySelector('input[placeholder*="填写作品标题"]');
    const uploading = /上传中|取消上传|正在上传/.test(t);
    const done = /重新上传|上传成功|智能检测/.test(t);
    return { failed, hasTitle, uploading, done };
  });
  if (st.failed) {
    console.error(JSON.stringify({ ok: false, blocker: "UPLOAD_FAILED" }));
    await task.finish({ keep: ["p1"] });
    process.exit(1);
  }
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

await page.cdp("Page.bringToFront");
await page.cdp("Emulation.setFocusEmulationEnabled", { enabled: true });

// 2. Fill title (<= 30 chars) cleanly via focus + select all + Backspace + insertText
const titleInputSel = 'loc=css:input[placeholder*="填写作品标题"]';
await page.click(titleInputSel, { label: "Focus Douyin title input" });
await page.waitForTimeout(200);
await page.keyboard.down("Meta");
await page.keyboard.press("a");
await page.keyboard.up("Meta");
await page.keyboard.press("Backspace");
await page.waitForTimeout(150);
await page.cdp("Input.insertText", { text: P.title });
await page.waitForTimeout(400);

// 3. Fill optional body + 1-5 real #话题 entities
async function focusDescEnd() {
  await page.evaluate(() => {
    const ed = document.querySelector('.zone-container[contenteditable="true"], [data-placeholder*="添加作品简介"], .ace-line')?.closest?.('[contenteditable="true"]') || document.querySelector('[contenteditable="true"]');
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

await focusDescEnd();
await page.keyboard.down("Meta");
await page.keyboard.press("a");
await page.keyboard.up("Meta");
await page.keyboard.press("Backspace");
await page.waitForTimeout(250);

if (P.body && P.body.trim()) {
  await page.cdp("Input.insertText", { text: P.body.trim() + " " });
  await page.waitForTimeout(300);
}

const topicResults = [];
for (const rawTopic of P.topics) {
  const compact = String(rawTopic).replace(/^#/, "").replace(/\\s+/g, "");
  if (!compact) continue;
  await focusDescEnd();
  await page.waitForTimeout(150);

  // Click #添加话题 button
  await page.evaluate(() => {
    const btn = Array.from(document.querySelectorAll("div, span, button")).find(
      (el) => el.textContent?.trim() === "#添加话题" && el.offsetWidth > 0
    );
    if (btn) btn.click();
  });
  await page.waitForTimeout(350);
  await page.cdp("Input.insertText", { text: compact });

  let picked = null;
  for (let w = 0; w < 18; w++) {
    await page.waitForTimeout(300);
    picked = await page.evaluate((target) => {
      const norm = (s) => (s || "").replace(/^#/, "").replace(/\\s+/g, "").toLowerCase();
      const rows = Array.from(document.querySelectorAll('[class*="mention-suggest"] [class*="item"], [class*="hashtag"] [class*="item"], .semi-popover [class*="item"]')).filter((el) => el.offsetWidth > 0 && el.innerText.trim().length > 0 && el.innerText.trim().length < 80);
      if (!rows.length) return null;
      const exact = rows.find((el) => norm(el.innerText.split("\\n")[0]) === norm(target));
      const chosen = exact || rows[0];
      chosen.click();
      return chosen.innerText.split("\\n")[0].trim();
    }, compact);
    if (picked) break;
  }
  await page.keyboard.press("ArrowRight");
  await page.cdp("Input.insertText", { text: " " });
  topicResults.push({ requested: rawTopic, picked });
  await page.waitForTimeout(350);
}

// 4. Upload 3:4 Portrait & 4:3 Landscape covers if supplied
async function uploadDouyinCover(slotLabel, filePath) {
  if (!filePath) return { skipped: true };
  // Click 选择封面 / 竖封面 / 设置横封面
  const opened = await page.evaluate((label) => {
    const btn = Array.from(document.querySelectorAll("div, span, button")).find(
      (el) => el.textContent?.trim() === label && el.offsetWidth > 0
    );
    if (btn) {
      btn.scrollIntoView({ behavior: "instant", block: "center" });
      btn.click();
      return true;
    }
    return false;
  }, slotLabel);
  if (!opened) return { ok: false, reason: "trigger not found: " + slotLabel };
  await page.waitForTimeout(1600);

  // Switch to 上传封面 tab if present
  await page.evaluate(() => {
    const tab = Array.from(document.querySelectorAll("div, span, button")).find(
      (el) => el.textContent?.trim() === "上传封面" && el.offsetWidth > 0
    );
    if (tab) tab.click();
  });
  await page.waitForTimeout(800);

  await page.setInputFiles('loc=css:input[type="file"][accept*="image"]', filePath);
  await page.waitForTimeout(2600);

  // Click 完成 inside active cover modal
  await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll("button")).filter(
      (b) => b.innerText.trim() === "完成" && b.offsetWidth > 0
    );
    if (btns.length) btns[btns.length - 1].click();
  });
  await page.waitForTimeout(2200);
  return { ok: true, filePath };
}

const cover3x4Res = P.cover3x4 ? await uploadDouyinCover("选择封面", P.cover3x4) : { skipped: true };
const cover4x3Res = P.cover4x3 ? await uploadDouyinCover("设置横封面", P.cover4x3) : { skipped: true };

// 5. Optional: attach to one of Yuuhann's curated collections (合集)
let collectionRes = { skipped: true };
if (P.collection) {
  const openedCol = await page.evaluate(() => {
    const el = Array.from(document.querySelectorAll("div, span")).find(
      (e) => /请选择合集|添加至合集/.test(e.textContent?.trim() || "") && e.offsetWidth > 0
    );
    if (el) {
      el.scrollIntoView({ behavior: "instant", block: "center" });
      el.click();
      return true;
    }
    return false;
  });
  if (openedCol) {
    await page.waitForTimeout(1000);
    const selected = await page.evaluate((colName) => {
      const opt = Array.from(document.querySelectorAll('[role="option"], li, div, span')).find(
        (e) => e.textContent?.trim() === colName && e.offsetWidth > 0
      );
      if (opt) { opt.click(); return true; }
      return false;
    }, P.collection);
    collectionRes = { ok: selected, collection: P.collection };
    await page.waitForTimeout(600);
  } else {
    collectionRes = { ok: false, reason: "collection dropdown not found" };
  }
}

// 6. Ensure 不同时发布 selected
await page.evaluate(() => {
  const radio = Array.from(document.querySelectorAll("label, span, div")).find(
    (el) => el.textContent?.trim() === "不同时发布" && el.offsetWidth > 0
  );
  if (radio) radio.click();
});
await page.waitForTimeout(400);

// 7. Screenshots + read-only verification
await page.evaluate(() => window.scrollTo(0, 0));
await page.waitForTimeout(400);
const shotTop = P.outDir + "/douyin_verify_top.png";
await page.screenshot({ path: shotTop });

await page.evaluate(() => window.scrollTo(0, 800));
await page.waitForTimeout(400);
const shotBottom = P.outDir + "/douyin_verify_bottom.png";
await page.screenshot({ path: shotBottom });

const evidence = await page.evaluate(() => {
  const title = document.querySelector('input[placeholder*="填写作品标题"]')?.value || "";
  const mentions = Array.from(document.querySelectorAll('[data-mention="#"], [data-mention="activity"]')).map((e) => e.textContent?.trim());
  return { title, mentionCount: mentions.length, mentions, guard: window.__yuuhannPublishGuard };
});

// KEEP TAB OPEN so user reviews & manually clicks 发布!
await task.finish({ keep: ["p1"] });

console.log(JSON.stringify({
  ok: true,
  platform: "douyin",
  finalPublishClicked: false,
  topicResults,
  cover3x4Res,
  cover4x3Res,
  collectionRes,
  evidence,
  screenshots: [shotTop, shotBottom],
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
