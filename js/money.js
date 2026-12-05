/* USD formatting. Whole dollars, real minus sign: $1,250 and \u2212$800. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.FirmaDeskMoney = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  function formatAmount(amount) {
    var n = Number(amount);
    var sign = n < 0 ? "\u2212" : "";
    var formatted = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(Math.abs(Math.trunc(n)));
    return sign + "$" + formatted;
  }

  function formatSigned(amount) {
    var n = Number(amount);
    if (n > 0) return "+" + formatAmount(n);
    return formatAmount(n);
  }

  return { formatAmount: formatAmount, formatSigned: formatSigned };
});
