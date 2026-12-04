/* Landing page: language toggle and string swap. Hungarian is the HTML default. */
(function () {
  function apply() {
    var t = FirmaDeskI18n.t;
    document.documentElement.lang = FirmaDeskI18n.lang();
    document.querySelectorAll("[data-i18n]").forEach(function (el) {
      el.textContent = t(el.getAttribute("data-i18n"));
    });
    document.querySelectorAll("[data-i18n-aria]").forEach(function (el) {
      el.setAttribute("aria-label", t(el.getAttribute("data-i18n-aria")));
    });
    var title = document.querySelector("title");
    if (title) title.textContent = t("landing.title");
    var desc = document.querySelector('meta[name="description"]');
    if (desc) desc.setAttribute("content", t("landing.desc"));
    document.querySelectorAll(".seg.lang [data-lang]").forEach(function (btn) {
      btn.setAttribute("aria-pressed", btn.getAttribute("data-lang") === FirmaDeskI18n.lang() ? "true" : "false");
    });
  }

  document.addEventListener("click", function (event) {
    var btn = event.target.closest(".seg.lang [data-lang]");
    if (!btn) return;
    FirmaDeskI18n.set(btn.getAttribute("data-lang"));
    apply();
  });

  document.addEventListener("DOMContentLoaded", function () {
    FirmaDeskI18n.init();
    apply();
  });
})();
