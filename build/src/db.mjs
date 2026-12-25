import { DatabaseSync } from "node:sqlite";
import { homedir } from "node:os";
import { join } from "node:path";
import { readFileSync } from "node:fs";

const DEFAULT_DB = join(homedir(), ".zcode", "cli", "db", "db.sqlite");
const PROVIDER_CONFIG = join(homedir(), ".zcode", "v2", "provider_config.json");
const DAY = 86400000;

export const RANGES = ["today", "7d", "30d", "all"];

export function resolveRange(range, now = Date.now()) {
  switch (range) {
    case "today": {
      const d = new Date(now);
      d.setHours(0, 0, 0, 0);
      return { since: d.getTime(), until: now, label: "今日" };
    }
    case "30d":
      return { since: now - 30 * DAY, until: now, label: "近 30 天" };
    case "all":
      return { since: 0, until: now, label: "全部" };
    default:
      return { since: now - 7 * DAY, until: now, label: "近 7 天" };
  }
}

function readProviderNames() {
  const names = new Map();
  try {
    const cfg = JSON.parse(readFileSync(PROVIDER_CONFIG, "utf8"));
    const rules = cfg?.config?.providerConfigRules?.providerRules ?? [];
    for (const rule of rules) {
      if (rule?.providerId) names.set(rule.providerId, rule.providerName || rule.providerId);
    }
  } catch {
    // provider_config.json 不存在或结构变化时退回短 id
  }
  return names;
}

function ratio(a, b) {
  return b > 0 ? a / b : 0;
}

