import {
  privateJson,
  privatePreflight,
} from "../_shared/cors.ts";
import {
  calculatePurchase,
  hasClientSuppliedPricingFields,
  PurchaseError,
  type PurchaseInput,
} from "../_shared/fund-purchase.ts";
import { FundNotFoundError } from "../_shared/eastmoney-quotes.ts";
import {
  publicSupabaseClient,
  requiredEnv,
} from "../_shared/supabase.ts";
import { verifyPortfolioSession } from "../_shared/session.ts";

const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (request) => {
  const preflight = privatePreflight(request);
  if (preflight) return preflight;
  if (request.method !== "GET" && request.method !== "POST") {
    return privateJson(request, { error: "仅支持 GET 和 POST 请求" }, 405);
  }

  try {
    const authorization = request.headers.get("Authorization");
    const sessionToken = authorization?.startsWith("Bearer ")
      ? authorization.slice(7)
      : "";
    if (
      !sessionToken ||
      !await verifyPortfolioSession(
        sessionToken,
        requiredEnv("PORTFOLIO_SESSION_SECRET"),
      )
    ) {
      return privateJson(
        request,
        { error: "访问密码验证已失效，请重新输入" },
        401,
      );
    }

    const accessToken = requiredEnv("PORTFOLIO_ACCESS_TOKEN");
    let operation = "list";
    let payload: Record<string, unknown> = {};

    if (request.method === "POST") {
      const contentType = request.headers.get("content-type")?.split(";")[0];
      if (contentType !== "application/json") {
        return privateJson(request, { error: "需要 JSON 数据" }, 415);
      }
      const body = await request.json().catch(() => null) as
        | Record<string, unknown>
        | null;
      if (
        body?.operation === "preview" || body?.operation === "purchase"
      ) {
        if (hasClientSuppliedPricingFields(body)) {
          return privateJson(
            request,
            {
              error:
                "仅需填写场外基金代码、买入本金和持有收益，日期和份额由系统计算",
            },
            400,
          );
        }
        if (
          body.operation === "purchase" &&
          (typeof body.id !== "string" || !uuid.test(body.id))
        ) {
          return privateJson(request, { error: "请重新核对买入信息" }, 400);
        }
        try {
          const purchase = await calculatePurchase(body as unknown as PurchaseInput);
          if (body.operation === "preview") {
            return privateJson(request, { data: purchase });
          }
          if (
            body.expectedDate !== (purchase.navDate ?? purchase.purchaseDate) ||
            body.expectedPrice !== purchase.costPrice ||
            body.expectedCutoff !== purchase.afterCutoff
          ) {
            return privateJson(
              request,
              { error: "净值或买入时段已变动，请重新预览后确认" },
              409,
            );
          }
          operation = "purchase";
          payload = { ...purchase, id: body.id };
        } catch (error) {
          if (error instanceof PurchaseError || error instanceof FundNotFoundError) {
            return privateJson(request, { error: error.message }, 422);
          }
          return privateJson(
            request,
            { error: "无法读取基金净值，请核对场外基金代码或稍后重试" },
            502,
          );
        }
      } else if (
        body?.operation === "remove" && typeof body.id === "string" &&
        uuid.test(body.id)
      ) {
        operation = "remove";
        payload = { id: body.id };
      } else {
        return privateJson(
          request,
          { error: "请填写场外基金代码、买入本金和持有收益" },
          400,
        );
      }
    }

    const db = publicSupabaseClient();
    const { data, error } = await db.rpc("portfolio_api", {
      access_token: accessToken,
      operation,
      payload,
    });
    if (error?.code === "PT409") {
      return privateJson(
        request,
        { error: "净值或买入时段已变动，请重新预览后确认" },
        409,
      );
    }
    if (error) {
      console.error("Portfolio RPC failed", error);
      return privateJson(
        request,
        { error: "持仓数据库暂不可用，请稍后重试" },
        502,
      );
    }
    return privateJson(request, { data });
  } catch (error) {
    console.error("Portfolio function failed", error);
    return privateJson(
      request,
      { error: "持仓服务暂时不可用，请稍后重试" },
      500,
    );
  }
});
