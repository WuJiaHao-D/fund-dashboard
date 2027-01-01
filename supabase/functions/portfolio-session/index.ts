import {
  privateJson,
  privatePreflight,
} from "../_shared/cors.ts";
import { verifyAccessPassword } from "../_shared/password.ts";
import {
  identifierHash,
  issuePortfolioSession,
} from "../_shared/session.ts";
import {
  requiredEnv,
  serviceSupabaseClient,
} from "../_shared/supabase.ts";

type Reservation = {
  allowed: boolean;
  retry_after?: number;
};

function clientIdentifier(request: Request) {
  const forwarded = request.headers.get("x-forwarded-for")
    ?.split(",")[0]
    ?.trim();
  const ip = forwarded ||
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-real-ip") ||
    "unknown";
  return ip;
}

Deno.serve(async (request) => {
  const preflight = privatePreflight(request);
  if (preflight) return preflight;
  if (request.method !== "POST") {
    return privateJson(request, { error: "仅支持 POST 请求" }, 405);
  }

  try {
    if (
      request.headers.get("content-type")?.split(";")[0] !== "application/json"
    ) {
      return privateJson(request, { error: "需要 JSON 数据" }, 415);
    }
    const body = await request.json().catch(() => null) as
      | { password?: unknown }
      | null;
    if (
      typeof body?.password !== "string" ||
      body.password.length < 1 ||
      body.password.length > 256
    ) {
      return privateJson(request, { error: "请输入访问密码" }, 400);
    }

    const rateLimitSecret = requiredEnv("PORTFOLIO_RATE_LIMIT_SECRET");
    const clientHash = await identifierHash(
      clientIdentifier(request),
      rateLimitSecret,
    );
    const globalHash = await identifierHash("global", rateLimitSecret);
    const db = serviceSupabaseClient();
    const reservations = await Promise.all([
      db.rpc("portfolio_login_reserve", {
        p_key_hash: globalHash,
        p_max_attempts: 30,
      }),
      db.rpc("portfolio_login_reserve", {
        p_key_hash: clientHash,
        p_max_attempts: 5,
      }),
    ]);
    for (const reservationResult of reservations) {
      if (reservationResult.error) {
        console.error(
          "Login rate-limit service unavailable",
          reservationResult.error,
        );
        return privateJson(
          request,
          { error: "访问限制服务尚未完成部署，请稍后重试" },
          503,
        );
      }
    }
    const blocked = (reservations.map((result) => result.data) as Reservation[])
      .find((reservation) => !reservation.allowed);
    if (blocked) {
      const minutes = Math.max(
        1,
        Math.ceil((blocked.retry_after ?? 60) / 60),
      );
      return privateJson(
        request,
        { error: `密码尝试次数过多，请在 ${minutes} 分钟后再试` },
        429,
      );
    }

    const valid = await verifyAccessPassword(
      body.password,
      requiredEnv("PORTFOLIO_ACCESS_PASSWORD_HASH"),
    );
    if (!valid) {
      return privateJson(request, { error: "访问密码不正确" }, 401);
    }

    const cleared = await Promise.all([
      db.rpc("portfolio_login_success", { p_key_hash: globalHash }),
      db.rpc("portfolio_login_success", { p_key_hash: clientHash }),
    ]);
    if (cleared.some((result) => result.error)) {
      console.error(
        "Could not clear login attempts",
        cleared.map((result) => result.error).filter(Boolean),
      );
      return privateJson(
        request,
        { error: "访问限制服务暂时不可用，请稍后重试" },
        503,
      );
    }

    return privateJson(request, {
      data: {
        token: await issuePortfolioSession(
          requiredEnv("PORTFOLIO_SESSION_SECRET"),
        ),
      },
    });
  } catch (error) {
    console.error("Portfolio unlock failed", error);
    return privateJson(
      request,
      { error: "密码访问服务暂时不可用，请稍后重试" },
      503,
    );
  }
});
