## 项目实现原则

- 默认只做方案设计和技术设计。涉及代码或功能变更时，须先取得用户对变更范围的明确确认，未经确认不得修改代码、配置、数据库或部署。用户已明确要求实施时，在已确认的范围内直接执行，无需重复询问。新增范围须另行确认。
- 所有功能都应在项目现有框架和技术栈内实现，优先复用 Next.js、Supabase 及已有的代码、配置和数据库迁移。实现必须随项目一起维护和部署。
- 定时任务等后台功能也遵循此原则。未经用户明确同意，不得依赖 Codex 自动化、个人电脑上的系统任务或额外的外部服务来实现项目功能。
- 如果现有框架无法满足需求，先向用户说明具体限制、可选方案及其影响，等用户决定后再实施替代方案。若仅缺少配置或权限，明确说明所需内容，不得擅自更换实现方式。

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
