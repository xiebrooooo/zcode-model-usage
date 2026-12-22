import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const serverPath = resolve(here, "..", "plugins", "zcode-model-usage", "dist", "server.mjs");

function findZCode() {
  const candidates = [
    process.env.ZCODE_EXE,
    process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, "Programs", "ZCode", "ZCode.exe") : null,
    process.env.ProgramFiles ? join(process.env.ProgramFiles, "ZCode", "ZCode.exe") : null,
    "C:\\Program Files\\ZCode\\ZCode.exe"
  ].filter(Boolean);
  return candidates.find((candidate) => existsSync(candidate));
}

const zcodeExe = findZCode();
const zcodeCjs = zcodeExe ? join(dirname(zcodeExe), "resources", "glm", "zcode.cjs") : "";

async function run(name, command, args, env) {
  const transport = new StdioClientTransport({ command, args, env, cwd: process.cwd() });
  const client = new Client({ name: "usage-test", version: "0.0.0" });
  await client.connect(transport);

  const tools = await client.listTools();
  const resources = await client.listResources();
  const usage = await client.callTool({ name: "get_usage", arguments: { range: "today" } });
  const stats = await client.callTool({ name: "get_stats", arguments: { days: 7 } });
  const day = await client.callTool({ name: "get_day", arguments: { date: new Date().toISOString().slice(0, 10) } });
  const panel = await client.readResource({ uri: "ui://zcode-model-usage/panel.html" });

  const html = panel.contents?.[0]?.text ?? "";
  console.log(
    JSON.stringify(
      {
        name,
        tools: tools.tools.map((t) => t.name),
        resources: resources.resources.map((r) => r.uri),
        usageIsError: usage.isError ?? false,
        usageModels: usage.structuredContent?.models?.length ?? null,
        statsIsError: stats.isError ?? false,
        statsHeatmap: stats.structuredContent?.heatmap?.length ?? null,
        statsTrend: stats.structuredContent?.trend?.length ?? null,
        dayIsError: day.isError ?? false,
        dayModels: day.structuredContent?.models?.length ?? null,
        panelMime: panel.contents?.[0]?.mimeType,
        panelBytes: html.length,
        panelStartsDoctype: html.startsWith("<!doctype html>"),
        panelHasApp: html.includes("读取中") && html.includes("zcode-model-usage")
      },
      null,
      2
    )
  );

  await client.close();
}

const mode = process.argv[2] || "node";

if (mode === "node") {
  await run("node", process.execPath, [serverPath], process.env);
} else {
  if (!zcodeExe) throw new Error("找不到 ZCode.exe，可用 ZCODE_EXE 环境变量指定");
  await run("zcode-host", zcodeExe, [zcodeCjs, "__zcode-plugin-host", serverPath], {
    ...process.env,
    ELECTRON_RUN_AS_NODE: "1"
  });
}