export function queryUsage(range = "7d") {
  const r = resolveRange(range);
  const dbPath = process.env.ZCODE_USAGE_DB || DEFAULT_DB;
  let db;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
  } catch (error) {
    throw new Error(`无法打开用量数据库 ${dbPath}：${error.message}`);
  }

  try {
    db.exec("PRAGMA busy_timeout = 3000");

    const perModel = db
      .prepare(
        `SELECT provider_id AS providerId,
                model_id AS modelId,
                COUNT(*) AS requests,
                COALESCE(SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END), 0) AS errors,
                COALESCE(SUM(input_tokens), 0) AS inputTokens,
                COALESCE(SUM(output_tokens), 0) AS outputTokens,
                COALESCE(SUM(reasoning_tokens), 0) AS reasoningTokens,
                COALESCE(SUM(cache_read_input_tokens), 0) AS cacheReadTokens,
                COALESCE(SUM(cache_creation_input_tokens), 0) AS cacheWriteTokens,
                COALESCE(SUM(computed_total_tokens), 0) AS totalTokens,
                AVG(time_to_first_token_ms) AS avgTtft,
                MAX(started_at) AS lastAt,
                COALESCE(SUM(CASE WHEN duration_ms > time_to_first_token_ms
                                  AND output_tokens > COALESCE(reasoning_tokens, 0)
                                  THEN output_tokens - COALESCE(reasoning_tokens, 0) ELSE 0 END), 0) AS genOutputTokens,
                COALESCE(SUM(CASE WHEN duration_ms > time_to_first_token_ms
                                  AND output_tokens > COALESCE(reasoning_tokens, 0)
                                  THEN CASE WHEN duration_ms - time_to_first_token_ms < 1000
                                            THEN 1000 ELSE duration_ms - time_to_first_token_ms END
                                  ELSE 0 END), 0) AS genDurationMs
         FROM model_usage
         WHERE started_at >= ? AND started_at <= ?
         GROUP BY provider_id, model_id
         ORDER BY totalTokens DESC`
      )
      .all(r.since, r.until);

    const lastRows = db
      .prepare(
        `SELECT providerId, modelId, outputTokens, reasoningTokens, durationMs, ttft, startedAt
         FROM (
           SELECT provider_id AS providerId, model_id AS modelId,
                  output_tokens AS outputTokens, reasoning_tokens AS reasoningTokens,
                  duration_ms AS durationMs,
                  time_to_first_token_ms AS ttft, started_at AS startedAt,
                  ROW_NUMBER() OVER (PARTITION BY provider_id, model_id
                                     ORDER BY started_at DESC) AS rn
           FROM model_usage
           WHERE started_at >= ? AND started_at <= ?
         )
         WHERE rn = 1`
      )
      .all(r.since, r.until);

    const totals = db
      .prepare(
        `SELECT COUNT(*) AS requests,
                COALESCE(SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END), 0) AS errors,
                COALESCE(SUM(input_tokens), 0) AS inputTokens,
                COALESCE(SUM(output_tokens), 0) AS outputTokens,
                COALESCE(SUM(cache_read_input_tokens), 0) AS cacheReadTokens,
                COALESCE(SUM(cache_creation_input_tokens), 0) AS cacheWriteTokens,
                COALESCE(SUM(computed_total_tokens), 0) AS totalTokens,
                AVG(time_to_first_token_ms) AS avgTtft,
                COALESCE(SUM(CASE WHEN duration_ms > time_to_first_token_ms
                                  AND output_tokens > COALESCE(reasoning_tokens, 0)
                                  THEN output_tokens - COALESCE(reasoning_tokens, 0) ELSE 0 END), 0) AS genOutputTokens,
                COALESCE(SUM(CASE WHEN duration_ms > time_to_first_token_ms
                                  AND output_tokens > COALESCE(reasoning_tokens, 0)
                                  THEN CASE WHEN duration_ms - time_to_first_token_ms < 1000
                                            THEN 1000 ELSE duration_ms - time_to_first_token_ms END
                                  ELSE 0 END), 0) AS genDurationMs
         FROM model_usage
         WHERE started_at >= ? AND started_at <= ?`
      )
      .get(r.since, r.until);

    const perDay = db
      .prepare(
        `SELECT date(started_at / 1000, 'unixepoch', 'localtime') AS day,
                provider_id AS providerId,
                model_id AS modelId,
                COUNT(*) AS requests,
                COALESCE(SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END), 0) AS errors,
                COALESCE(SUM(input_tokens), 0) AS inputTokens,
                COALESCE(SUM(output_tokens), 0) AS outputTokens,
                COALESCE(SUM(reasoning_tokens), 0) AS reasoningTokens,
                COALESCE(SUM(cache_read_input_tokens), 0) AS cacheReadTokens,
                COALESCE(SUM(cache_creation_input_tokens), 0) AS cacheWriteTokens,
                COALESCE(SUM(computed_total_tokens), 0) AS totalTokens,
                AVG(time_to_first_token_ms) AS avgTtft,
                COALESCE(SUM(CASE WHEN duration_ms > time_to_first_token_ms
                                  AND output_tokens > COALESCE(reasoning_tokens, 0)
                                  THEN output_tokens - COALESCE(reasoning_tokens, 0) ELSE 0 END), 0) AS genOutputTokens,
                COALESCE(SUM(CASE WHEN duration_ms > time_to_first_token_ms
                                  AND output_tokens > COALESCE(reasoning_tokens, 0)
                                  THEN CASE WHEN duration_ms - time_to_first_token_ms < 1000
                                            THEN 1000 ELSE duration_ms - time_to_first_token_ms END
                                  ELSE 0 END), 0) AS genDurationMs
         FROM model_usage
         WHERE started_at >= ? AND started_at <= ?
         GROUP BY day, provider_id, model_id
         ORDER BY day DESC, totalTokens DESC`
      )
      .all(r.since, r.until);

    const names = readProviderNames();
    const lastByModel = new Map(lastRows.map((row) => [`${row.providerId}\u0000${row.modelId}`, row]));

    const models = perModel.map((row) => {
      const hitBase = row.inputTokens > 0 ? row.inputTokens : row.cacheWriteTokens + row.cacheReadTokens;
      const last = lastByModel.get(`${row.providerId}\u0000${row.modelId}`);
      const lastVisible = last ? Math.max(0, last.outputTokens - (last.reasoningTokens || 0)) : 0;
      const lastGenMs =
        last && last.durationMs > last.ttft && lastVisible > 0
          ? Math.max(last.durationMs - last.ttft, 1000)
          : 0;
      return {
        providerId: row.providerId,
        providerName: names.get(row.providerId) || row.providerId.slice(0, 8),
        modelId: row.modelId,
        requests: row.requests,
        errors: row.errors,
        errorRate: ratio(row.errors, row.requests),
        inputTokens: row.inputTokens,
        outputTokens: row.outputTokens,
        reasoningTokens: row.reasoningTokens,
        cacheReadTokens: row.cacheReadTokens,
        cacheWriteTokens: row.cacheWriteTokens,
        totalTokens: row.totalTokens,
        cacheHitRate: ratio(row.cacheReadTokens, hitBase),
        avgTps: row.genDurationMs > 0 ? (row.genOutputTokens * 1000) / row.genDurationMs : null,
        lastTps: lastGenMs > 0 ? (lastVisible * 1000) / lastGenMs : null,
        avgTtft: row.avgTtft,
        lastAt: row.lastAt,
        share: ratio(row.totalTokens, totals.totalTokens)
      };
    });

    const dayRows = new Map();
    for (const row of perDay) {
      if (!dayRows.has(row.day)) dayRows.set(row.day, []);
      dayRows.get(row.day).push(row);
    }

    const daily = [...dayRows.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([date, rows]) => {
        const dayTotals = rows.reduce(
          (acc, row) => {
            acc.requests += row.requests;
            acc.errors += row.errors;
            acc.inputTokens += row.inputTokens;
            acc.outputTokens += row.outputTokens;
            acc.cacheReadTokens += row.cacheReadTokens;
            acc.cacheWriteTokens += row.cacheWriteTokens;
            acc.totalTokens += row.totalTokens;
            acc.genOutputTokens += row.genOutputTokens;
            acc.genDurationMs += row.genDurationMs;
            return acc;
          },
          {
            requests: 0,
            errors: 0,
            inputTokens: 0,
            outputTokens: 0,
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
            totalTokens: 0,
            genOutputTokens: 0,
            genDurationMs: 0
          }
        );
        const dayHitBase =
          dayTotals.inputTokens > 0
            ? dayTotals.inputTokens
            : dayTotals.cacheWriteTokens + dayTotals.cacheReadTokens;
        const dayModels = rows.map((row) => {
          const hitBase = row.inputTokens > 0 ? row.inputTokens : row.cacheWriteTokens + row.cacheReadTokens;
          return {
            providerId: row.providerId,
            providerName: names.get(row.providerId) || row.providerId.slice(0, 8),
            modelId: row.modelId,
            requests: row.requests,
            errors: row.errors,
            inputTokens: row.inputTokens,
            outputTokens: row.outputTokens,
            reasoningTokens: row.reasoningTokens,
            cacheReadTokens: row.cacheReadTokens,
            cacheWriteTokens: row.cacheWriteTokens,
            totalTokens: row.totalTokens,
            cacheHitRate: ratio(row.cacheReadTokens, hitBase),
            avgTps: row.genDurationMs > 0 ? (row.genOutputTokens * 1000) / row.genDurationMs : null,
            avgTtft: row.avgTtft,
            share: ratio(row.totalTokens, dayTotals.totalTokens)
          };
        });
        return {
          date,
          totalTokens: dayTotals.totalTokens,
          requests: dayTotals.requests,
          errors: dayTotals.errors,
          cacheHitRate: ratio(dayTotals.cacheReadTokens, dayHitBase),
          avgTps:
            dayTotals.genDurationMs > 0 ? (dayTotals.genOutputTokens * 1000) / dayTotals.genDurationMs : null,
          models: dayModels
        };
      });

    const hitBase = totals.inputTokens > 0 ? totals.inputTokens : totals.cacheWriteTokens + totals.cacheReadTokens;
    return {
      range,
      label: r.label,
      since: r.since,
      until: r.until,
      generatedAt: Date.now(),
      summary: {
        totalTokens: totals.totalTokens,
        requests: totals.requests,
        errors: totals.errors,
        cacheHitRate: ratio(totals.cacheReadTokens, hitBase),
        avgTps: totals.genDurationMs > 0 ? (totals.genOutputTokens * 1000) / totals.genDurationMs : null,
        avgTtft: totals.avgTtft,
        models: models.length
      },
      models,
      daily
    };
  } finally {
    db.close();
  }
}

