import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const manifestPath = resolve(here, "..", "plugins", "zcode-model-usage", ".zcode-plugin", "plugin.json");
const EXE_TOKEN = "__ZCODE_EXE__";
const CJS_TOKEN = "__ZCODE_CJS__";

function candidates() {
  const list = [];
  if (process.env.ZCODE_EXE) list.push(process.env.ZCODE_EXE);
  if (process.env.LOCALAPPDATA) list.push(join(process.env.LOCALAPPDATA, "Programs", "ZCode", "ZCode.exe"));
  if (process.env.ProgramFiles) list.push(join(process.env.ProgramFiles, "ZCode", "ZCode.exe"));
  if (process.env["ProgramFiles(x86)"]) list.push(join(process.env["ProgramFiles(x86)"], "ZCode", "ZCode.exe"));
  list.push("C:\\Program Files\\ZCode\\ZCode.exe");
  return [...new Set(list)];
}

const manifest = await readFile(manifestPath, "utf8");
if (!manifest.includes(EXE_TOKEN) && !manifest.includes(CJS_TOKEN)) {
  console.log("plugin.json 已配置过，无需修改。");
  process.exit(0);
}

const exe = candidates().find((candidate) => existsSync(candidate));
if (!exe) {
  console.error("找不到 ZCode.exe。");
  console.error("请手动修改 plugins/zcode-model-usage/.zcode-plugin/plugin.json 中的");
  console.error("  __ZCODE_EXE__  -> ZCode.exe 的完整路径");
  console.error("  __ZCODE_CJS__  -> 同目录 resources/glm/zcode.cjs 的完整路径");
  process.exit(1);
}

const cjs = join(dirname(exe), "resources", "glm", "zcode.cjs");
if (!existsSync(cjs)) {
  console.error(`找到 ZCode.exe，但缺少 ${cjs}`);
  process.exit(1);
}

const escapeJson = (value) => JSON.stringify(value).slice(1, -1);
const next = manifest
  .split(EXE_TOKEN).join(escapeJson(exe))
  .split(CJS_TOKEN).join(escapeJson(cjs));

await writeFile(manifestPath, next);
console.log("已写入 ZCode 路径：");
console.log(`  exe: ${exe}`);
console.log(`  cjs: ${cjs}`);
