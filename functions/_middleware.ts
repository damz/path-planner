const LEGACY_HOST = "path-planner.pages.dev";
const CANONICAL_ORIGIN = "https://pathplanner.lebitbot.com";

interface MiddlewareContext {
  request: Request;
  next: () => Promise<Response>;
}

export function onRequest(context: MiddlewareContext): Promise<Response> {
  const url = new URL(context.request.url);
  if (url.hostname === LEGACY_HOST) {
    return Promise.resolve(
      Response.redirect(CANONICAL_ORIGIN + url.pathname + url.search, 301),
    );
  }
  return context.next();
}