function localDateString(timestamp) {
  const d = new Date(timestamp);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function recentLocalDates(count, now = Date.now()) {
  const base = new Date(now);
  base.setHours(12, 0, 0, 0);
  const dates = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const d = new Date(base);
    d.setDate(base.getDate() - i);
    dates.push(localDateString(d.getTime()));
  }
  return dates;
}

function dateToDayNumber(date) {
  const [y, m, d] = date.split("-").map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / DAY);
}

export function queryStats(days = 7) {
  const rangeDays = days === 30 ? 30 : 7;
  const dbPath = process.env.ZCODE_USAGE_DB || DEFAULT_DB;
  let db;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
  } catch (error) {
    throw new Error(`无法打开用量数据库 ${dbPath}：${error.message}`);
  }

  try {
    db.exec("PRAGMA busy_timeout = 3000");

    const dailyRows = db
      .prepare(
        `SELECT date(started_at / 1000, 'unixepoch', 'localtime') AS day,
                COUNT(*) AS requests,
                COALESCE(SUM(computed_total_tokens), 0) AS tokens
         FROM model_usage
         GROUP BY day
         ORDER BY day ASC`
      )
      .all();

    const totalsRow = db
      .prepare(`SELECT COALESCE(SUM(computed_total_tokens), 0) AS totalTokens FROM model_usage`)
      .get();

    let chatRow = db
      .prepare(
        `SELECT MAX(total) AS maxDuration FROM (
           SELECT session_id, SUM(COALESCE(duration_ms, 0)) AS total
           FROM turn_usage
           GROUP BY session_id
         )`
      )
      .get();
    let longestChatMs = Number(chatRow?.maxDuration) || 0;
    if (!longestChatMs) {
      chatRow = db
        .prepare(
          `SELECT MAX(total) AS maxDuration FROM (
             SELECT session_id, SUM(COALESCE(duration_ms, 0)) AS total
             FROM model_usage
             GROUP BY session_id
           )`
        )
        .get();
      longestChatMs = Number(chatRow?.maxDuration) || 0;
    }

    const dailyAll = dailyRows.map((row) => ({
      date: row.day,
      tokens: row.tokens,
      requests: row.requests
    }));
    const dailyByDate = new Map(dailyAll.map((row) => [row.date, row]));

    let peakTokens = 0;
    let peakDate = null;
    for (const row of dailyAll) {
      if (row.tokens > peakTokens) {
        peakTokens = row.tokens;
        peakDate = row.date;
      }
    }

    const dayNumbers = [...new Set(dailyAll.filter((row) => row.requests > 0).map((row) => dateToDayNumber(row.date)))]
      .sort((a, b) => a - b);
    let longestStreak = 0;
    let run = 0;
    let previous = null;
    for (const n of dayNumbers) {
      run = previous !== null && n === previous + 1 ? run + 1 : 1;
      if (run > longestStreak) longestStreak = run;
      previous = n;
    }
    const todayNumber = dateToDayNumber(localDateString(Date.now()));
    let currentStreak = 0;
    const activeSet = new Set(dayNumbers);
    for (let n = todayNumber; activeSet.has(n); n -= 1) currentStreak += 1;

    const heatmapDates = recentLocalDates(365);
    const heatmap = heatmapDates.map(
      (date) => dailyByDate.get(date) || { date, tokens: 0, requests: 0 }
    );

    const trendDates = recentLocalDates(rangeDays);
    const firstDate = new Date();
    firstDate.setHours(0, 0, 0, 0);
    firstDate.setDate(firstDate.getDate() - (rangeDays - 1));
    const trendSince = firstDate.getTime();

    const trendRows = db
      .prepare(
        `SELECT date(started_at / 1000, 'unixepoch', 'localtime') AS day,
                provider_id AS providerId,
                model_id AS modelId,
                COUNT(*) AS requests,
                COALESCE(SUM(computed_total_tokens), 0) AS tokens
         FROM model_usage
         WHERE started_at >= ?
         GROUP BY day, provider_id, model_id
         ORDER BY day ASC, tokens DESC`
      )
      .all(trendSince);

    const names = readProviderNames();
    const trendMap = new Map();
    const modelTotals = new Map();
    for (const row of trendRows) {
      if (!trendMap.has(row.day)) trendMap.set(row.day, []);
      trendMap.get(row.day).push({
        providerId: row.providerId,
        providerName: names.get(row.providerId) || row.providerId.slice(0, 8),
        modelId: row.modelId,
        tokens: row.tokens,
        requests: row.requests
      });
      const key = `${row.providerId}\u0000${row.modelId}`;
      const existing = modelTotals.get(key);
      if (existing) existing.tokens += row.tokens;
      else {
        modelTotals.set(key, {
          providerId: row.providerId,
          providerName: names.get(row.providerId) || row.providerId.slice(0, 8),
          modelId: row.modelId,
          tokens: row.tokens
        });
      }
    }

    const trendTotal = [...modelTotals.values()].reduce((sum, item) => sum + item.tokens, 0);
    const models = [...modelTotals.values()]
      .map((item) => ({ ...item, share: ratio(item.tokens, trendTotal) }))
      .sort((a, b) => b.tokens - a.tokens);

    const trend = trendDates.map((date) => ({
      date,
      models: trendMap.get(date) || []
    }));

    return {
      generatedAt: Date.now(),
      rangeDays,
      totals: {
        totalTokens: totalsRow.totalTokens,
        peakTokens,
        peakDate,
        longestChatMs,
        currentStreak,
        longestStreak
      },
      heatmap,
      trend,
      models
    };
  } finally {
    db.close();
  }
}

