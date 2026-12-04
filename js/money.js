/* HUF formatting. Whole forints, real minus sign, Ft or HUF. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.FirmaDeskMoney = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  function formatAmount(amount, lang) {
    var n = Number(amount);
    var sign = n < 0 ? "\u2212" : "";
    var formatted = new Intl.NumberFormat("hu-HU", { maximumFractionDigits: 0 }).format(Math.abs(Math.trunc(n)));
    var unit = lang === "en" ? "HUF" : "Ft";
    return sign + formatted + " " + unit;
  }

  function formatSigned(amount, lang) {
    var n = Number(amount);
    if (n > 0) return "+" + formatAmount(n, lang);
    return formatAmount(n, lang);
  }

  return { formatAmount: formatAmount, formatSigned: formatSigned };
});
