import assert from "node:assert/strict";
import { pbkdf2Sync, randomBytes } from "node:crypto";
import test from "node:test";
import { verifyAccessPassword } from "../supabase/functions/_shared/password.ts";
import {
  issuePortfolioSession,
  verifyPortfolioSession,
} from "../supabase/functions/_shared/session.ts";

test("访问密码只与加盐哈希匹配", async () => {
  const salt = randomBytes(16);
  const hash = pbkdf2Sync("correct-password", salt, 210_000, 32, "sha256");
  const encoded =
    `pbkdf2_sha256$210000$${salt.toString("base64")}$${hash.toString("base64")}`;
  assert.equal(await verifyAccessPassword("correct-password", encoded), true);
  assert.equal(await verifyAccessPassword("wrong-password", encoded), false);
});

test("持仓会话可验证、拒绝篡改并会过期", async () => {
  const secret = randomBytes(32).toString("hex");
  const token = await issuePortfolioSession(secret);
  assert.equal(await verifyPortfolioSession(token, secret), true);
  assert.equal(await verifyPortfolioSession(`${token}x`, secret), false);
  assert.equal(await verifyPortfolioSession(token, `${secret}x`), false);
  const expired = await issuePortfolioSession(secret, -1);
  assert.equal(await verifyPortfolioSession(expired, secret), false);
});
