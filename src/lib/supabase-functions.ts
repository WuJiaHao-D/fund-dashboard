import { getPortfolioToken } from "./portfolio-session";
import { functionsUrl } from "./supabase";

export class FunctionError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

type FunctionOptions = RequestInit & { requireAuth?: boolean };

export async function callFunction<T>(
  path: string,
  { requireAuth = false, headers, ...init }: FunctionOptions = {},
): Promise<T> {
  const requestHeaders = new Headers(headers);
  if (init.body && !requestHeaders.has("Content-Type")) {
    requestHeaders.set("Content-Type", "application/json");
  }

  if (requireAuth) {
    const token = getPortfolioToken();
    if (!token) throw new FunctionError("请先输入访问密码", 401);
    requestHeaders.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(`${functionsUrl}/${path}`, {
    ...init,
    cache: "no-store",
    headers: requestHeaders,
  });
  const payload = (await response.json().catch(() => null)) as
    | { data?: T; error?: string }
    | null;
  if (!response.ok) {
    throw new FunctionError(
      payload?.error || `Supabase 接口返回 ${response.status}`,
      response.status,
    );
  }
  if (!payload || !("data" in payload)) {
    throw new FunctionError("Supabase 接口没有返回有效数据", 502);
  }
  return payload.data as T;
}
