(function () {
  var theme = "dark";
  try {
    var saved = localStorage.getItem("kxfleet:theme");
    if (saved === "light" || saved === "dark") theme = saved;
  } catch (e) { void e; /* storage indisponível: usa tema default */ }
  var root = document.documentElement;
  root.classList.toggle("dark", theme === "dark");
  root.style.colorScheme = theme;
  try {
    var tenant = localStorage.getItem("kxfleet:active-tenant");
    var raw = tenant && localStorage.getItem("kxfleet:brand:" + tenant);
    if (!raw) return;
    var brand = JSON.parse(raw);
    var primary = theme === "dark" ? (brand.primary_dark_oklch || brand.primary_oklch) : brand.primary_oklch;
    if (!primary || !/^oklch\(/.test(primary)) return;
    root.style.setProperty("--primary", primary);
    root.style.setProperty("--ring", primary);
    var foreground = theme === "dark" ? brand.foreground_dark : brand.foreground_light;
    if (!foreground) {
      var match = primary.match(/^oklch\(\s*([\d.]+)/);
      var darkText = match && Number(match[1]) > 0.62;
      foreground = darkText ? "oklch(0.17 0.02 260)" : "oklch(0.99 0 0)";
    }
    root.style.setProperty("--primary-foreground", foreground);
  } catch (e) { void e; /* branding opcional: segue sem override de marca */ }
})();
