import { randomUUID } from "node:crypto";
import pino from "pino";
import pinoHttp from "pino-http";
import { context, trace } from "@opentelemetry/api";
import { appVersion, serviceName } from "./app-meta.js";
import { recordAuditEvent } from "./metrics.js";

function activeTraceFields() {
  const activeSpan = trace.getSpan(context.active());
  const spanContext = activeSpan?.spanContext();
  if (!spanContext?.traceId || !spanContext?.spanId) {
    return {};
  }

  return {
    trace_id: spanContext.traceId,
    span_id: spanContext.spanId,
    trace_flags: spanContext.traceFlags.toString(16).padStart(2, "0")
  };
}

export function buildLogger({ destination } = {}) {
  return pino({
    level: process.env.LOG_LEVEL || "info",
    timestamp: pino.stdTimeFunctions.isoTime,
    mixin() {
      return activeTraceFields();
    },
    base: {
      service: serviceName,
      version: appVersion,
      environment: process.env.NODE_ENV || "development"
    },
    redact: {
      paths: [
        "req.headers.authorization",
        "req.headers.cookie",
        "github.accessToken",
        "session.githubAuth.accessToken",
        "body.client_secret"
      ],
      censor: "[redacted]"
    }
  }, destination);
}

export const logger = buildLogger();

export const requestLogger = pinoHttp({
  logger,
  quietReqLogger: true,
  autoLogging: {
    ignore(req) {
      return req.url === "/livez" || req.url === "/readyz" || req.url === "/healthz";
    }
  },
  genReqId(req, res) {
    const requestId = req.headers["x-request-id"] || randomUUID();
    res.setHeader("x-request-id", requestId);
    return requestId;
  },
  customLogLevel(req, res, error) {
    if (error || res.statusCode >= 500) {
      if (req.url === "/readyz" || req.url === "/healthz") {
        return "warn";
      }
      return "error";
    }

    if (res.statusCode >= 400) {
      return "warn";
    }

    return "info";
  },
  customSuccessMessage(req, res) {
    return `${req.method} ${req.url} -> ${res.statusCode}`;
  },
  customErrorMessage(req, res) {
    return `${req.method} ${req.url} -> ${res.statusCode}`;
  },
  customErrorObject(req, res, error, object) {
    if (req.url === "/readyz" || req.url === "/healthz") {
      return object;
    }

    return {
      ...object,
      err: error
    };
  },
  customProps() {
    return activeTraceFields();
  },
  serializers: {
    req(req) {
      return {
        id: req.id,
        method: req.method,
        url: req.url
      };
    },
    res(res) {
      return {
        statusCode: res.statusCode
      };
    }
  }
});

function resolveActor(req) {
  if (req.session?.githubAuth?.viewer?.login) {
    return {
      mode: "oauth",
      login: req.session.githubAuth.viewer.login
    };
  }

  return {
    mode: "anonymous",
    login: "anonymous"
  };
}

export function auditLog(req, event, details = {}, outcome = "success") {
  recordAuditEvent(event, outcome);

  const entry = {
    audit: true,
    event,
    outcome,
    actor: resolveActor(req),
    requestId: req.id,
    ...details
  };

  if (outcome === "failure") {
    logger.warn(entry, `audit ${event} ${outcome}`);
    return;
  }

  logger.info(entry, `audit ${event} ${outcome}`);
}
