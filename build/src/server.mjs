import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { queryUsage, queryStats, queryDay, RANGES } from "./db.mjs";

const SERVER_NAME = "zcode-model-usage";
const VERSION = "0.5.0";
const SURFACE_ID = "model-usage";
const PANEL_URI = `ui://${SERVER_NAME}/panel.html`;
const HTML_MIME = "text/html;profile=mcp-app";
const HERE = dirname(fileURLToPath(import.meta.url));

async function readPanelHtml() {
  return readFile(join(HERE, "ui", "panel.html"), "utf8");
}

export async function main() {
  const server = new McpServer({ name: SERVER_NAME, version: VERSION });

  server.registerTool(
    "get_usage",
    {
      description:
        "Read per-model token usage, cache hit rate, average speed and latest speed from the local ZCode database.",
      inputSchema: { range: z.enum(RANGES).optional() },
      annotations: { readOnlyHint: true },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ range }) => {
      const data = queryUsage(range ?? "7d");
      return {
        content: [
          { type: "text", text: `已读取 ${data.models.length} 个模型在「${data.label}」的用量。` }
        ],
        structuredContent: data
      };
    }
  );

  server.registerTool(
    "get_stats",
    {
      description:
        "Read usage statistics for charts: lifetime totals, daily token heatmap, per-model daily token trend and model shares.",
      inputSchema: { days: z.union([z.literal(7), z.literal(30)]).optional() },
      annotations: { readOnlyHint: true },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ days }) => {
      const data = queryStats(days ?? 7);
      return {
        content: [
          { type: "text", text: `已读取用量统计（近 ${data.rangeDays} 天趋势）。` }
        ],
        structuredContent: data
      };
    }
  );

  server.registerTool(
    "get_day",
    {
      description:
        "Read one local calendar day's per-model usage, cache hit rate and average speed (for the heatmap drill-down).",
      inputSchema: { date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) },
      annotations: { readOnlyHint: true },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ date }) => {
      const data = queryDay(date);
      return {
        content: [
          { type: "text", text: `已读取 ${data.date} 的用量（${data.models.length} 个模型）。` }
        ],
        structuredContent: data
      };
    }
  );

  server.registerTool(
    "open_usage",
    {
      description: "Open the per-model usage panel (cache hit rate, speed, tokens).",
      inputSchema: {},
      annotations: { readOnlyHint: true },
      _meta: {
        ui: { resourceUri: PANEL_URI, surface: SURFACE_ID, visibility: ["model", "app"] },
        "openai/ui": { preferredModelDisplayMode: "fullscreen" }
      }
    },
    async () => {
      const data = queryUsage("7d");
      return {
        content: [{ type: "text", text: "模型用量面板已打开。" }],
        structuredContent: data
      };
    }
  );

  server.registerResource(
    "panel",
    PANEL_URI,
    { mimeType: HTML_MIME, _meta: {} },
    async () => ({
      contents: [{ uri: PANEL_URI, mimeType: HTML_MIME, text: await readPanelHtml() }]
    })
  );

  await server.connect(new StdioServerTransport());
}

const invokedDirectly =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  if (process.argv.includes("--selftest")) {
    const data = queryUsage(process.argv[process.argv.indexOf("--selftest") + 1] || "7d");
    console.log(JSON.stringify(data, null, 2));
  } else {
    await main();
  }
}
