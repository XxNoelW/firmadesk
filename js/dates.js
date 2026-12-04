/* Europe/Budapest calendar helpers shared with later money and task screens. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.FirmaDeskDates = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function budapestParts(date) {
    var iso = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Budapest",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date || new Date());
    var bits = iso.split("-").map(Number);
    return { year: bits[0], month: bits[1], day: bits[2], iso: iso };
  }

  function monthBounds(year, month) {
    var last = new Date(Date.UTC(year, month, 0)).getUTCDate();
    var mm = pad2(month);
    return { from: year + "-" + mm + "-01", to: year + "-" + mm + "-" + pad2(last) };
  }

  function previousMonth(year, month) {
    if (month === 1) return { year: year - 1, month: 12 };
    return { year: year, month: month - 1 };
  }

  return { budapestParts: budapestParts, monthBounds: monthBounds, previousMonth: previousMonth };
});
