const LOCAL_ORIGINS = ["http://127.0.0.1:5173", "http://localhost:5173"];

function jsonResponse(
  body: unknown,
  status: number,
  headers: HeadersInit,
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "private, no-store",
      ...headers,
    },
  });
}

export function publicJson(_request: Request, body: unknown, status = 200) {
  return jsonResponse(body, status, {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, content-type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  });
}

export function publicPreflight(request: Request) {
  if (request.method !== "OPTIONS") return null;
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "authorization, content-type",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    },
  });
}

function allowedOrigins() {
  const configured =
    Deno.env.get("ALLOWED_ORIGINS") ??
    LOCAL_ORIGINS.join(",");
  return new Set(
    configured
      .split(",")
      .map((origin) => origin.trim().replace(/\/$/, ""))
      .filter(Boolean),
  );
}

function requestOrigin(request: Request) {
  return request.headers.get("Origin")?.replace(/\/$/, "") ?? "";
}

export function privateCorsHeaders(request: Request) {
  const origin = requestOrigin(request);
  if (origin && !allowedOrigins().has(origin)) return null;
  return {
    "Access-Control-Allow-Origin": origin || "null",
    "Access-Control-Allow-Headers": "authorization, content-type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    Vary: "Origin",
  };
}

export function privateJson(request: Request, body: unknown, status = 200) {
  const headers = privateCorsHeaders(request);
  if (!headers) {
    return jsonResponse({ error: "请求来源不允许访问持仓" }, 403, {
      Vary: "Origin",
    });
  }
  return jsonResponse(body, status, headers);
}

export function privatePreflight(request: Request) {
  if (request.method !== "OPTIONS") return null;
  const headers = privateCorsHeaders(request);
  if (!headers) {
    return jsonResponse({ error: "请求来源不允许访问持仓" }, 403, {
      Vary: "Origin",
    });
  }
  return new Response(null, { status: 204, headers });
}
