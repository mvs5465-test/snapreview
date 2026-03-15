import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { PassThrough } from "node:stream";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { appVersion } from "../src/app-meta.js";
import { buildClientSessionState } from "../src/client-state.js";
import { buildLogger } from "../src/logger.js";
import { attachCsrfToken, requireTrustedOrigin } from "../src/security.js";

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)));

test("client session state omits the raw github access token", () => {
  const req = {
    csrfToken: "csrf-token",
    session: {
      githubAuth: {
        accessToken: "gho_secret_token",
        viewer: {
          login: "alice",
          profileUrl: "https://github.com/alice"
        }
      }
    }
  };

  const payload = buildClientSessionState(req);
  assert.deepEqual(payload, {
    csrfToken: "csrf-token",
    viewer: {
      login: "alice",
      profileUrl: "https://github.com/alice"
    }
  });
  assert.equal(JSON.stringify(payload).includes("gho_secret_token"), false);
});

test("structured logs redact session access tokens", async () => {
  const sink = new PassThrough();
  let output = "";
  sink.setEncoding("utf8");
  sink.on("data", (chunk) => {
    output += chunk;
  });

  const logger = buildLogger({ destination: sink });
  logger.info({
    session: {
      githubAuth: {
        accessToken: "gho_secret_token"
      }
    }
  }, "token test");
  logger.flush?.();
  sink.end();
  await once(sink, "end");

  assert.equal(output.includes("gho_secret_token"), false);
  assert.equal(output.includes("[redacted]"), true);
});

test("http responses do not echo configured secrets", async () => {
  const port = 8192 + Math.floor(Math.random() * 200);
  const env = {
    ...process.env,
    PORT: String(port),
    GITHUB_ORG: "test",
    GITHUB_CLIENT_ID: "client-id-for-test",
    GITHUB_CLIENT_SECRET: "client-secret-for-test",
    SESSION_SECRET: "session-secret-for-test",
    APP_BASE_URL: `http://127.0.0.1:${port}`,
    LOG_LEVEL: "error"
  };

  const child = spawn(process.execPath, [join(repoRoot, "src/bootstrap.js")], {
    cwd: repoRoot,
    env,
    stdio: ["ignore", "pipe", "pipe"]
  });

  try {
    await waitForServer(`http://127.0.0.1:${port}/livez`);

    const [loginRes, healthRes] = await Promise.all([
      fetch(`http://127.0.0.1:${port}/login`),
      fetch(`http://127.0.0.1:${port}/readyz`)
    ]);
    const [loginBody, healthBody] = await Promise.all([
      loginRes.text(),
      healthRes.text()
    ]);
    const csp = loginRes.headers.get("content-security-policy") || "";

    for (const secret of [env.GITHUB_CLIENT_SECRET, env.SESSION_SECRET]) {
      assert.equal(loginBody.includes(secret), false);
      assert.equal(healthBody.includes(secret), false);
    }
    assert.equal(csp.includes("script-src 'self'"), true);
    assert.equal(csp.includes("'unsafe-inline'"), false);
  } finally {
    await stopChild(child);
  }
});

test("trusted origin middleware fails closed when no trusted origins are configured", () => {
  const originalAppBaseUrl = process.env.APP_BASE_URL;
  const originalAllowedOrigins = process.env.ALLOWED_ORIGINS;
  delete process.env.APP_BASE_URL;
  delete process.env.ALLOWED_ORIGINS;

  try {
    let statusCode = null;
    let payload = null;
    let nextCalled = false;
    const res = {
      status(code) {
        statusCode = code;
        return this;
      },
      json(body) {
        payload = body;
        return this;
      }
    };

    requireTrustedOrigin({
      get() {
        return undefined;
      }
    }, res, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, false);
    assert.equal(statusCode, 403);
    assert.deepEqual(payload, {
      error: "Server misconfiguration: no trusted origins defined."
    });
  } finally {
    if (originalAppBaseUrl == null) {
      delete process.env.APP_BASE_URL;
    } else {
      process.env.APP_BASE_URL = originalAppBaseUrl;
    }

    if (originalAllowedOrigins == null) {
      delete process.env.ALLOWED_ORIGINS;
    } else {
      process.env.ALLOWED_ORIGINS = originalAllowedOrigins;
    }
  }
});

test("csrf token attachment throws when no csrf or session secret is configured", () => {
  const originalCsrfSecret = process.env.CSRF_SECRET;
  const originalSessionSecret = process.env.SESSION_SECRET;
  delete process.env.CSRF_SECRET;
  delete process.env.SESSION_SECRET;

  const req = {
    method: "GET",
    path: "/login",
    headers: {}
  };
  const res = {
    append() {}
  };

  try {
    assert.throws(
      () => attachCsrfToken(req, res, () => {}),
      /CSRF_SECRET or SESSION_SECRET must be set\./
    );
  } finally {
    if (originalCsrfSecret == null) {
      delete process.env.CSRF_SECRET;
    } else {
      process.env.CSRF_SECRET = originalCsrfSecret;
    }

    if (originalSessionSecret == null) {
      delete process.env.SESSION_SECRET;
    } else {
      process.env.SESSION_SECRET = originalSessionSecret;
    }
  }
});

