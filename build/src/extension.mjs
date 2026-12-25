import { DatabaseSync } from "node:sqlite";
import { homedir } from "node:os";
import { join } from "node:path";

const ITEM_ID = "model-usage-speed";
const COMMAND_ID = "model-usage-status";
const REFRESH_MS = 5000;
const DAY_MS = 24 * 60 * 60 * 1000;
const ERROR_LOG_INTERVAL_MS = 5 * 60 * 1000;
const STYLE_RETRY_MS = 30000;

const CHIP_CSS = `
[data-extension-item="model-usage-speed"],
[data-extension-item$="/model-usage-speed"],
[data-extension-item$="/model-usage-speed"] span,
[data-extension-item$="/model-usage-speed"] svg {
  color: var(--color-foreground, #f2f2f2) !important;
  opacity: 1 !important;
}
[data-extension-item$="/model-usage-speed"] span {
  font-weight: 600 !important;
}
`;

let timer = null;
let styleTimer = null;
let lastPatchKey = "";
let lastErrorAt = 0;
let lastErrorMessage = "";
let electronModule;
let electronUnavailable = false;
const wiredContents = new WeakSet();
const injectedContents = new WeakSet();

function databasePath() {
  return join(homedir(), ".zcode", "cli", "db", "db.sqlite");
}

function shortModel(modelId) {
  const parts = String(modelId ?? "").split(":");
  return parts[parts.length - 1] || String(modelId ?? "");
}

function formatTps(value) {
  return Number.isFinite(value) && value > 0 ? `${value.toFixed(1)} tok/s` : null;
}

function formatSeconds(ms) {
  return Number.isFinite(ms) && ms >= 0 ? `${(ms / 1000).toFixed(1)}s` : null;
}

function formatAgo(timestamp) {
  const diff = Date.now() - timestamp;
  if (!Number.isFinite(diff) || diff < 0) return "刚刚";
  if (diff < 60_000) return "刚刚";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  return `${Math.floor(diff / 86_400_000)} 天前`;
}

function readLatestSpeed() {
  let db;
  try {
    db = new DatabaseSync(databasePath(), { readOnly: true });
    db.exec("PRAGMA busy_timeout = 2000");

    const row = db
      .prepare(
        `SELECT model_id, started_at, duration_ms, time_to_first_token_ms, output_tokens, reasoning_tokens
           FROM model_usage
          WHERE status = 'completed'
            AND output_tokens > COALESCE(reasoning_tokens, 0)
            AND duration_ms > time_to_first_token_ms
          ORDER BY started_at DESC
          LIMIT 1`
      )
      .get();
    if (!row) return null;

    const visibleOutput = Math.max(0, row.output_tokens - (row.reasoning_tokens || 0));
    const generationMs = Math.max(row.duration_ms - row.time_to_first_token_ms, 1000);
    const tps = (visibleOutput * 1000) / generationMs;

    const avg = db
      .prepare(
        `SELECT SUM(output_tokens - COALESCE(reasoning_tokens, 0)) * 1000.0 /
                SUM(CASE WHEN duration_ms - time_to_first_token_ms < 1000
                         THEN 1000 ELSE duration_ms - time_to_first_token_ms END) AS tps
           FROM model_usage
          WHERE model_id = ?
            AND status = 'completed'
            AND started_at > ?
            AND output_tokens > COALESCE(reasoning_tokens, 0)
            AND duration_ms > time_to_first_token_ms`
      )
      .get(row.model_id, Date.now() - DAY_MS);

    return {
      model: shortModel(row.model_id),
      tps,
      avgTps: avg?.tps,
      ttft: row.time_to_first_token_ms,
      startedAt: row.started_at
    };
  } finally {
    try {
      db?.close();
    } catch {
      // ignore close failures
    }
  }
}

function apply(ctx, patch) {
  const key = JSON.stringify(patch);
  if (key === lastPatchKey) return;
  lastPatchKey = key;
  ctx.slots.update(ITEM_ID, patch);
}

function refresh(ctx) {
  try {
    const info = readLatestSpeed();
    const text = info ? formatTps(info.tps) : null;
    if (!info || !text) {
      apply(ctx, { visible: false });
      return;
    }

    const tooltip = [info.model, `最近 ${text}`];
    const avgText = formatTps(info.avgTps);
    if (avgText) tooltip.push(`24h 均 ${avgText}`);
    const ttft = formatSeconds(info.ttft);
    if (ttft) tooltip.push(`首字 ${ttft}`);
    tooltip.push(formatAgo(info.startedAt));

    apply(ctx, { text, tooltip: tooltip.join(" · "), visible: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const now = Date.now();
    if (message !== lastErrorMessage || now - lastErrorAt > ERROR_LOG_INTERVAL_MS) {
      lastErrorMessage = message;
      lastErrorAt = now;
      ctx.log?.warn?.(`model usage status: ${message}`);
    }
  }
}

function injectChipStyle(webContents) {
  if (!webContents || injectedContents.has(webContents)) return;
  if (typeof webContents.insertCSS !== "function") return;
  injectedContents.add(webContents);
  webContents.insertCSS(CHIP_CSS).catch(() => injectedContents.delete(webContents));
}

async function styleChip(ctx) {
  if (electronUnavailable) return;
  if (!electronModule) {
    try {
      electronModule = await import("electron");
    } catch (error) {
      electronUnavailable = true;
      const message = error instanceof Error ? error.message : String(error);
      ctx.log?.warn?.(`model usage status: electron unavailable: ${message}`);
      return;
    }
  }

  const electron = electronModule?.default && typeof electronModule.default === "object"
    ? electronModule.default
    : electronModule;
  const BrowserWindow = electron?.BrowserWindow ?? electronModule?.BrowserWindow;
  if (!BrowserWindow) {
    electronUnavailable = true;
    return;
  }

  const targets = new Set();
  if (typeof electron?.webContents?.getAllWebContents === "function") {
    for (const webContents of electron.webContents.getAllWebContents()) targets.add(webContents);
  }
  for (const win of BrowserWindow.getAllWindows()) {
    if (win.webContents) targets.add(win.webContents);
  }

  for (const webContents of targets) {
    if (!webContents || webContents.isDestroyed?.()) continue;
    if (!wiredContents.has(webContents)) {
      wiredContents.add(webContents);
      webContents.on("did-finish-load", () => {
        injectedContents.delete(webContents);
        injectChipStyle(webContents);
      });
      webContents.on("destroyed", () => {
        wiredContents.delete(webContents);
        injectedContents.delete(webContents);
      });
    }
    injectChipStyle(webContents);
  }
}

export function activate(ctx) {
  if (timer) clearInterval(timer);
  if (styleTimer) clearInterval(styleTimer);
  lastPatchKey = "";
  ctx.commands.register(COMMAND_ID, () => refresh(ctx));
  refresh(ctx);
  styleChip(ctx).catch(() => {});
  timer = setInterval(() => refresh(ctx), REFRESH_MS);
  timer.unref?.();
  styleTimer = setInterval(() => styleChip(ctx).catch(() => {}), STYLE_RETRY_MS);
  styleTimer.unref?.();
}

export function deactivate() {
  if (timer) clearInterval(timer);
  if (styleTimer) clearInterval(styleTimer);
  timer = null;
  styleTimer = null;
  lastPatchKey = "";
}
