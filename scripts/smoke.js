import { chromium } from "playwright";

const baseUrl = process.env.SNAPREVIEW_SMOKE_BASE_URL || "http://127.0.0.1:8080";
const loginPath = process.env.SNAPREVIEW_SMOKE_LOGIN_PATH || "/test/login";
const maxCards = Math.max(1, Number(process.env.SNAPREVIEW_SMOKE_MAX_CARDS || 3));
const workspaceTimeoutMs = Math.max(1000, Number(process.env.SNAPREVIEW_SMOKE_WORKSPACE_TIMEOUT_MS || 15000));

async function readMetrics() {
  const response = await fetch(`${baseUrl}/metrics`);
  if (!response.ok) {
    throw new Error(`failed to read metrics: ${response.status}`);
  }
  return response.text();
}

function summarizeMetricBlock(metricsText, prefix) {
  return metricsText
    .split("\n")
    .filter((line) => line.startsWith(prefix))
    .slice(0, 12);
}

function isIgnorableFailure(entry) {
  return entry.includes("/api/client-performance") && entry.includes("ERR_ABORTED");
}

async function run() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  const requestFailures = [];

  page.on("console", (message) => {
    if (message.type() === "error") {
      consoleErrors.push(message.text());
    }
  });
  page.on("pageerror", (error) => {
    pageErrors.push(error.message);
  });
  page.on("requestfailed", (request) => {
    requestFailures.push(`${request.method()} ${request.url()} ${request.failure()?.errorText || "failed"}`);
  });

  const beforeMetrics = await readMetrics();
  await page.goto(`${baseUrl}${loginPath}`, { waitUntil: "networkidle" });
  await page.waitForURL(`${baseUrl}/`, { timeout: workspaceTimeoutMs });
  await page.waitForSelector("[data-queue-body] [data-select-pr]", { timeout: workspaceTimeoutMs });

  const cards = await page.locator("[data-queue-body] [data-select-pr]").all();
  const clickCount = Math.min(maxCards, cards.length);
  if (clickCount === 0) {
    throw new Error("no queue cards rendered");
  }

  const transitions = [];
  for (let index = 0; index < clickCount; index += 1) {
    const card = page.locator("[data-queue-body] [data-select-pr]").nth(index);
    const prKey = await card.getAttribute("data-pr-key");
    const startedAt = Date.now();
    await card.click();
    await page.waitForSelector(`[data-workspace-pr="${prKey}"]`, { timeout: workspaceTimeoutMs });
    await page.waitForFunction(
      (key) => {
        const node = document.querySelector(`[data-workspace-pr="${key}"]`);
        return Boolean(node && node.getAttribute("data-workspace-state") === "ready");
      },
      prKey,
      { timeout: workspaceTimeoutMs }
    );
    transitions.push({
      prKey,
      durationMs: Date.now() - startedAt
    });
  }

  const afterMetrics = await readMetrics();
  await browser.close();

  const actionableRequestFailures = requestFailures.filter((entry) => !isIgnorableFailure(entry));

  if (consoleErrors.length || pageErrors.length || actionableRequestFailures.length) {
    throw new Error(JSON.stringify({
      consoleErrors,
      pageErrors,
      requestFailures: actionableRequestFailures,
      transitions,
      metrics: summarizeMetricBlock(afterMetrics, "snapreview_client_performance_duration_seconds")
    }, null, 2));
  }

  console.log(JSON.stringify({
    ok: true,
    baseUrl,
    transitions,
    clientMetrics: summarizeMetricBlock(afterMetrics, "snapreview_client_performance_duration_seconds"),
    httpMetrics: summarizeMetricBlock(afterMetrics, "snapreview_http_request_duration_seconds"),
    githubMetrics: summarizeMetricBlock(afterMetrics, "snapreview_github_operation_duration_seconds"),
    metricsChanged: beforeMetrics !== afterMetrics
  }, null, 2));
}

run().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
