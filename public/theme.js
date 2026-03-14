(function () {
  const storageKey = "snapreview-theme";
  const root = document.documentElement;
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)");

  function applyTheme(theme) {
    root.dataset.theme = theme;

    const button = document.querySelector("[data-theme-toggle]");
    const icon = button?.querySelector("[data-theme-toggle-icon]");
    if (button) {
      const nextLabel = theme === "dark" ? "Switch to light mode" : "Switch to dark mode";
      button.setAttribute("aria-label", nextLabel);
      button.setAttribute("title", nextLabel);
    }
    if (icon) {
      icon.textContent = theme === "dark" ? "☀" : "☾";
    }
  }

  function currentTheme() {
    return localStorage.getItem(storageKey) || (prefersDark.matches ? "dark" : "light");
  }

  applyTheme(currentTheme());

  window.addEventListener("DOMContentLoaded", () => {
    const button = document.querySelector("[data-theme-toggle]");
    button?.addEventListener("click", () => {
      const nextTheme = root.dataset.theme === "dark" ? "light" : "dark";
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
