import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const DEFAULT_JSON_SECRETS_FILE = join(homedir(), ".secrets", "snapreview.json");
const DEFAULT_ENV_SECRETS_FILE = join(homedir(), ".secrets", "snapreview.env");

function applyEntries(entries) {
  for (const [key, value] of entries) {
    if (!(key in process.env) && value != null) {
      process.env[key] = String(value);
    }
  }
}

function loadJsonSecretsFile(filePath) {
  if (!existsSync(filePath)) {
    return false;
  }

  const parsed = JSON.parse(readFileSync(filePath, "utf8"));
  applyEntries(Object.entries(parsed));
  return true;
}

function parseEnvLine(line) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith("#")) {
    return null;
  }

  const separatorIndex = trimmed.indexOf("=");
  if (separatorIndex === -1) {
    return null;
  }

  const key = trimmed.slice(0, separatorIndex).trim();
  let value = trimmed.slice(separatorIndex + 1).trim();

  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1);
  }

  return [key, value];
}

function loadEnvSecretsFile(filePath) {
  if (!existsSync(filePath)) {
    return false;
  }

  const entries = readFileSync(filePath, "utf8")
    .split("\n")
    .map(parseEnvLine)
    .filter(Boolean);

  applyEntries(entries);
  return true;
}

export function loadSecretEnvFile() {
  const explicitFilePath = process.env.SNAPREVIEW_SECRETS_FILE;
  if (explicitFilePath) {
    if (explicitFilePath.endsWith(".json")) {
      loadJsonSecretsFile(explicitFilePath);
      return;
    }

    loadEnvSecretsFile(explicitFilePath);
    return;
  }

  if (loadJsonSecretsFile(DEFAULT_JSON_SECRETS_FILE)) {
    return;
  }

  loadEnvSecretsFile(DEFAULT_ENV_SECRETS_FILE);
}

loadSecretEnvFile();
