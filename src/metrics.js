import client from "prom-client";
import { appVersion, serviceName } from "./app-meta.js";

const register = new client.Registry();

client.collectDefaultMetrics({
  register,
  prefix: "snapreview_"
});

const appInfo = new client.Gauge({
  name: "snapreview_app_info",
  help: "Static application metadata.",
  labelNames: ["name", "version"]
});
appInfo.set({ name: serviceName, version: appVersion }, 1);
register.registerMetric(appInfo);

const httpRequestsTotal = new client.Counter({
  name: "snapreview_http_requests_total",
  help: "Total HTTP requests handled by the app.",
  labelNames: ["method", "route", "status_code"]
});
register.registerMetric(httpRequestsTotal);

const httpRequestDuration = new client.Histogram({
  name: "snapreview_http_request_duration_seconds",
  help: "HTTP request duration in seconds.",
  labelNames: ["method", "route", "status_code"],
  buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10]
});
register.registerMetric(httpRequestDuration);

const githubOperationsTotal = new client.Counter({
  name: "snapreview_github_operations_total",
  help: "GitHub operations performed by the app.",
  labelNames: ["operation", "outcome"]
});
register.registerMetric(githubOperationsTotal);

const githubOperationDuration = new client.Histogram({
  name: "snapreview_github_operation_duration_seconds",
  help: "GitHub operation duration in seconds.",
  labelNames: ["operation", "outcome"],
  buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 20]
});
register.registerMetric(githubOperationDuration);

const auditEventsTotal = new client.Counter({
  name: "snapreview_audit_events_total",
  help: "Application audit events.",
  labelNames: ["event", "outcome"]
});
register.registerMetric(auditEventsTotal);

const clientPerformanceDuration = new client.Histogram({
  name: "snapreview_client_performance_duration_seconds",
  help: "Client-reported page milestone timings in seconds.",
  labelNames: ["milestone"],
  buckets: [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 20, 60]
});
register.registerMetric(clientPerformanceDuration);

function normalizeRoute(req) {
  return req.route?.path || req.baseUrl || req.path || "unmatched";
}

export function metricsMiddleware(req, res, next) {
  const startedAt = process.hrtime.bigint();

  res.on("finish", () => {
    const durationSeconds = Number(process.hrtime.bigint() - startedAt) / 1_000_000_000;
    const labels = {
      method: req.method,
      route: normalizeRoute(req),
      status_code: String(res.statusCode)
    };

    httpRequestsTotal.inc(labels);
    httpRequestDuration.observe(labels, durationSeconds);
  });

  next();
}

export function recordGithubOperation(operation, outcome, durationSeconds) {
  const labels = { operation, outcome };
  githubOperationsTotal.inc(labels);
  githubOperationDuration.observe(labels, durationSeconds);
}

export function recordAuditEvent(event, outcome = "success") {
  auditEventsTotal.inc({ event, outcome });
}

export function recordClientPerformanceMilestone(milestone, durationSeconds) {
  clientPerformanceDuration.observe({ milestone }, durationSeconds);
}

export async function renderMetrics() {
  return register.metrics();
}

export function metricsContentType() {
  return register.contentType;
}
