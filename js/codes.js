/* Join-code helpers. Keep the alphabet and separator rules in sync with firmadesk-api/src/join-code.ts. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.FirmaDeskCodes = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  var ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  var SEPARATORS = /[\s\-_\u2010-\u2015\u2212./:]+/g;

  function normalize(input) {
    if (typeof input !== "string") return null;
    var cleaned = input.toUpperCase().replace(SEPARATORS, "");
    if (cleaned.length !== 8) return null;
    for (var i = 0; i < cleaned.length; i++) {
      if (ALPHABET.indexOf(cleaned.charAt(i)) === -1) return null;
    }
    return cleaned;
  }

  function hyphenate(code) {
    return code.slice(0, 4) + "-" + code.slice(4);
  }

  return { ALPHABET: ALPHABET, normalize: normalize, hyphenate: hyphenate };
});
