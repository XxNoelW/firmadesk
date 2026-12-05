/* JSON client. Errors carry the stable API code so the UI can translate them. */
(function (root) {
  function ApiError(status, code) {
    this.name = "ApiError";
    this.status = status;
    this.code = code || "internal_error";
  }
  ApiError.prototype = Object.create(Error.prototype);

  async function request(method, path, body) {
    var headers = {};
    var session = root.FirmaDeskAuth.load();
    if (session) headers.Authorization = "Bearer " + session.token;
    var opts = { method: method, headers: headers };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(body);
    }
    var res;
    try {
      res = await fetch(root.FirmaDeskAuth.apiBase() + path, opts);
    } catch (err) {
      throw new ApiError(0, "network");
    }
    if (res.status === 204) return null;
    var data = null;
    try {
      data = await res.json();
    } catch (err) {
      data = null;
    }
    if (!res.ok) throw new ApiError(res.status, data && data.error);
    return data;
  }

  root.FirmaDeskApi = {
    request: request,
    get: function (path) {
      return request("GET", path);
    },
    post: function (path, body) {
      return request("POST", path, body === undefined ? {} : body);
    },
    patch: function (path, body) {
      return request("PATCH", path, body);
    },
    put: function (path, body) {
      return request("PUT", path, body);
    },
    del: function (path, body) {
      return request("DELETE", path, body);
    },
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
