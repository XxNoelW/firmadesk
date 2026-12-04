/* Session storage and API origin. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.FirmaDeskAuth = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  var KEY = "firmadesk.auth.v1";
  var TOKEN = /^[A-Za-z0-9_-]{20,200}$/;

  // ------------------------------------------------------------------
  // PROD_API — production Worker origin.
  // Change this ONE line if the first `wrangler deploy` prints a different host.
  // ------------------------------------------------------------------
  var PROD_API = "https://firmadesk-api.knoel99-morcik.workers.dev";

  function apiBase() {
    var host = location.hostname;
    if (host === "localhost" || host === "127.0.0.1") return "http://127.0.0.1:8787";
    return PROD_API;
  }

  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return null;
      var data = JSON.parse(raw);
      if (!data || typeof data.token !== "string" || !TOKEN.test(data.token)) return null;
      return data;
    } catch (err) {
      return null;
    }
  }

  function save(data) {
    localStorage.setItem(
      KEY,
      JSON.stringify({
        token: data.token,
        email: data.email,
        display_name: data.display_name,
        language: data.language || "hu",
      }),
    );
  }

  function clear() {
    localStorage.removeItem(KEY);
  }

  return { KEY: KEY, PROD_API: PROD_API, apiBase: apiBase, load: load, save: save, clear: clear };
});
