import { HttpError, jsonError, MESSAGES, withCommon } from "./http.ts";
import { handle } from "./routes.ts";

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    void ctx;
    const url = new URL(request.url);
    let path = url.pathname;
    if (path.length > 1) path = path.replace(/\/+$/, "");
    try {
      if (request.method === "OPTIONS") return withCommon(request, new Response(null, { status: 204 }));
      return withCommon(request, await handle(request, env, path));
    } catch (err) {
      if (err instanceof HttpError) return withCommon(request, jsonError(err));
      const message = err instanceof Error ? err.message.slice(0, 400) : "error";
      console.error(JSON.stringify({ level: "error", path, method: request.method, message }));
      return withCommon(request, jsonError(new HttpError(500, "internal_error", MESSAGES.internal_error!)));
    }
  },
};
