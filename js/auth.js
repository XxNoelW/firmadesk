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

  // ---- EDUW Account: one login for every EDUW site ----
  var EDUW_BASE = "https://eduw.knoel99-morcik.workers.dev";
  var EDUW_KEY = "firmadesk.eduw.pending";

  function b64url(bytes) {
    var bin = "";
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  // Sends the browser to the EDUW Account page; it comes back with ?code&state.
  function eduwStart() {
    var verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
    var state = b64url(crypto.getRandomValues(new Uint8Array(32)));
    var redirectUri = location.origin + location.pathname;
    return crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)).then(function (hash) {
      sessionStorage.setItem(EDUW_KEY, JSON.stringify({ verifier: verifier, state: state, redirectUri: redirectUri }));
      var q = new URLSearchParams({
        client_id: "firmadesk",
        redirect_uri: redirectUri,
        state: state,
        code_challenge: b64url(new Uint8Array(hash)),
        code_challenge_method: "S256",
      });
      location.assign(EDUW_BASE + "/oauth/authorize?" + q.toString());
    });
  }

  // Just back from EDUW? Returns the body for POST /api/eduw-login,
  // "bad" if the return looks forged, or null when there is nothing to do.
  function eduwReturn() {
    var params = new URLSearchParams(location.search);
    var code = params.get("code");
    var st = params.get("state");
    if (!code || !st) return null;
    history.replaceState(null, "", location.pathname + location.hash);
    var pending = null;
    try { pending = JSON.parse(sessionStorage.getItem(EDUW_KEY) || "null"); } catch (err) { pending = null; }
    sessionStorage.removeItem(EDUW_KEY);
    if (!pending || pending.state !== st) return "bad";
    return { code: code, code_verifier: pending.verifier, redirect_uri: pending.redirectUri };
  }

  return { KEY: KEY, PROD_API: PROD_API, EDUW_BASE: EDUW_BASE, apiBase: apiBase, load: load, save: save, clear: clear, eduwStart: eduwStart, eduwReturn: eduwReturn };
});
