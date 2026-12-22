const RANGES = [
  { id: "today", label: "今日" },
  { id: "7d", label: "近 7 天" },
  { id: "30d", label: "近 30 天" },
  { id: "all", label: "全部" }
];

const VIEWS = [
  { id: "overview", label: "概览" },
  { id: "daily", label: "按天" }
];

const REFRESH_MS = 10000;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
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

export function createPanel({ fetchData }) {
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
    timer: null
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
        render();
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
        state.view === "daily" ? "每天 × 每个模型的用量、缓存命中率与平均速度" : "";
    }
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

  function renderDay(day) {
    const card = el("section", "day");

    const head = el("div", "day-head");
    head.append(el("div", "day-date", fmtDay(day.date)));
    const totals = el("div", "day-totals");
    totals.append(
      el("span", "day-total", `${fmtTokens(day.totalTokens)} tokens`),
      el("span", "day-total", `${fmtCount(day.requests)} 次`),
      el("span", "day-total", `命中 ${fmtPct(day.cacheHitRate)}`),
      el("span", "day-total", `${fmtTps(day.avgTps)} tok/s`)
    );
    head.append(totals);
    card.append(head);

    if (!day.models.length) {
      card.append(el("div", "empty small", "当天没有调用记录"));
      return card;
    }

    for (const model of day.models) {
      const row = el("div", "day-model");
      row.title = `${model.providerName} · ${model.modelId}`;

      const top = el("div", "dm-top");
      top.append(el("span", "dm-name", model.modelId));
      top.append(el("span", "dm-tokens", fmtTokens(model.totalTokens)));
      row.append(top);

      const metrics = el("div", "dm-metrics");
      metrics.append(
        el("span", "dm-metric", `缓存命中 ${fmtPct(model.cacheHitRate)}`),
        el("span", "dm-metric", `平均速度 ${fmtTps(model.avgTps)} tok/s`),
        el("span", "dm-metric", `${fmtCount(model.requests)} 次`)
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

      card.append(row);
    }
    return card;
  }

  function renderDaily(data) {
    dom.models.replaceChildren();
    const days = Array.isArray(data.daily) ? data.daily : [];
    if (!days.length) {
      dom.models.append(el("div", "empty", "这个时间范围内还没有调用记录。"));
      return;
    }
    for (const day of days) dom.models.append(renderDay(day));
  }

  function renderError(message) {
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
    if (state.error) {
      renderError(state.error);
      dom.updated.textContent = "读取失败";
      return;
    }
    if (!state.data) {
      dom.summary.replaceChildren();
      dom.models.replaceChildren(el("div", "empty", "读取中…"));
      return;
    }
    renderSummary(state.data);
    if (state.view === "daily") renderDaily(state.data);
    else renderModels(state.data);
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
        render();
      }
    }
  }

  function apply(data) {
    if (!data || !Array.isArray(data.models)) return;
    if (data.range && data.range !== state.range) return;
    state.data = data;
    state.error = null;
    state.updatedAt = Date.now();
    render();
  }

  function start() {
    buildTabs();
    buildViews();
    dom.refresh.addEventListener("click", () => load());
    render();
    load();
    state.timer = setInterval(() => {
      if (!document.hidden) load({ silent: true });
    }, REFRESH_MS);
  }

  function fail(error) {
    state.error =
      `${error?.message || error}。面板需要在 ZCode 内打开：确认插件已安装并启用，然后从左侧栏「模型用量」进入。`;
    render();
  }

  return { start, setTheme, apply, fail };
}
