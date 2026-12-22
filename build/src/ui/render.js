const RANGES = [
  { id: "today", label: "今日" },
  { id: "7d", label: "近 7 天" },
  { id: "30d", label: "近 30 天" },
  { id: "all", label: "全部" }
];

const VIEWS = [
  { id: "overview", label: "概览" },
  { id: "stats", label: "统计" }
];

const MODEL_COLORS = [
  "#4c8dff",
  "#4caf6b",
  "#a78bfa",
  "#ef5f5f",
  "#e8a33a",
  "#22c7c7",
  "#e879f9",
  "#f472b6"
];

const REFRESH_MS = 10000;
const SVG_NS = "http://www.w3.org/2000/svg";
const DAY_MS = 86400000;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}

function colorFor(index) {
  return MODEL_COLORS[index % MODEL_COLORS.length];
}

function fmtTokens(value) {
  const n = Number(value) || 0;
  if (n <= 0) return "0";
  if (n < 1000) return String(Math.round(n));
  if (n < 1e6) return `${(n / 1e3).toFixed(n < 1e5 ? 2 : 1)}K`;
  if (n < 1e9) return `${(n / 1e6).toFixed(n < 1e8 ? 2 : 1)}M`;
  return `${(n / 1e9).toFixed(2)}B`;
}

function fmtCount(value) {
  return (Number(value) || 0).toLocaleString("en-US");
}

function fmtPct(value) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `${(value * 100).toFixed(1)}%`;
}

function fmtTps(value) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return value.toFixed(1);
}

function fmtTtft(ms) {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return "—";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

function fmtAgo(ts) {
  if (!ts) return "—";
  const diff = Date.now() - ts;
  if (diff < 60000) return "刚刚";
  if (diff < 3600000) return `${Math.floor(diff / 60000)} 分钟前`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)} 小时前`;
  return `${Math.floor(diff / 86400000)} 天前`;
}

function fmtClock(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  return d.toLocaleTimeString("zh-CN", { hour12: false });
}

function fmtDay(date) {
  const [year, month, day] = String(date).split("-").map(Number);
  if (!year || !month || !day) return String(date);
  const dt = new Date(year, month - 1, day);
  const week = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][dt.getDay()];
  return `${month}月${day}日 ${week}`;
}

function fmtDuration(ms) {
  const total = Number(ms) || 0;
  if (total <= 0) return "0 分钟";
  const totalSec = Math.floor(total / 1000);
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  if (hours > 0) return `${hours} 小时 ${minutes} 分钟`;
  if (minutes > 0) return `${minutes} 分钟`;
  return `${totalSec} 秒`;
}

function parseDate(date) {
  const [y, m, d] = String(date).split("-").map(Number);
  return new Date(y, m - 1, d, 12, 0, 0, 0);
}

function dateKey(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function addDays(d, delta) {
  const next = new Date(d);
  next.setDate(next.getDate() + delta);
  return next;
}

function fmtShortDate(date, compact) {
  const [y, m, d] = String(date).split("-").map(Number);
  if (!y || !m || !d) return String(date);
  return compact ? `${m}/${d}` : `${m}月${d}日`;
}

function todayKey() {
  return dateKey(new Date());
}

function niceMax(value) {
  if (!Number.isFinite(value) || value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  const n = value / power;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
  return step * power;
}

function smoothPath(points) {
  if (!points.length) return "";
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${c1x} ${c1y}, ${c2x} ${c2y}, ${p2.x} ${p2.y}`;
  }
  return d;
}

