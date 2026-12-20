import { build, transform } from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const pluginRoot = resolve(here, "..", "plugins", "zcode-model-usage");
const dist = join(pluginRoot, "dist");
const uiDist = join(dist, "ui");

function inject(template, css, js) {
  return template
    .replace("/*__CSS__*/", () => css)
    .replace("/*__JS__*/", () => js.replace(/<\/script/gi, "<\\/script"));
}

async function bundleEntry(entry, options = {}) {
  const result = await build({
    entryPoints: [join(here, entry)],
    bundle: true,
    write: false,
    legalComments: "none",
    ...options
  });
  return result.outputFiles[0].text;
}

const css = await transform(await readFile(join(here, "src", "ui", "styles.css"), "utf8"), {
  loader: "css",
  minify: true
});

const panelJs = await bundleEntry("src/ui/app.js", {
  format: "iife",
  minify: true,
  target: "chrome120"
});

const panelTemplate = await readFile(join(here, "src", "ui", "panel.template.html"), "utf8");
await mkdir(uiDist, { recursive: true });
await writeFile(join(uiDist, "panel.html"), inject(panelTemplate, css.code, panelJs));

await build({
  entryPoints: [join(here, "src", "server.mjs")],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  outfile: join(dist, "server.mjs"),
  legalComments: "none",
  logLevel: "warning"
});

await build({
  entryPoints: [join(here, "src", "extension.mjs")],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  external: ["electron"],
  outfile: join(dist, "extension.mjs"),
  legalComments: "none",
  logLevel: "warning"
});

console.log("built:", join(uiDist, "panel.html"), join(dist, "server.mjs"), join(dist, "extension.mjs"));