export function queryDay(date) {
  const [year, month, day] = String(date || "").split("-").map(Number);
  if (!year || !month || !day) throw new Error(`无效日期：${date}`);
  const start = new Date(year, month - 1, day, 0, 0, 0, 0);
  const end = new Date(year, month - 1, day + 1, 0, 0, 0, 0);
  const since = start.getTime();
  const until = end.getTime();

  const dbPath = process.env.ZCODE_USAGE_DB || DEFAULT_DB;
  let db;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
  } catch (error) {
    throw new Error(`无法打开用量数据库 ${dbPath}：${error.message}`);
  }

  try {
    db.exec("PRAGMA busy_timeout = 3000");
    const rows = db
      .prepare(
        `SELECT provider_id AS providerId,
                model_id AS modelId,
                COUNT(*) AS requests,
                COALESCE(SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END), 0) AS errors,
                COALESCE(SUM(input_tokens), 0) AS inputTokens,
                COALESCE(SUM(output_tokens), 0) AS outputTokens,
                COALESCE(SUM(reasoning_tokens), 0) AS reasoningTokens,
                COALESCE(SUM(cache_read_input_tokens), 0) AS cacheReadTokens,
                COALESCE(SUM(cache_creation_input_tokens), 0) AS cacheWriteTokens,
                COALESCE(SUM(computed_total_tokens), 0) AS totalTokens,
                AVG(time_to_first_token_ms) AS avgTtft,
                COALESCE(SUM(CASE WHEN duration_ms > time_to_first_token_ms
                                  AND output_tokens > COALESCE(reasoning_tokens, 0)
                                  THEN output_tokens - COALESCE(reasoning_tokens, 0) ELSE 0 END), 0) AS genOutputTokens,
                COALESCE(SUM(CASE WHEN duration_ms > time_to_first_token_ms
                                  AND output_tokens > COALESCE(reasoning_tokens, 0)
                                  THEN CASE WHEN duration_ms - time_to_first_token_ms < 1000
                                            THEN 1000 ELSE duration_ms - time_to_first_token_ms END
                                  ELSE 0 END), 0) AS genDurationMs
         FROM model_usage
         WHERE started_at >= ? AND started_at < ?
         GROUP BY provider_id, model_id
         ORDER BY totalTokens DESC`
      )
      .all(since, until);

    const names = readProviderNames();
    const dayTotals = rows.reduce(
      (acc, row) => {
        acc.requests += row.requests;
        acc.errors += row.errors;
        acc.inputTokens += row.inputTokens;
        acc.outputTokens += row.outputTokens;
        acc.cacheReadTokens += row.cacheReadTokens;
        acc.cacheWriteTokens += row.cacheWriteTokens;
        acc.totalTokens += row.totalTokens;
        acc.genOutputTokens += row.genOutputTokens;
        acc.genDurationMs += row.genDurationMs;
        return acc;
      },
      {
        requests: 0,
        errors: 0,
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        totalTokens: 0,
        genOutputTokens: 0,
        genDurationMs: 0
      }
    );
    const dayHitBase =
      dayTotals.inputTokens > 0
        ? dayTotals.inputTokens
        : dayTotals.cacheWriteTokens + dayTotals.cacheReadTokens;
    const models = rows.map((row) => {
      const hitBase = row.inputTokens > 0 ? row.inputTokens : row.cacheWriteTokens + row.cacheReadTokens;
      return {
        providerId: row.providerId,
        providerName: names.get(row.providerId) || row.providerId.slice(0, 8),
        modelId: row.modelId,
        requests: row.requests,
        errors: row.errors,
        inputTokens: row.inputTokens,
        outputTokens: row.outputTokens,
        reasoningTokens: row.reasoningTokens,
        cacheReadTokens: row.cacheReadTokens,
        cacheWriteTokens: row.cacheWriteTokens,
        totalTokens: row.totalTokens,
        cacheHitRate: ratio(row.cacheReadTokens, hitBase),
        avgTps: row.genDurationMs > 0 ? (row.genOutputTokens * 1000) / row.genDurationMs : null,
        avgTtft: row.avgTtft,
        share: ratio(row.totalTokens, dayTotals.totalTokens)
      };
    });

    const label = localDateString(since);
    return {
      date: label,
      totalTokens: dayTotals.totalTokens,
      requests: dayTotals.requests,
      errors: dayTotals.errors,
      cacheHitRate: ratio(dayTotals.cacheReadTokens, dayHitBase),
      avgTps:
        dayTotals.genDurationMs > 0 ? (dayTotals.genOutputTokens * 1000) / dayTotals.genDurationMs : null,
      models
    };
  } finally {
    db.close();
  }
}
