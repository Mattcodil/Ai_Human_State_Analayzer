"use strict";

// Loaded in <head> so the saved theme applies before the first paint.
(() => {
    const root = document.documentElement;
    let saved = null;
    try { saved = localStorage.getItem("theme"); } catch { /* storage blocked */ }
    if (saved === "light" || saved === "dark") root.dataset.theme = saved;

    document.addEventListener("DOMContentLoaded", () => {
        document.getElementById("themeToggle").addEventListener("click", () => {
            const current = root.dataset.theme
                || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
            root.dataset.theme = current === "dark" ? "light" : "dark";
            try { localStorage.setItem("theme", root.dataset.theme); } catch { /* ignore */ }
            document.dispatchEvent(new Event("themechange"));
        });
    });
})();
