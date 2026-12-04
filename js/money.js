/* HUF formatting for later ledger screens. Phase 1 does not render money figures. */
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

  return { formatAmount: formatAmount };
});
