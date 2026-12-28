// A pretend app on 127.0.0.1 for the explorer to call with curl (W3400). It
// answers one page, breaks on one input, and records what it was asked.

/** A header that only this app sends, so a result with it came from here. */
export const SEEN = "x-host-test: seen";

export interface AppServer {
  /** What the explorer may call: "127.0.0.1:1234". */
  address: string;
  /** Every request: "GET /checkout?code=". */
  requests: string[];
  stop(): Promise<void>;
}

export function startAppServer(): AppServer {
  const requests: string[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const { pathname, searchParams, search } = new URL(request.url);
      requests.push(`${request.method} ${pathname}${search}`);
      const status = pathname !== "/checkout" ? 404 : searchParams.get("code") === "" ? 500 : 200;
      return Response.json({ page: "checkout", status }, { status, headers: { "x-host-test": "seen" } });
    },
  });
  return { address: `127.0.0.1:${server.port}`, requests, stop: () => server.stop(true) };
}
