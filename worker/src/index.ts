export { YjsDurableObject } from "./YjsDurableObject";

interface Env {
  YJS_ROOMS: DurableObjectNamespace;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const match = /^\/sync\/([a-f0-9-]+)$/.exec(url.pathname);
    if (!match) return new Response("Not found", { status: 404 });

    const roomId = match[1];
    const id = env.YJS_ROOMS.idFromName(roomId);
    const stub = env.YJS_ROOMS.get(id);
    return stub.fetch(request);
  },
};
