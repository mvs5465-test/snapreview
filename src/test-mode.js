function parseBoolean(value, fallback = false) {
  if (value == null || value === "") {
    return fallback;
  }

  return ["1", "true", "yes", "on"].includes(String(value).trim().toLowerCase());
}

const enabled = parseBoolean(process.env.SNAPREVIEW_TEST_MODE, false);
const mode = enabled ? String(process.env.SNAPREVIEW_TEST_MODE_KIND || "fixture").trim().toLowerCase() : "off";

if (enabled && process.env.NODE_ENV === "production") {
  throw new Error("SNAPREVIEW_TEST_MODE must not be enabled in production.");
}

export const testMode = {
  enabled,
  mode,
  isFixture: enabled && mode === "fixture",
  isLive: enabled && mode === "live",
  blockWrites: enabled && parseBoolean(process.env.SNAPREVIEW_TEST_BLOCK_WRITES, true),
  githubToken: process.env.SNAPREVIEW_TEST_GITHUB_TOKEN || "",
  viewer: {
    login: process.env.SNAPREVIEW_TEST_VIEWER_LOGIN || "snapreview-test",
    avatarUrl: "",
    profileUrl: process.env.SNAPREVIEW_TEST_VIEWER_PROFILE_URL || "#"
  }
};

export function isFixtureModeEnabled() {
  return testMode.isFixture;
}
