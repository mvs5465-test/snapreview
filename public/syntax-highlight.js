function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

const WORD_BOUNDARY = "\\b";
const NUMBER_PATTERN = `${WORD_BOUNDARY}(?:0x[\\da-fA-F]+|\\d+(?:\\.\\d+)?(?:e[+-]?\\d+)?)${WORD_BOUNDARY}`;

function compileWordPattern(words) {
  return new RegExp(`${WORD_BOUNDARY}(?:${words.join("|")})${WORD_BOUNDARY}`, "y");
}

const GRAMMARS = {
  javascript: [
    { type: "comment", pattern: /\/\/.*/y },
    { type: "comment", pattern: /\/\*.*?\*\//y },
    { type: "string", pattern: /'(?:\\.|[^'\\])*'?/y },
    { type: "string", pattern: /"(?:\\.|[^"\\])*"?/y },
    { type: "string", pattern: /`(?:\\.|[^`\\])*`?/y },
    { type: "keyword", pattern: compileWordPattern(["async", "await", "break", "case", "catch", "class", "const", "continue", "debugger", "default", "delete", "do", "else", "export", "extends", "finally", "for", "from", "function", "if", "import", "in", "instanceof", "let", "new", "of", "return", "static", "switch", "throw", "try", "typeof", "var", "void", "while", "with", "yield"]) },
    { type: "type", pattern: compileWordPattern(["Array", "Boolean", "Date", "Error", "Function", "Map", "Math", "Number", "Object", "Promise", "RegExp", "Set", "String"]) },
    { type: "literal", pattern: compileWordPattern(["false", "Infinity", "NaN", "null", "true", "undefined"]) },
    { type: "number", pattern: new RegExp(NUMBER_PATTERN, "y") }
  ],
  typescript: [
    { type: "comment", pattern: /\/\/.*/y },
    { type: "comment", pattern: /\/\*.*?\*\//y },
    { type: "string", pattern: /'(?:\\.|[^'\\])*'?/y },
    { type: "string", pattern: /"(?:\\.|[^"\\])*"?/y },
    { type: "string", pattern: /`(?:\\.|[^`\\])*`?/y },
    { type: "keyword", pattern: compileWordPattern(["abstract", "as", "async", "await", "break", "case", "catch", "class", "const", "constructor", "continue", "declare", "default", "delete", "do", "else", "enum", "export", "extends", "finally", "for", "from", "function", "if", "implements", "import", "in", "infer", "instanceof", "interface", "keyof", "let", "namespace", "new", "of", "private", "protected", "public", "readonly", "return", "satisfies", "static", "switch", "throw", "try", "type", "typeof", "using", "var", "void", "while"]) },
    { type: "type", pattern: compileWordPattern(["any", "Array", "bigint", "boolean", "Date", "never", "number", "object", "Promise", "ReadonlyArray", "Record", "string", "symbol", "unknown", "void"]) },
    { type: "literal", pattern: compileWordPattern(["false", "null", "true", "undefined"]) },
    { type: "number", pattern: new RegExp(NUMBER_PATTERN, "y") }
  ],
  json: [
    { type: "attr", pattern: /"(?:\\.|[^"\\])*"(?=\s*:)/y },
    { type: "string", pattern: /"(?:\\.|[^"\\])*"/y },
    { type: "literal", pattern: compileWordPattern(["false", "null", "true"]) },
    { type: "number", pattern: new RegExp(NUMBER_PATTERN, "y") }
  ],
  yaml: [
    { type: "comment", pattern: /#.*/y },
    { type: "meta", pattern: /---|\.{3}/y },
    { type: "attr", pattern: /[\w.-]+(?=\s*:)/y },
    { type: "string", pattern: /'(?:\\.|[^'\\])*'?/y },
    { type: "string", pattern: /"(?:\\.|[^"\\])*"?/y },
    { type: "literal", pattern: compileWordPattern(["false", "no", "null", "off", "on", "true", "yes"]) },
    { type: "number", pattern: new RegExp(NUMBER_PATTERN, "y") }
  ],
  shell: [
    { type: "comment", pattern: /#.*/y },
    { type: "string", pattern: /'(?:\\.|[^'\\])*'?/y },
    { type: "string", pattern: /"(?:\\.|[^"\\])*"?/y },
    { type: "variable", pattern: /\$(?:\{[^}]+\}|[A-Za-z_][A-Za-z0-9_]*)/y },
    { type: "keyword", pattern: compileWordPattern(["case", "do", "done", "elif", "else", "esac", "fi", "for", "function", "if", "in", "select", "then", "time", "until", "while"]) },
    { type: "literal", pattern: compileWordPattern(["false", "true"]) },
    { type: "number", pattern: new RegExp(NUMBER_PATTERN, "y") }
  ],
  python: [
    { type: "comment", pattern: /#.*/y },
    { type: "meta", pattern: /@[A-Za-z_][A-Za-z0-9_.]*/y },
    { type: "string", pattern: /'''(?:\\.|[^\\])*?'''?/y },
    { type: "string", pattern: /"""(?:\\.|[^\\])*?"""?/y },
    { type: "string", pattern: /'(?:\\.|[^'\\])*'?/y },
    { type: "string", pattern: /"(?:\\.|[^"\\])*"?/y },
    { type: "keyword", pattern: compileWordPattern(["and", "as", "assert", "async", "await", "break", "case", "class", "continue", "def", "del", "elif", "else", "except", "finally", "for", "from", "global", "if", "import", "in", "is", "lambda", "match", "nonlocal", "not", "or", "pass", "raise", "return", "try", "while", "with", "yield"]) },
    { type: "literal", pattern: compileWordPattern(["False", "None", "True"]) },
    { type: "number", pattern: new RegExp(NUMBER_PATTERN, "y") }
  ],
  ruby: [
    { type: "comment", pattern: /#.*/y },
    { type: "string", pattern: /'(?:\\.|[^'\\])*'?/y },
    { type: "string", pattern: /"(?:\\.|[^"\\])*"?/y },
    { type: "symbol", pattern: /:[A-Za-z_][A-Za-z0-9_]*[!?=]?/y },
    { type: "keyword", pattern: compileWordPattern(["BEGIN", "END", "alias", "begin", "break", "case", "class", "def", "defined?", "do", "else", "elsif", "end", "ensure", "for", "if", "in", "module", "next", "redo", "rescue", "retry", "return", "self", "super", "then", "undef", "unless", "until", "when", "while", "yield"]) },
    { type: "literal", pattern: compileWordPattern(["false", "nil", "true"]) },
    { type: "number", pattern: new RegExp(NUMBER_PATTERN, "y") }
  ],
  go: [
    { type: "comment", pattern: /\/\/.*/y },
    { type: "comment", pattern: /\/\*.*?\*\//y },
    { type: "string", pattern: /`(?:\\.|[^`\\])*`?/y },
    { type: "string", pattern: /'(?:\\.|[^'\\])*'?/y },
    { type: "string", pattern: /"(?:\\.|[^"\\])*"?/y },
    { type: "keyword", pattern: compileWordPattern(["break", "case", "chan", "const", "continue", "default", "defer", "else", "fallthrough", "for", "func", "go", "goto", "if", "import", "interface", "map", "package", "range", "return", "select", "struct", "switch", "type", "var"]) },
    { type: "type", pattern: compileWordPattern(["any", "bool", "byte", "complex128", "complex64", "error", "float32", "float64", "int", "int16", "int32", "int64", "int8", "rune", "string", "uint", "uint16", "uint32", "uint64", "uint8", "uintptr"]) },
    { type: "literal", pattern: compileWordPattern(["false", "iota", "nil", "true"]) },
    { type: "number", pattern: new RegExp(NUMBER_PATTERN, "y") }
  ],
  rust: [
    { type: "comment", pattern: /\/\/.*/y },
    { type: "comment", pattern: /\/\*.*?\*\//y },
    { type: "meta", pattern: /#\[[^\]]+\]/y },
    { type: "string", pattern: /'(?:\\.|[^'\\])*'?/y },
    { type: "string", pattern: /"(?:\\.|[^"\\])*"?/y },
    { type: "keyword", pattern: compileWordPattern(["as", "async", "await", "break", "const", "continue", "crate", "dyn", "else", "enum", "extern", "fn", "for", "if", "impl", "in", "let", "loop", "match", "mod", "move", "mut", "pub", "ref", "return", "self", "static", "struct", "trait", "type", "unsafe", "use", "where", "while"]) },
    { type: "type", pattern: compileWordPattern(["Self", "String", "Vec", "bool", "char", "f32", "f64", "i128", "i16", "i32", "i64", "i8", "isize", "str", "u128", "u16", "u32", "u64", "u8", "usize"]) },
    { type: "literal", pattern: compileWordPattern(["false", "None", "Some", "true"]) },
    { type: "number", pattern: new RegExp(NUMBER_PATTERN, "y") }
  ],
  java: [
    { type: "comment", pattern: /\/\/.*/y },
    { type: "comment", pattern: /\/\*.*?\*\//y },
    { type: "meta", pattern: /@[A-Za-z_][A-Za-z0-9_.]*/y },
    { type: "string", pattern: /'(?:\\.|[^'\\])*'?/y },
    { type: "string", pattern: /"(?:\\.|[^"\\])*"?/y },
    { type: "keyword", pattern: compileWordPattern(["abstract", "break", "case", "catch", "class", "const", "continue", "default", "do", "else", "enum", "extends", "final", "finally", "for", "if", "implements", "import", "instanceof", "interface", "native", "new", "package", "private", "protected", "public", "return", "static", "strictfp", "super", "switch", "synchronized", "this", "throw", "throws", "transient", "try", "volatile", "while"]) },
    { type: "type", pattern: compileWordPattern(["boolean", "byte", "char", "double", "float", "int", "Integer", "List", "long", "Map", "Object", "Optional", "Set", "short", "String", "void"]) },
    { type: "literal", pattern: compileWordPattern(["false", "null", "true"]) },
    { type: "number", pattern: new RegExp(NUMBER_PATTERN, "y") }
  ],
  kotlin: [
    { type: "comment", pattern: /\/\/.*/y },
    { type: "comment", pattern: /\/\*.*?\*\//y },
    { type: "meta", pattern: /@[A-Za-z_][A-Za-z0-9_.]*/y },
    { type: "string", pattern: /"""(?:\\.|[^\\])*?"""?/y },
    { type: "string", pattern: /"(?:\\.|[^"\\])*"?/y },
    { type: "keyword", pattern: compileWordPattern(["abstract", "annotation", "as", "break", "by", "catch", "class", "companion", "const", "constructor", "continue", "data", "do", "else", "enum", "external", "finally", "for", "fun", "if", "import", "in", "inline", "interface", "internal", "is", "lateinit", "noinline", "object", "open", "operator", "override", "package", "private", "protected", "public", "reified", "return", "sealed", "suspend", "tailrec", "this", "throw", "try", "typealias", "val", "var", "when", "while"]) },
    { type: "type", pattern: compileWordPattern(["Any", "Boolean", "Double", "Float", "Int", "List", "Long", "Map", "Nothing", "Set", "String", "Unit"]) },
    { type: "literal", pattern: compileWordPattern(["false", "null", "true"]) },
    { type: "number", pattern: new RegExp(NUMBER_PATTERN, "y") }
  ],
  css: [
    { type: "comment", pattern: /\/\*.*?\*\//y },
    { type: "meta", pattern: /@[A-Za-z-]+/y },
    { type: "selector", pattern: /[#.:]?[A-Za-z_-][A-Za-z0-9_-]*/y },
    { type: "string", pattern: /'(?:\\.|[^'\\])*'?/y },
    { type: "string", pattern: /"(?:\\.|[^"\\])*"?/y },
    { type: "number", pattern: /#[0-9a-fA-F]{3,8}\b/y },
    { type: "number", pattern: new RegExp(NUMBER_PATTERN, "y") }
  ],
  markup: [
    { type: "comment", pattern: /<!--.*?-->/y },
    { type: "tag", pattern: /<\/?[A-Za-z][^>]*>?/y },
    { type: "string", pattern: /"(?:\\.|[^"\\])*"?/y },
    { type: "string", pattern: /'(?:\\.|[^'\\])*'?/y }
  ]
};

function detectLanguageFromExtension(extension) {
  switch (extension) {
    case "cjs":
    case "js":
    case "jsx":
    case "mjs":
      return "javascript";
    case "cts":
    case "mts":
    case "ts":
    case "tsx":
      return "typescript";
    case "json":
      return "json";
    case "yaml":
    case "yml":
      return "yaml";
    case "bash":
    case "env":
    case "sh":
    case "zsh":
      return "shell";
    case "py":
      return "python";
    case "rb":
      return "ruby";
    case "go":
      return "go";
    case "rs":
      return "rust";
    case "java":
      return "java";
    case "kt":
    case "kts":
      return "kotlin";
    case "css":
    case "less":
    case "scss":
      return "css";
    case "htm":
    case "html":
    case "svg":
    case "xml":
      return "markup";
    default:
      return null;
  }
}

export function detectSyntaxLanguage(filename) {
  const normalized = String(filename || "").split("/").pop() || "";
  const lowered = normalized.toLowerCase();

  if (lowered === "dockerfile" || lowered === ".bashrc" || lowered === ".zshrc") {
    return "shell";
  }

  if (lowered === "makefile") {
    return "shell";
  }

  const extension = lowered.includes(".") ? lowered.split(".").pop() : "";
  return detectLanguageFromExtension(extension);
}

function renderWithRules(code, rules) {
  let index = 0;
  let output = "";

  while (index < code.length) {
    let matched = false;

    for (const rule of rules) {
      rule.pattern.lastIndex = index;
      const match = rule.pattern.exec(code);
      if (!match || match.index !== index || !match[0]) {
        continue;
      }

      output += `<span class="syntax-${rule.type}">${escapeHtml(match[0])}</span>`;
      index += match[0].length;
      matched = true;
      break;
    }

    if (!matched) {
      output += escapeHtml(code[index]);
      index += 1;
    }
  }

  return output;
}

export function renderSyntaxHighlightedLine(code, filename) {
  const text = String(code || "");
  const language = detectSyntaxLanguage(filename);
  if (!language) {
    return {
      language: null,
      html: escapeHtml(text)
    };
  }

  return {
    language,
    html: renderWithRules(text, GRAMMARS[language] || [])
  };
}
