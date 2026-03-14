import test from "node:test";
import assert from "node:assert/strict";
import { detectSyntaxLanguage, renderSyntaxHighlightedLine } from "../public/syntax-highlight.js";

test("detects syntax language from common file names", () => {
  assert.equal(detectSyntaxLanguage("src/app.ts"), "typescript");
  assert.equal(detectSyntaxLanguage("Dockerfile"), "shell");
  assert.equal(detectSyntaxLanguage("config/settings.yaml"), "yaml");
  assert.equal(detectSyntaxLanguage("README.md"), null);
});

test("highlights javascript keywords and strings", () => {
  const result = renderSyntaxHighlightedLine("const label = \"snapreview\";", "public/app.js");
  assert.equal(result.language, "javascript");
  assert.match(result.html, /syntax-keyword/);
  assert.match(result.html, /syntax-string/);
});

test("highlights json attributes and literals", () => {
  const result = renderSyntaxHighlightedLine("\"enabled\": true", "values.json");
  assert.equal(result.language, "json");
  assert.match(result.html, /syntax-attr/);
  assert.match(result.html, /syntax-literal/);
});

test("escapes html when language is unknown", () => {
  const result = renderSyntaxHighlightedLine("<unsafe>", "README");
  assert.equal(result.language, null);
  assert.equal(result.html, "&lt;unsafe&gt;");
});
