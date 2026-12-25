import { App } from "@modelcontextprotocol/ext-apps";
import { createPanel } from "./render.js";

const app = new App({ name: "zcode-model-usage", version: "0.6.0" }, {});

function themeOf(context) {
  return context?.theme === "light" ? "light" : "dark";
}

async function fetchUsage(range) {
  const result = await app.callServerTool({ name: "get_usage", arguments: { range } });
  if (result?.isError) {
    const text = (result.content || [])
      .map((item) => item?.text)
      .filter(Boolean)
      .join("\n");
    throw new Error(text || "服务端返回错误");
  }
  const data = result?.structuredContent ?? result?.result?.structuredContent;
  if (!data || !Array.isArray(data.models)) throw new Error("服务端没有返回用量数据");
  return data;
}

async function fetchStats(days) {
  const result = await app.callServerTool({ name: "get_stats", arguments: { days } });
  if (result?.isError) {
    const text = (result.content || [])
      .map((item) => item?.text)
      .filter(Boolean)
      .join("\n");
    throw new Error(text || "服务端返回错误");
  }
  const data = result?.structuredContent ?? result?.result?.structuredContent;
  if (!data || !Array.isArray(data.heatmap) || !Array.isArray(data.trend)) {
    throw new Error("服务端没有返回统计数据");
  }
  return data;
}

async function fetchDay(date) {
  const result = await app.callServerTool({ name: "get_day", arguments: { date } });
  if (result?.isError) {
    const text = (result.content || [])
      .map((item) => item?.text)
      .filter(Boolean)
      .join("\n");
    throw new Error(text || "服务端返回错误");
  }
  const data = result?.structuredContent ?? result?.result?.structuredContent;
  if (!data || !Array.isArray(data.models)) throw new Error("服务端没有返回当日数据");
  return data;
}

const panel = createPanel({ fetchData: fetchUsage, fetchStats, fetchDay });

app.ontoolresult = (params) => {
  const data = params?.structuredContent ?? params?.result?.structuredContent;
  if (data?.models) panel.apply(data);
};
app.onhostcontextchanged = () => panel.setTheme(themeOf(app.getHostContext()));

async function boot() {
  try {
    await app.connect();
    panel.setTheme(themeOf(app.getHostContext()));
    panel.start();
  } catch (error) {
    panel.fail(error);
  }
}

boot();
