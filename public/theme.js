(function () {
  const storageKey = "snapreview-theme";
  const root = document.documentElement;
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)");
  const themeMap = {
    light: "corporate",
    dark: "business",
    corporate: "corporate",
    business: "business"
  };

  function normalizeStoredTheme(theme) {
    return theme === "dark" || theme === "business" ? "dark" : "light";
  }

  function themeName(theme) {
    return themeMap[theme] || "corporate";
  }

  function applyTheme(theme) {
    const normalizedTheme = normalizeStoredTheme(theme);
    root.dataset.theme = themeName(normalizedTheme);

    const button = document.querySelector("[data-theme-toggle]");
    const icon = button?.querySelector("[data-theme-toggle-icon]");
    if (button) {
      const nextLabel = normalizedTheme === "dark" ? "Switch to light mode" : "Switch to dark mode";
      button.setAttribute("aria-label", nextLabel);
      button.setAttribute("title", nextLabel);
    }
    if (icon) {
      icon.textContent = normalizedTheme === "dark" ? "☀" : "☾";
    }
  }

  function currentTheme() {
    const storedTheme = localStorage.getItem(storageKey);
    if (storedTheme) {
      return normalizeStoredTheme(storedTheme);
    }
    return prefersDark.matches ? "dark" : "light";
  }

  applyTheme(currentTheme());

  window.addEventListener("DOMContentLoaded", () => {
    const button = document.querySelector("[data-theme-toggle]");
    button?.addEventListener("click", () => {
      const nextTheme = root.dataset.theme === "business" ? "light" : "dark";
      localStorage.setItem(storageKey, nextTheme);
      applyTheme(nextTheme);
    });
  });

  prefersDark.addEventListener("change", (event) => {
    if (!localStorage.getItem(storageKey)) {
      applyTheme(event.matches ? "dark" : "light");
    }
  });
})();
