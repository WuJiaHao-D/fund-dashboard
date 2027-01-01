# Fund Watch

Fund Watch 是部署在 GitHub Pages 的 React 静态前端，全部运行时后端由 Supabase 提供：

```text
浏览器
  └─ GitHub Pages：React + Vite 静态资源
       ├─ portfolio-session：单一访问密码验证与短时会话
       ├─ 其他 Edge Functions：行情、担保比例、持仓接口
       ├─ Supabase Postgres + RPC：持仓与行情数据
       └─ Supabase pg_cron：每日数据同步
```

项目不再包含 Next.js 页面、API 路由或服务端渲染。GitHub Pages 只托管文件，访问密码哈希、会话签名密钥、持仓 Token 和第三方接口逻辑都留在 Supabase。网站不使用 Supabase Auth，也不需要创建用户或邮箱。

## 数据安全

- `008_password_access_rate_limit.sql` 只新增私有登录尝试表与限流函数，不读取或改写持仓表。
- 持仓仍保存在 `public.portfolio_holdings`，价格历史仍在 `private.portfolio_prices`。
- `portfolio_api` RPC、`private.portfolio_access` 和原有每日同步任务继续使用。
- `portfolio-session` 验证单一访问密码，成功后签发 12 小时 HMAC 会话；`portfolio` 验证会话后再使用仅存在于 Supabase Secrets 的 `PORTFOLIO_ACCESS_TOKEN` 调用原 RPC。
- 同一来源连续失败 5 次，或全局 15 分钟内失败 30 次，会触发 15 分钟锁定。访问密码哈希使用 PBKDF2-SHA256 和随机盐保存。
- 不要在 GitHub Actions、`.env.local` 或任何 `VITE_*` 变量中保存服务端 Token、service role key 或数据库密码。

## 本地开发

要求 Node.js 22 或更高版本、pnpm 11。

```bash
pnpm install
pnpm dev
```

开发地址是 `http://127.0.0.1:5173`。

`.env.local` 支持以下公开配置：

```dotenv
VITE_SUPABASE_URL=https://your-project.supabase.co
# 可选，默认使用 ${VITE_SUPABASE_URL}/functions/v1
VITE_SUPABASE_FUNCTIONS_URL=https://your-project.supabase.co/functions/v1
```

为兼容迁移前的本地环境，Vite 仍会读取已有的 `NEXT_PUBLIC_SUPABASE_URL`。GitHub Actions 使用新的 `VITE_*` 变量。

常用检查：

```bash
pnpm lint
pnpm test
pnpm build
```

`pnpm build` 输出到 `dist/`，同时生成 GitHub Pages 使用的 `404.html` 与 `.nojekyll`。

## Supabase 后端部署

当前仓库已有数据库迁移，不要重新执行或重建现有业务表。已经使用 001 至 007 的项目只需应用新增的 `supabase/migrations/008_password_access_rate_limit.sql`。只有全新项目才按顺序应用 001 至 008。

### 1. 生成访问密码哈希

在本地终端临时设置要使用的访问密码并运行：

```bash
PORTFOLIO_ACCESS_PASSWORD='在本地输入访问密码' node scripts/set-access-password.mjs
```

脚本只会把随机盐、PBKDF2 哈希和随机会话密钥写入被 Git 忽略的 `supabase/functions/.env`，不会把明文密码写入项目文件。重复运行会更新密码哈希并保留已有会话密钥。

### 2. 配置 Edge Function Secrets

复制 `supabase/functions/.env.example` 为本地被忽略的 `supabase/functions/.env`，填写：

```dotenv
PORTFOLIO_ACCESS_TOKEN=使用现有的持仓访问 Token
PORTFOLIO_ACCESS_PASSWORD_HASH=由上面的脚本生成
PORTFOLIO_SESSION_SECRET=由脚本生成的随机值
PORTFOLIO_RATE_LIMIT_SECRET=由脚本生成的随机值
ALLOWED_ORIGINS=https://your-name.github.io,http://127.0.0.1:5173
```

`ALLOWED_ORIGINS` 支持逗号分隔多个值，不带仓库路径和末尾斜杠。未配置会话密钥或密码哈希时，持仓函数会拒绝所有访问。

登录 Supabase CLI 并上传密钥：

```bash
pnpm dlx supabase login
pnpm dlx supabase link --project-ref your-project-ref
pnpm dlx supabase secrets set --env-file supabase/functions/.env
```

项目已配置的 ref 位于 `supabase/config.toml`。如果部署到另一个项目，请同步修改该文件。

### 3. 部署函数

```bash
pnpm dlx supabase functions deploy quotes
pnpm dlx supabase functions deploy maintenance-margin
pnpm dlx supabase functions deploy portfolio
pnpm dlx supabase functions deploy portfolio-session
```

四个函数都在代码内处理 CORS，并在 `supabase/config.toml` 中关闭网关 JWT 强制校验：

- `quotes` 与 `maintenance-margin` 是公开只读接口；
- `portfolio-session` 验证访问密码、记录失败次数并签发短时令牌；
- `portfolio` 验证短时令牌和允许的 Origin。

### 4. 定时任务

已有 `pg_cron` 任务继续在 Supabase 中运行，不依赖 GitHub Actions、个人电脑或 Codex：

- `fund-dashboard-daily-margin`
- `fund-dashboard-daily-portfolio`

迁移没有修改或重建这两个任务。可继续使用原迁移文档中的 SQL 查看 `cron.job` 与 `cron.job_run_details`。

## 部署到 GitHub Pages

1. 将项目推送到 GitHub，默认分支使用 `main`。
2. 在仓库 Settings → Pages 中将 Source 设为 GitHub Actions。
3. 添加 Actions secrets：

   ```text
   VITE_SUPABASE_URL
   VITE_SUPABASE_FUNCTIONS_URL（可选）
   ```

4. 推送到 `main` 后，`.github/workflows/deploy-pages.yml` 会安装依赖、构建静态文件并发布。

项目页会自动使用 `/仓库名/` 作为基础路径；`<用户名>.github.io` 仓库自动使用 `/`。绑定自定义域名时，可以创建仓库变量 `VITE_BASE_PATH=/`。

## 数据来源

维持担保比例和基金净值来自东方财富公开接口，持仓数据保存在 Supabase。Edge Functions 会优先读取 Supabase 中的已同步数据；没有可用记录时按原行为回退到公开行情接口。公开行情查询不会写入持仓。

基金买入计算、持仓汇总和负收益舍入规则保持不变。测试使用联网的只读净值查询，不读取或写入真实持仓。
