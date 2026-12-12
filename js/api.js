/* ==========================================================================
   Furnora — API client
   Thin fetch wrapper for the JSON API. Sends the session cookie, parses
   errors into ApiError(status, code, message, fields).
   ========================================================================== */

class ApiError extends Error {
  constructor(status, code, message, fields) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields || {};
  }
}

const Api = (() => {
  async function request(method, path, body) {
    let response;
    try {
      response = await fetch(`/api${path}`, {
        method,
        credentials: "same-origin",
        // FormData (file uploads) sets its own multipart Content-Type; everything else is JSON.
        headers: body === undefined || body instanceof FormData ? undefined : { "Content-Type": "application/json" },
        body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
      });
    } catch (error) {
      throw new ApiError(0, "NETWORK", "We couldn't reach the server. Check your connection and try again.");
    }

    let data = null;
    try {
      data = await response.json();
    } catch (error) {
      /* empty or non-JSON body */
    }
    if (!response.ok) {
      const err = (data && data.error) || {};
      throw new ApiError(response.status, err.code || "ERROR", err.message || "Something went wrong. Please try again.", err.fields);
    }
    return data;
  }

  return {
    get: (path) => request("GET", path),
    post: (path, body) => request("POST", path, body ?? {}),
    upload: (path, file) => {
      const form = new FormData();
      form.append("file", file);
      return request("POST", path, form);
    },
    put: (path, body) => request("PUT", path, body ?? {}),
    patch: (path, body) => request("PATCH", path, body ?? {}),
    delete: (path) => request("DELETE", path),
  };
})();
