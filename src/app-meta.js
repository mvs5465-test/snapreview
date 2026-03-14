import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const packageJsonPath = fileURLToPath(new URL("../package.json", import.meta.url));
const packageJson = JSON.parse(readFileSync(packageJsonPath, "utf8"));

export const appName = packageJson.name;
export const appVersion = packageJson.version;
export const serviceName = process.env.OTEL_SERVICE_NAME || "snapreview";
