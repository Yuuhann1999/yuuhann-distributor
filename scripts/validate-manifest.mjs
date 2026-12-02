#!/usr/bin/env node
/**
 * Preflight validator for yuuhann-distributor manifests.
 * Pure Node.js (zero dependencies): validates media paths, MP4/MOV duration (ISO BMFF mvhd),
 * PNG/JPEG cover aspect ratios (3:4 / 4:3), title length limits (XHS <= 20, Douyin <= 30),
 * cliché CTA avoidance, and XHS off-platform contact warnings before launching Ego Lite.
 */
import fs from "node:fs";
import path from "node:path";

const CLICHE_CTA_RE = /(评论区聊聊|评论区告诉我|评论区见|评论区讨论|欢迎在评论区|记得点赞收藏|一键三连)/;

function utf16Len(str = "") {
  return Buffer.from(String(str), "utf16le").length / 2;
}

function readImageDimensions(filePath) {
  const fd = fs.openSync(filePath, "r");
  try {
    const buf = Buffer.alloc(65536);
    const bytes = fs.readSync(fd, buf, 0, buf.length, 0);
    if (bytes >= 24 && buf.readUInt32BE(0) === 0x89504e47) {
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), format: "png" };
    }
    if (bytes >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
      let offset = 2;
      while (offset + 9 < bytes) {
        if (buf[offset] !== 0xff) { offset++; continue; }
        const marker = buf[offset + 1];
        if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
          return {
            height: buf.readUInt16BE(offset + 5),
            width: buf.readUInt16BE(offset + 7),
            format: "jpeg",
          };
        }
        const segLen = buf.readUInt16BE(offset + 2);
        if (segLen < 2) break;
        offset += 2 + segLen;
      }
    }
    return null;
  } finally {
    fs.closeSync(fd);
  }
}

function readMp4DurationSec(filePath) {
  const stat = fs.statSync(filePath);
  const fd = fs.openSync(filePath, "r");
  try {
    const findBox = (start, end, targetType) => {
      let pos = start;
      const hdr = Buffer.alloc(16);
      while (pos + 8 <= end) {
        fs.readSync(fd, hdr, 0, 16, pos);
        let size = hdr.readUInt32BE(0);
        const type = hdr.toString("ascii", 4, 8);
        let headerSize = 8;
        if (size === 1) {
          size = Number(hdr.readBigUInt64BE(8));
          headerSize = 16;
        } else if (size === 0) {
          size = end - pos;
        }
        if (size < headerSize || pos + size > end) break;
        if (type === targetType) return { start: pos + headerSize, end: pos + size };
        pos += size;
      }
      return null;
    };

    const moov = findBox(0, stat.size, "moov");
    if (!moov) return null;
    const mvhd = findBox(moov.start, moov.end, "mvhd");
    if (!mvhd) return null;

    const buf = Buffer.alloc(36);
    fs.readSync(fd, buf, 0, 36, mvhd.start);
    const version = buf[0];
    if (version === 1) {
      const timescale = buf.readUInt32BE(20);
      const duration = Number(buf.readBigUInt64BE(24));
      return timescale ? duration / timescale : null;
    } else {
      const timescale = buf.readUInt32BE(12);
      const duration = buf.readUInt32BE(16);
      return timescale ? duration / timescale : null;
    }
  } finally {
    fs.closeSync(fd);
  }
}

export function validateManifest(manifest, platforms = ["douyin", "xhs"]) {
  const errors = [];
  const warnings = [];
  const info = {};

  if (!manifest.video || !fs.existsSync(manifest.video)) {
    errors.push(`Video file missing: ${manifest.video || "(empty)"}`);
  } else {
    const stat = fs.statSync(manifest.video);
    const dur = readMp4DurationSec(manifest.video);
    info.videoSizeMB = +(stat.size / (1024 * 1024)).toFixed(2);
    info.durationSec = dur ? +dur.toFixed(2) : null;
    if (platforms.includes("douyin") && dur && dur > 900.1) {
      errors.push(`DOUYIN_DURATION_LIMIT: video is ${dur.toFixed(1)}s (> 900.1s Douyin limit)`);
    }
  }

  const checkCover = (label, filePath, expectedRatio, tol = 0.08) => {
    if (!filePath) return;
    if (!fs.existsSync(filePath)) {
      errors.push(`Cover missing (${label}): ${filePath}`);
      return;
    }
    const dim = readImageDimensions(filePath);
    if (!dim) {
      warnings.push(`Could not parse dimensions for ${label}: ${filePath}`);
      return;
    }
    const ratio = dim.width / dim.height;
    info[label] = `${dim.width}x${dim.height} (${ratio.toFixed(2)})`;
    if (Math.abs(ratio - expectedRatio) > tol) {
      warnings.push(`Cover ${label} ratio is ${ratio.toFixed(2)} (${dim.width}x${dim.height}), expected ~${expectedRatio.toFixed(2)}`);
    }
  };

  if (manifest.cover3x4) checkCover("cover3x4", manifest.cover3x4, 0.75);
  if (manifest.cover4x3) checkCover("cover4x3", manifest.cover4x3, 4 / 3);

  if (platforms.includes("xhs")) {
    const xhs = manifest.xhs || {};
    const tLen = utf16Len(xhs.title || "");
    if (!xhs.title) errors.push("xhs.title is required");
    else if (tLen > 20) errors.push(`xhs.title exceeds 20 chars (${tLen}/20): "${xhs.title}"`);
    if (!xhs.body || xhs.body.trim().length < 20) {
      warnings.push("xhs.body is empty or very short — Xiaohongshu relies on concise SEO summary copy for search & saves.");
    }
    if (CLICHE_CTA_RE.test(xhs.body || "")) {
      warnings.push("xhs.body contains cliché CTA phrasing (e.g. 评论区聊聊/告诉我) — remove it to keep copy clean.");
    }
    if (/(qq\.com|@|微信|vx|v信|加我)/i.test(xhs.body || "")) {
      warnings.push("xhs.body contains potential off-platform contact keywords (email/WeChat/QQ), which may trigger XHS throttling.");
    }
    if (!Array.isArray(xhs.topics) || xhs.topics.length === 0) {
      warnings.push("xhs.topics is empty — recommend 5–8 real topic entities.");
    }
  }

  if (platforms.includes("douyin")) {
    const dy = manifest.douyin || {};
    const tLen = (dy.title || "").length;
    if (!dy.title) errors.push("douyin.title is required");
    else if (tLen > 30) errors.push(`douyin.title exceeds 30 chars (${tLen}/30): "${dy.title}"`);
    if ((dy.body || "").trim().length > 0) {
      warnings.push("douyin.body is non-empty — Douyin prefers tags-only description (set body to empty string).");
    }
    if (CLICHE_CTA_RE.test(dy.body || "")) {
      warnings.push("douyin.body contains cliché CTA phrasing — remove it.");
    }
    if (!Array.isArray(dy.topics) || dy.topics.length < 1 || dy.topics.length > 5) {
      warnings.push(`douyin.topics should have 1–5 items (currently ${dy.topics?.length || 0}).`);
    }
  }

  return { ok: errors.length === 0, errors, warnings, info };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const file = process.argv[2];
  if (!file) {
    console.error("Usage: node validate-manifest.mjs <manifest.json> [douyin,xhs]");
    process.exit(2);
  }
  const platforms = (process.argv[3] || "douyin,xhs").split(",").map((s) => s.trim()).filter(Boolean);
  const manifest = JSON.parse(fs.readFileSync(path.resolve(file), "utf8"));
  const result = validateManifest(manifest, platforms);
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.ok ? 0 : 1);
}