export function createPanel({ fetchData, fetchStats, fetchDay }) {
  const dom = {
    tabs: document.getElementById("tabs"),
    views: document.getElementById("views"),
    viewNote: document.getElementById("view-note"),
    updated: document.getElementById("updated"),
    refresh: document.getElementById("refresh"),
    summary: document.getElementById("summary"),
    models: document.getElementById("models")
  };

  const state = {
    range: "7d",
    view: "overview",
    data: null,
    error: null,
    loading: false,
    updatedAt: null,
    reqId: 0,
    timer: null,
    stats: null,
    statsDays: 7,
    statsError: null,
    statsLoading: false,
    statsReqId: 0,
    heatmapMode: "daily",
    selectedDay: todayKey(),
    dayDetail: null,
    dayError: null,
    dayLoading: false,
    dayReqId: 0
  };

  function setTheme(theme) {
    document.documentElement.dataset.theme = theme === "light" ? "light" : "dark";
  }

  function buildTabs() {
    dom.tabs.replaceChildren();
    for (const range of RANGES) {
      const button = el("button", "tab", range.label);
      button.type = "button";
      button.dataset.range = range.id;
      button.addEventListener("click", () => {
        if (state.range === range.id) return;
        state.range = range.id;
        syncTabs();
        load();
      });
      dom.tabs.append(button);
    }
    syncTabs();
  }

  function syncTabs() {
    for (const button of dom.tabs.querySelectorAll(".tab")) {
      button.classList.toggle("active", button.dataset.range === state.range);
    }
  }

  function buildViews() {
    dom.views.replaceChildren();
    for (const view of VIEWS) {
      const button = el("button", "tab", view.label);
      button.type = "button";
      button.dataset.view = view.id;
      button.addEventListener("click", () => {
        if (state.view === view.id) return;
        state.view = view.id;
        syncViews();
        if (state.view === "stats") loadStats();
        else render();
      });
      dom.views.append(button);
    }
    syncViews();
  }

  function syncViews() {
    for (const button of dom.views.querySelectorAll(".tab")) {
      button.classList.toggle("active", button.dataset.view === state.view);
    }
    if (dom.viewNote) {
      dom.viewNote.textContent =
        state.view === "stats" ? "累计统计、热力图（点格子看当天明细）与每日趋势" : "";
    }
    if (dom.tabs) dom.tabs.style.display = state.view === "stats" ? "none" : "";
  }

  function stat(key, value, suffix) {
    const box = el("div", "stat");
    box.append(el("div", "stat-key", key));
    const v = el("div", "stat-value", value);
    if (suffix) v.append(el("span", "stat-suffix", suffix));
    box.append(v);
    return box;
  }

  function renderSummary(data) {
    dom.summary.style.display = "";
    dom.summary.replaceChildren();
    const s = data.summary;
    dom.summary.append(
      stat("总用量", fmtTokens(s.totalTokens), "tokens"),
      stat("请求", fmtCount(s.requests), "次"),
      stat("缓存命中", fmtPct(s.cacheHitRate), "整体"),
      stat("平均速度", fmtTps(s.avgTps), "tok/s")
    );
  }

  function metric(key, value, unit, sub, ratioValue, tone) {
    const box = el("div", "metric");
    box.append(el("div", "metric-key", key));
    const v = el("div", "metric-value", value);
    if (unit) v.append(el("span", "metric-unit", unit));
    box.append(v);
    if (Number.isFinite(ratioValue)) {
      const bar = el("div", tone ? `bar ${tone}` : "bar");
      const fill = el("i");
      fill.style.width = `${Math.max(0, Math.min(1, ratioValue)) * 100}%`;
      bar.append(fill);
      box.append(bar);
    }
    if (sub) box.append(el("div", "metric-sub", sub));
    return box;
  }

  function renderModel(model) {
    const card = el("article", "model");

    const head = el("div", "model-head");
    const titles = el("div", "model-titles");
    titles.append(el("div", "model-name", model.modelId));
    const detail = [
      model.providerName,
      `输入 ${fmtTokens(model.inputTokens)}`,
      `输出 ${fmtTokens(model.outputTokens)}`,
      `缓存读 ${fmtTokens(model.cacheReadTokens)}`
    ];
    if (model.cacheWriteTokens > 0) detail.push(`缓存写 ${fmtTokens(model.cacheWriteTokens)}`);
    titles.append(el("div", "model-detail", detail.join(" · ")));

    const amount = el("div", "model-amount");
    amount.append(el("div", "amount-value", fmtTokens(model.totalTokens)));
    amount.append(
      el("div", "amount-sub", `${fmtPct(model.share)} 占比 · ${fmtCount(model.requests)} 次`)
    );

    head.append(titles, amount);

    const share = el("div", "share");
    const shareFill = el("i");
    shareFill.style.width = `${Math.max(0, Math.min(1, model.share)) * 100}%`;
    share.append(shareFill);

    const metrics = el("div", "metrics");
    metrics.append(
      metric("平均速度", fmtTps(model.avgTps), "tok/s", `最近 ${fmtTps(model.lastTps)}`, null),
      metric("缓存命中", fmtPct(model.cacheHitRate), null, null, model.cacheHitRate, "green"),
      metric("平均首字", fmtTtft(model.avgTtft), null, `最后 ${fmtAgo(model.lastAt)}`, null),
      metric(
        "错误率",
        fmtPct(model.errorRate),
        null,
        model.errors > 0 ? `${fmtCount(model.errors)} 次错误` : "无错误",
        null
      )
    );

    card.append(head, share, metrics);
    return card;
  }

  function renderModels(data) {
    dom.models.replaceChildren();
    if (!data.models.length) {
      dom.models.append(el("div", "empty", "这个时间范围内还没有模型调用记录。"));
      return;
    }
    for (const model of data.models) dom.models.append(renderModel(model));
  }

  function renderDayDetail() {
    const card = el("section", "chart-card day-detail");
    const date = state.selectedDay;
    const day = state.dayDetail && state.dayDetail.date === date ? state.dayDetail : null;

    const head = el("div", "day-head");
    const title = el("div", "day-date");
    title.append(document.createTextNode(fmtDay(date)), el("span", "day-tag", "当日明细"));
    head.append(title);
    if (day) {
      const totals = el("div", "day-totals");
      totals.append(
        el("span", "day-total", `${fmtTokens(day.totalTokens)} tokens`),
        el("span", "day-total", `${fmtCount(day.requests)} 次`),
        el("span", "day-total", `命中 ${fmtPct(day.cacheHitRate)}`),
        el("span", "day-total", `${fmtTps(day.avgTps)} tok/s`)
      );
      head.append(totals);
    }
    card.append(head);

    if (state.dayError) {
      card.append(el("div", "empty small dm-error", `读取失败：${state.dayError}`));
      return card;
    }
    if (!day) {
      card.append(el("div", "empty small", state.dayLoading ? "读取当天明细…" : "点击上方热力图格子查看当天明细"));
      return card;
    }
    if (!day.models.length) {
      card.append(el("div", "empty small", "当天没有调用记录"));
      return card;
    }

    const body = el("div", "day-detail-body");
    body.append(buildDonut(day, false));

    const rows = el("div", "day-models");
    day.models.forEach((model, index) => {
      const row = el("div", "day-model");
      row.title = `${model.providerName} · ${model.modelId}`;

      const top = el("div", "dm-top");
      const dot = el("i", "dm-dot");
      dot.style.background = colorFor(index);
      top.append(dot, el("span", "dm-name", model.modelId), el("span", "dm-tokens", fmtTokens(model.totalTokens)));
      row.append(top);

      const metrics = el("div", "dm-metrics");
      metrics.append(
        el("span", "dm-metric", `缓存命中 ${fmtPct(model.cacheHitRate)}`),
        el("span", "dm-metric", `平均速度 ${fmtTps(model.avgTps)} tok/s`),
        el("span", "dm-metric", `${fmtCount(model.requests)} 次`),
        el("span", "dm-metric", `占比 ${fmtPct(model.share)}`)
      );
      if (model.errors > 0) {
        metrics.append(el("span", "dm-metric dm-error", `${fmtCount(model.errors)} 次错误`));
      }
      row.append(metrics);

      const bar = el("div", "bar green");
      const fill = el("i");
      fill.style.width = `${Math.max(0, Math.min(1, model.cacheHitRate)) * 100}%`;
      bar.append(fill);
      row.append(bar);

      rows.append(row);
    });
    body.append(rows);
    card.append(body);
    return card;
  }

  function heatmapValues(data, mode) {
    const values = new Map();
    if (mode === "daily") {
      for (const row of data.heatmap) values.set(row.date, row.tokens);
      return values;
    }
    if (mode === "weekly") {
      const weekTotals = new Map();
      for (const row of data.heatmap) {
        const d = parseDate(row.date);
        const monday = addDays(d, -((d.getDay() + 6) % 7));
        const key = dateKey(monday);
        weekTotals.set(key, (weekTotals.get(key) || 0) + row.tokens);
      }
      for (const row of data.heatmap) {
        const d = parseDate(row.date);
        const monday = addDays(d, -((d.getDay() + 6) % 7));
        values.set(row.date, weekTotals.get(dateKey(monday)) || 0);
      }
      return values;
    }
    let sum = 0;
    for (const row of data.heatmap) {
      sum += row.tokens;
      values.set(row.date, sum);
    }
    return values;
  }

  function buildHeatmap(data) {
    const wrap = el("div", "heatmap-wrap");
    const body = el("div", "heatmap-body");
    const heatmap = data.heatmap;
    if (!heatmap.length) {
      body.append(el("div", "empty small", "暂无活动数据"));
      wrap.append(body);
      return wrap;
    }

    const byDate = new Map(heatmap.map((row) => [row.date, row]));
    const values = heatmapValues(data, state.heatmapMode);
    const maxValue = Math.max(1, ...values.values());
    const first = parseDate(heatmap[0].date);
    const last = parseDate(heatmap[heatmap.length - 1].date);
    const startMonday = addDays(first, -((first.getDay() + 6) % 7));
    const weeks = Math.floor((last - startMonday) / (7 * DAY_MS)) + 1;

    const daysCol = el("div", "heatmap-days");
    for (const [row, label] of [
      [0, "一"],
      [2, "三"],
      [4, "五"]
    ]) {
      const s = el("span", "", label);
      s.style.gridRow = String(row + 1);
      daysCol.append(s);
    }

    const main = el("div", "heatmap-main");
    const months = el("div", "heatmap-months");
    months.style.gridTemplateColumns = `repeat(${weeks}, var(--heat-cell))`;
    let lastMonth = -1;
    let lastLabelCol = -10;
    for (let col = 0; col < weeks; col += 1) {
      const d = addDays(startMonday, col * 7);
      const m = d.getMonth();
      if (m !== lastMonth && col <= weeks - 4 && col - lastLabelCol >= 4) {
        const label = el("span", "", `${m + 1}月`);
        label.style.gridColumn = `${col + 1} / span 3`;
        months.append(label);
        lastMonth = m;
        lastLabelCol = col;
      }
    }

    const grid = el("div", "heatmap-grid");
    grid.style.gridTemplateColumns = `repeat(${weeks}, var(--heat-cell))`;
    for (let col = 0; col < weeks; col += 1) {
      for (let row = 0; row < 7; row += 1) {
        const d = addDays(startMonday, col * 7 + row);
        const key = dateKey(d);
        const cell = el("button", "heat-cell");
        cell.type = "button";
        if (d < first || d > last) {
          cell.classList.add("outside");
          cell.disabled = true;
        } else {
          const value = values.get(key) || 0;
          const level = value <= 0 ? 0 : Math.min(4, Math.max(1, Math.ceil((value / maxValue) * 4)));
          cell.classList.add(`l${level}`);
          if (key === state.selectedDay) cell.classList.add("selected");
          const source = byDate.get(key);
          const suffix =
            state.heatmapMode === "weekly"
              ? "（本周合计）"
              : state.heatmapMode === "cumulative"
                ? "（累计）"
                : "";
          cell.title = `${key} · ${fmtTokens(value)} tokens · ${fmtCount(source?.requests || 0)} 次${suffix}`;
          cell.setAttribute("aria-label", `${key} 当日明细`);
          cell.addEventListener("click", () => selectDay(key));
        }
        grid.append(cell);
      }
    }

    main.append(months, grid);
    body.append(daysCol, main);
    wrap.append(body);
    requestAnimationFrame(() => {
      wrap.scrollLeft = wrap.scrollWidth;
    });
    return wrap;
  }

  function buildTrendSvg(data) {
    const dates = data.trend.map((d) => d.date);
    const width = 640;
    const height = 230;
    const left = 48;
    const right = 12;
    const top = 12;
    const bottom = 28;
    const plotW = width - left - right;
    const plotH = height - top - bottom;
    const svg = svgEl("svg", {
      viewBox: `0 0 ${width} ${height}`,
      class: "chart-svg",
      role: "img",
      "aria-label": "每日 Token 趋势图"
    });

    const series = data.models.map((model, index) => ({
      ...model,
      color: colorFor(index),
      values: dates.map(() => 0)
    }));
    const seriesByKey = new Map(series.map((s) => [`${s.providerId}\u0000${s.modelId}`, s]));
    for (let i = 0; i < data.trend.length; i += 1) {
      for (const row of data.trend[i].models) {
        const target = seriesByKey.get(`${row.providerId}\u0000${row.modelId}`);
        if (target) target.values[i] += row.tokens;
      }
    }
    const maxValue = Math.max(0, ...series.flatMap((s) => s.values));
    if (maxValue <= 0 || dates.length === 0) {
      svg.append(svgEl("text", { x: width / 2, y: height / 2, "text-anchor": "middle" }));
      svg.lastChild.textContent = "该时间段没有数据";
      return svg;
    }
    const yMax = niceMax(maxValue);

    for (let i = 0; i <= 4; i += 1) {
      const y = top + plotH * (i / 4);
      svg.append(
        svgEl("line", { x1: left, y1: y, x2: width - right, y2: y, class: "grid-line" })
      );
      const label = svgEl("text", { x: left - 6, y: y + 3, "text-anchor": "end" });
      label.textContent = fmtTokens(yMax * (1 - i / 4));
      svg.append(label);
    }

    const labelStep = dates.length <= 7 ? 1 : Math.ceil(dates.length / 6);
    for (let i = 0; i < dates.length; i += labelStep) {
      const x = dates.length === 1 ? left + plotW / 2 : left + (plotW * i) / (dates.length - 1);
      const label = svgEl("text", { x, y: height - 8, "text-anchor": "middle" });
      label.textContent = fmtShortDate(dates[i], dates.length > 7);
      svg.append(label);
    }

    for (const s of series) {
      if (!s.values.some((v) => v > 0)) continue;
      const points = s.values.map((value, i) => ({
        x: dates.length === 1 ? left + plotW / 2 : left + (plotW * i) / (dates.length - 1),
        y: top + plotH * (1 - value / yMax)
      }));
      const path = svgEl("path", {
        d: smoothPath(points),
        fill: "none",
        stroke: s.color,
        "stroke-width": 2,
        "stroke-linecap": "round",
        "stroke-linejoin": "round"
      });
      const title = svgEl("title");
      title.textContent = s.modelId;
      path.append(title);
      svg.append(path);
    }
    return svg;
  }

  function buildDonut(data, showLegend = true) {
    const wrap = el("div", showLegend ? "donut-wrap" : "donut-wrap compact");
    const chart = el("div", "donut-chart");
    const size = 132;
    const radius = 50;
    const strokeWidth = 16;
    const circumference = 2 * Math.PI * radius;
    const valueOf = (model) => Number(model.tokens ?? model.totalTokens) || 0;
    const total = data.models.reduce((sum, m) => sum + valueOf(m), 0);
    const svg = svgEl("svg", { viewBox: `0 0 ${size} ${size}`, role: "img", "aria-label": "模型用量占比" });
    const group = svgEl("g", { transform: `rotate(-90 ${size / 2} ${size / 2})` });
    group.append(
      svgEl("circle", {
        cx: size / 2,
        cy: size / 2,
        r: radius,
        fill: "none",
        stroke: "var(--track)",
        "stroke-width": strokeWidth
      })
    );
    let offset = 0;
    data.models.forEach((model, index) => {
      const value = valueOf(model);
      if (value <= 0 || total <= 0) return;
      const length = (value / total) * circumference;
      const circle = svgEl("circle", {
        cx: size / 2,
        cy: size / 2,
        r: radius,
        fill: "none",
        stroke: colorFor(index),
        "stroke-width": strokeWidth,
        "stroke-dasharray": `${Math.max(0, length - 1.5)} ${circumference}`,
        "stroke-dashoffset": -offset
      });
      const title = svgEl("title");
      title.textContent = `${model.modelId} · ${fmtPct(model.share ?? value / total)}`;
      circle.append(title);
      group.append(circle);
      offset += length;
    });
    svg.append(group);
    chart.append(svg);
    const center = el("div", "donut-center");
    center.append(el("div", "donut-total", fmtTokens(total)));
    center.append(el("div", "donut-sub", "tokens"));
    chart.append(center);

    wrap.append(chart);
    if (showLegend) {
      const legend = el("div", "donut-legend");
      data.models.forEach((model, index) => {
        const row = el("div", "donut-row");
        const dot = el("i", "donut-dot");
        dot.style.background = colorFor(index);
        row.append(
          dot,
          el("span", "donut-name", model.modelId),
          el("span", "donut-pct", fmtPct(model.share)),
          el("span", "donut-tokens", `${fmtTokens(model.tokens)} tokens`)
        );
        legend.append(row);
      });
      wrap.append(legend);
    }
    return wrap;
  }

  function renderStats() {
    dom.summary.style.display = "none";
    dom.models.replaceChildren();
    if (state.statsError) {
      const box = el("div", "notice error");
      box.append(el("div", "notice-title", "读取统计失败"));
      box.append(el("div", "notice-body", state.statsError));
      dom.models.append(box);
      return;
    }
    if (!state.stats) {
      dom.models.append(el("div", "empty", "读取统计中…"));
      return;
    }

    const data = state.stats;
    const view = el("div", "stats-view");

    const strip = el("div", "stat-strip");
    const stats = [
      ["累计 Token 数", fmtTokens(data.totals.totalTokens), ""],
      ["峰值 Token 数", fmtTokens(data.totals.peakTokens), data.totals.peakDate ? fmtDay(data.totals.peakDate).split(" ")[0] : ""],
      ["最长聊天时长", fmtDuration(data.totals.longestChatMs), ""],
      ["当前连续天数", `${data.totals.currentStreak} 天`, ""],
      ["最长连续天数", `${data.totals.longestStreak} 天`, ""]
    ];
    for (const [key, value, sub] of stats) {
      const box = el("div", "sstat");
      box.append(el("div", "sstat-val", value));
      if (sub) box.append(el("div", "sstat-sub", sub));
      box.append(el("div", "sstat-key", key));
      strip.append(box);
    }
    view.append(strip);

    const heatCard = el("section", "chart-card");
    const heatHead = el("div", "chart-head");
    heatHead.append(el("div", "chart-title", "Token 活动"), el("span", "chart-hint", "点格子看当天"));
    const heatSeg = el("div", "tabs mini");
    for (const [id, label] of [
      ["daily", "每日"],
      ["weekly", "每周"],
      ["cumulative", "累计"]
    ]) {
      const button = el("button", "tab", label);
      button.type = "button";
      button.classList.toggle("active", state.heatmapMode === id);
      button.addEventListener("click", () => {
        if (state.heatmapMode === id) return;
        state.heatmapMode = id;
        renderStats();
      });
      heatSeg.append(button);
    }
    heatHead.append(heatSeg);
    heatCard.append(heatHead, buildHeatmap(data));
    view.append(heatCard);
    view.append(renderDayDetail());

    const trendCard = el("section", "chart-card");
    const trendHead = el("div", "chart-head");
    trendHead.append(el("div", "chart-title", "时间范围"));
    const daySeg = el("div", "tabs mini");
    for (const days of [7, 30]) {
      const button = el("button", "tab", `近${days}日`);
      button.type = "button";
      button.classList.toggle("active", state.statsDays === days);
      button.addEventListener("click", () => {
        if (state.statsDays === days) return;
        state.statsDays = days;
        state.stats = null;
        render();
        loadStats();
      });
      daySeg.append(button);
    }
    trendHead.append(daySeg);
    trendCard.append(trendHead);
    trendCard.append(el("div", "chart-subtitle", "每日 Token 趋势图"));
    const legend = el("div", "legend");
    data.models.forEach((model, index) => {
      const item = el("span", "legend-item");
      const dot = el("i", "legend-dot");
      dot.style.background = colorFor(index);
      item.append(dot, document.createTextNode(model.modelId));
      legend.append(item);
    });
    trendCard.append(legend, buildTrendSvg(data));
    view.append(trendCard);

    dom.models.append(view);
  }

  function renderError(message) {
    dom.summary.style.display = "";
    dom.summary.replaceChildren();
    dom.models.replaceChildren();
    const box = el("div", "notice error");
    box.append(el("div", "notice-title", "读取用量失败"));
    box.append(el("div", "notice-body", message));
    box.append(
      el(
        "div",
        "notice-hint",
        "确认 ZCode 数据库存在（~/.zcode/cli/db/db.sqlite）且当前用户可读；数据库被占用时会稍后自动重试。"
      )
    );
    dom.models.append(box);
  }

  function render() {
    if (state.view === "stats") {
      renderStats();
      dom.updated.textContent = state.statsError
        ? "读取失败"
        : state.stats
          ? `更新于 ${fmtClock(state.updatedAt)}`
          : "读取中…";
      return;
    }
    if (state.error) {
      renderError(state.error);
      dom.updated.textContent = "读取失败";
      return;
    }
    if (!state.data) {
      dom.summary.style.display = "";
      dom.summary.replaceChildren();
      dom.models.replaceChildren(el("div", "empty", "读取中…"));
      return;
    }
    renderSummary(state.data);
    renderModels(state.data);
    dom.updated.textContent = `更新于 ${fmtClock(state.updatedAt)}`;
  }

  async function load({ silent = false } = {}) {
    if (state.loading) return;
    const reqId = ++state.reqId;
    state.loading = true;
    if (!silent) {
      dom.updated.textContent = "读取中…";
      dom.refresh.classList.add("busy");
    }
    try {
      const data = await fetchData(state.range);
      if (reqId !== state.reqId) return;
      state.data = data;
      state.error = null;
      state.updatedAt = Date.now();
    } catch (error) {
      if (reqId !== state.reqId) return;
      state.error = error?.message || String(error);
    } finally {
      if (reqId === state.reqId) {
        state.loading = false;
        dom.refresh.classList.remove("busy");
        if (state.view !== "stats") render();
      }
    }
  }

  async function loadStats({ silent = false } = {}) {
    if (state.statsLoading) return;
    if (typeof fetchStats !== "function") {
      state.statsError = "当前服务端不支持统计接口，请更新插件。";
      render();
      return;
    }
    const reqId = ++state.statsReqId;
    state.statsLoading = true;
    if (!silent) {
      dom.updated.textContent = "读取中…";
      dom.refresh.classList.add("busy");
    }
    try {
      const data = await fetchStats(state.statsDays);
      if (reqId !== state.statsReqId) return;
      state.stats = data;
      state.statsError = null;
      state.updatedAt = Date.now();
    } catch (error) {
      if (reqId !== state.statsReqId) return;
      state.statsError = error?.message || String(error);
    } finally {
      if (reqId === state.statsReqId) {
        state.statsLoading = false;
        dom.refresh.classList.remove("busy");
        if (state.view === "stats") {
          const dates = state.stats?.heatmap?.map((row) => row.date) || [];
          if (dates.length && !dates.includes(state.selectedDay)) {
            state.selectedDay = dates[dates.length - 1];
            state.dayDetail = null;
          }
          if (state.stats) loadDay(state.selectedDay, { silent: true });
          render();
        }
      }
    }
  }

  function selectDay(date) {
    if (state.selectedDay === date) return;
    state.selectedDay = date;
    state.dayDetail = null;
    state.dayError = null;
    renderStats();
    loadDay(date);
  }

  async function loadDay(date) {
    if (typeof fetchDay !== "function") {
      state.dayError = "当前服务端不支持按天明细接口，请更新插件。";
      if (state.view === "stats") renderStats();
      return;
    }
    const reqId = ++state.dayReqId;
    state.dayLoading = true;
    try {
      const data = await fetchDay(date);
      if (reqId !== state.dayReqId) return;
      if (data.date !== state.selectedDay) return;
      state.dayDetail = data;
      state.dayError = null;
    } catch (error) {
      if (reqId !== state.dayReqId) return;
      state.dayError = error?.message || String(error);
    } finally {
      if (reqId === state.dayReqId) {
        state.dayLoading = false;
        if (state.view === "stats") renderStats();
      }
    }
  }

  function apply(data) {
    if (!data || !Array.isArray(data.models) || !data.summary) return;
    if (data.range && data.range !== state.range) return;
    state.data = data;
    state.error = null;
    state.updatedAt = Date.now();
    if (state.view !== "stats") render();
  }

  function start() {
    buildTabs();
    buildViews();
    dom.refresh.addEventListener("click", () => {
      if (state.view === "stats") loadStats();
      else load();
    });
    render();
    load();
    state.timer = setInterval(() => {
      if (document.hidden) return;
      if (state.view === "stats") loadStats({ silent: true });
      else load({ silent: true });
    }, REFRESH_MS);
  }

  function fail(error) {
    state.error =
      `${error?.message || error}。面板需要在 ZCode 内打开：确认插件已安装并启用，然后从左侧栏「模型用量」进入。`;
    render();
  }

  return { start, setTheme, apply, fail };
}
