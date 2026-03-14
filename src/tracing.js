import { resourceFromAttributes } from "@opentelemetry/resources";
import { NodeSDK } from "@opentelemetry/sdk-node";
import { getNodeAutoInstrumentations } from "@opentelemetry/auto-instrumentations-node";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import semanticConventions from "@opentelemetry/semantic-conventions";
import { appVersion, serviceName } from "./app-meta.js";

const {
  ATTR_DEPLOYMENT_ENVIRONMENT_NAME,
  ATTR_SERVICE_NAME,
  ATTR_SERVICE_VERSION
} = semanticConventions;

let sdk;
let handlersRegistered = false;

function buildTraceExporter() {
  if (!process.env.OTEL_EXPORTER_OTLP_ENDPOINT) {
    return undefined;
  }

  const baseUrl = process.env.OTEL_EXPORTER_OTLP_ENDPOINT.replace(/\/$/, "");
  const url = baseUrl.endsWith("/v1/traces") ? baseUrl : `${baseUrl}/v1/traces`;
  return new OTLPTraceExporter({ url });
}

export async function startTracing() {
  if (process.env.OTEL_SDK_DISABLED === "true" || sdk) {
    return;
  }

  sdk = new NodeSDK({
    resource: resourceFromAttributes({
      [ATTR_SERVICE_NAME]: serviceName,
      [ATTR_SERVICE_VERSION]: appVersion,
      [ATTR_DEPLOYMENT_ENVIRONMENT_NAME]: process.env.NODE_ENV || "development"
    }),
    traceExporter: buildTraceExporter(),
    instrumentations: [getNodeAutoInstrumentations()]
  });

  await sdk.start();

  if (handlersRegistered) {
    return;
  }

  handlersRegistered = true;
  const shutdown = async () => {
    if (!sdk) {
      return;
    }

    try {
      await sdk.shutdown();
    } catch (error) {
      console.error("failed to shut down tracing", error);
    }
  };

  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}