test("/healthz only exposes status and version", async () => {
  const port = 8392 + Math.floor(Math.random() * 200);
  const env = {
    ...process.env,
    PORT: String(port),
    GITHUB_ORG: "test",
    GITHUB_CLIENT_ID: "client-id-for-test",
    GITHUB_CLIENT_SECRET: "client-secret-for-test",
    SESSION_SECRET: "session-secret-for-test",
    ALLOWED_GITHUB_USERS: "alice",
    APP_BASE_URL: `http://127.0.0.1:${port}`,
    LOG_LEVEL: "error"
  };

  const child = spawn(process.execPath, [join(repoRoot, "src/bootstrap.js")], {
    cwd: repoRoot,
    env,
    stdio: ["ignore", "pipe", "pipe"]
  });

  try {
    await waitForServer(`http://127.0.0.1:${port}/livez`);

    const response = await fetch(`http://127.0.0.1:${port}/healthz`);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.deepEqual(body, {
      status: "ok",
      version: appVersion
    });
    for (const field of [
      "secureCookies",
      "sessionStoreType",
      "allowedUsersCount",
      "allowedRepositoriesConfigured",
      "preauthIdentityHeader",
      "preauthEmailHeader",
      "preauthGroupsHeader",
      "checks",
      "timestamp",
      "service",
      "uptimeSeconds"
    ]) {
      assert.equal(Object.hasOwn(body, field), false);
    }
  } finally {
    await stopChild(child);
  }
});

test("startup warns when repository allowlist is left empty", async () => {
  const port = 8592 + Math.floor(Math.random() * 200);
  const env = {
    ...process.env,
    PORT: String(port),
    GITHUB_ORG: "engineering",
    GITHUB_CLIENT_ID: "client-id-for-test",
    GITHUB_CLIENT_SECRET: "client-secret-for-test",
    SESSION_SECRET: "session-secret-for-test",
    APP_BASE_URL: `http://127.0.0.1:${port}`,
    LOG_LEVEL: "warn",
    ALLOWED_GITHUB_USERS: "alice",
    ALLOWED_GITHUB_REPOSITORIES: ""
  };

  const child = spawn(process.execPath, [join(repoRoot, "src/bootstrap.js")], {
    cwd: repoRoot,
    env,
    stdio: ["ignore", "pipe", "pipe"]
  });

  let output = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    output += chunk;
  });
  child.stderr.on("data", (chunk) => {
    output += chunk;
  });

  try {
    await waitForServer(`http://127.0.0.1:${port}/livez`);
    await new Promise((resolve) => setTimeout(resolve, 150));
    assert.equal(output.includes("ALLOWED_GITHUB_REPOSITORIES is empty"), true);
    assert.equal(output.includes("allow all repositories in the configured allowed orgs"), true);
  } finally {
    await stopChild(child);
  }
});

test("malformed json requests return a generic bad request response", async () => {
  const port = 8692 + Math.floor(Math.random() * 200);
  const env = {
    ...process.env,
    PORT: String(port),
    GITHUB_ORG: "test",
    GITHUB_CLIENT_ID: "client-id-for-test",
    GITHUB_CLIENT_SECRET: "client-secret-for-test",
    SESSION_SECRET: "session-secret-for-test",
    ALLOWED_GITHUB_USERS: "alice",
    APP_BASE_URL: `http://127.0.0.1:${port}`,
    LOG_LEVEL: "error"
  };

  const child = spawn(process.execPath, [join(repoRoot, "src/bootstrap.js")], {
    cwd: repoRoot,
    env,
    stdio: ["ignore", "pipe", "pipe"]
  });

  try {
    await waitForServer(`http://127.0.0.1:${port}/livez`);

    const response = await fetch(`http://127.0.0.1:${port}/api/pull-request-review`, {
      method: "POST",
      headers: {
        "content-type": "application/json"
      },
      body: "{bad json}"
    });
    const body = await response.text();

    assert.equal(response.status, 400);
    assert.equal(body, "{\"error\":\"Bad request\"}");
    assert.equal(body.includes("SyntaxError"), false);
    assert.equal(body.includes("/Users/"), false);
    assert.equal(body.includes("node_modules"), false);
  } finally {
    await stopChild(child);
  }
});

test("markdown link labels are explicitly escaped in renderInline", async () => {
  const appSource = await readFile(join(repoRoot, "public/app.js"), "utf8");
  const linkReplacement = '.replace(/\\[([^\\]]+)\\]\\((https?:\\/\\/[^)\\s]+)\\)/g, (_, label, url) => `<a href="${escapeHtml(safeExternalUrl(url))}" target="_blank" rel="noreferrer">${escapeHtml(label)}</a>`);';

  assert.equal(appSource.includes(linkReplacement), true);
});

async function waitForServer(url, attempts = 30) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetch(url);
      if (response.ok) {
        return;
      }
    } catch {
      // Retry until the server is ready.
    }

    await new Promise((resolve) => setTimeout(resolve, 200));
  }

  throw new Error(`Timed out waiting for ${url}`);
}

async function stopChild(child) {
  if (child.exitCode != null) {
    return;
  }

  child.kill("SIGTERM");
  const exited = await Promise.race([
    once(child, "exit").then(() => true).catch(() => false),
    new Promise((resolve) => setTimeout(() => resolve(false), 2000))
  ]);
  if (!exited && child.exitCode == null) {
    child.kill("SIGKILL");
    await once(child, "exit").catch(() => {});
  }
}
