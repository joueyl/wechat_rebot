# 微信机器人 Monorepo

项目使用 pnpm Workspace，前后端各自管理依赖、配置和构建产物，共用根目录的 `pnpm-lock.yaml`。

后台 UI 设计与离线演示见[管理台设计交付](docs/admin-design/README.md)。

| 目录       | 技术栈                  | 开发地址                | 构建产物        |
| ---------- | ----------------------- | ----------------------- | --------------- |
| `apps/web` | Vue 3、Vite、TypeScript | `http://localhost:5173` | `apps/web/dist` |
| `apps/api` | NestJS、TypeScript      | `http://localhost:3000` | `apps/api/dist` |

## 项目结构

| 目录                                    | 职责                                                              |
| --------------------------------------- | ----------------------------------------------------------------- |
| `apps/api/src/app.*.ts`                 | Nest 根模块、原有首页接口与健康检查。                             |
| `apps/api/src/wx`                       | Nest 的 wx 配置和 `WxService`，供业务模块注入使用。               |
| `apps/api/src/web-ui`、`apps/api/views` | 生产页面路由、渲染配置和 EJS 模板。                               |
| `apps/api/test`                         | HTTP 端到端测试；单元测试 `*.spec.ts` 跟随 `src` 内对应源码。     |
| `apps/web/src/features`                 | 按功能组织 Vue 页面代码。                                         |
| `apps/web/src/api`                      | 统一封装 HTTP 请求，按业务目录维护接口（如 `admin`、`system`）。    |
| `packages/wx`                           | 独立的 wx 进程管理、HTTP 客户端、daemon 配置和测试，不依赖 Nest。 |

后端按 [Nest 标准项目结构](https://docs.nestjs.com/first-steps)组织：功能模块直接放在 `apps/api/src/<功能名>/`，不再套一层 `modules`。根模块统一为 `AppModule`，生产模式只额外加载 `WebUiModule`。不依赖 Nest、能够独立复用的适配代码放进 `packages`。

### 生成 Nest 功能模块

在仓库根目录用 `pnpm nest`，它会在 `apps/api` 内调用项目安装的 Nest CLI：

```sh
pnpm nest g resource users --type rest --crud --dry-run
pnpm nest g resource users --type rest --crud
```

生成目录为 `apps/api/src/users/`，CLI 会更新 `apps/api/src/app.module.ts`。如果只需要模块和服务，可以先执行 `pnpm nest g module users`，再执行 `pnpm nest g service users`；不要再加 `modules/` 前缀。

## 本地开发

需要 Node.js 24.16+（项目内的 `wx` CLI 要求）以及 pnpm 9.1.0。在仓库根目录执行：

```sh
pnpm install
pnpm dev
```

打开 `http://localhost:5173` 进入管理员登录页。开发时 Vite 把 `/api` 请求转发给 Nest；原有后端 `GET /` 和 `GET /api/health` 保持不变。

也可以分别运行 `pnpm dev:web` 和 `pnpm dev:api`；通过 `pnpm --filter @wechat-bot/web` 或 `pnpm --filter @wechat-bot/api` 选择子项目。

## 环境变量

默认配置可以直接启动。需要修改时，分别将 `apps/api/.env.example` 和 `apps/web/.env.example` 复制到同目录的 `.env`；不要在仓库根目录混放配置。真实 `.env` 和 `.env.*` 不提交，只提交不含秘密的 `.env.example`。

| 配置文件        | 支持的变量                                                                    |
| --------------- | ----------------------------------------------------------------------------- |
| `apps/api/.env` | `PORT`、`ADMIN_PASSWORD`、`WORKSPACE_DB_PATH`、`WX_AUTO_START`、`WX_PORT`、`AGENT_WECHAT_DATA_DIR`、`WX_API_TOKEN`。 |
| `apps/web/.env` | `API_PROXY_TARGET`，仅供 Vite 开发代理，默认 `http://127.0.0.1:3000`。        |

- 系统环境变量优先于文件。Nest 启动时拒绝后端文件中的未知变量，以及无效端口或开关；自动启动 wx 时两个服务的端口不能相同。测试不会读取本机的后端 `.env`。
- 更改 Nest 的 `PORT` 时，同步更新前端开发代理的目标。Vite 不将自定义环境变量注入浏览器；`WX_API_TOKEN` 只在后端配置。修改文件后重启对应服务。

## 管理员登录

在 `apps/api/.env` 或 Nest 进程环境中自行设置强随机密码 `ADMIN_PASSWORD`，重启 Nest 后用固定账号 `admin` 登录。不设密码时登录返回 `503`，没有默认密码。不要将此变量放到前端配置。

| 接口 | 用途 |
| --- | --- |
| `POST /api/admin/login` | 接收 JSON `{ username, password }`，验证成功后返回管理员账号并通过 HttpOnly、SameSite=Strict Cookie 设置会话；凭据错误返回 `401`，短时间内失败过多返回 `429`。 |
| `GET /api/admin/session` | 返回当前管理员账号；无会话或过期返回 `401`。 |
| `DELETE /api/admin/session` | 作废当前会话并清除 Cookie，返回 `204`。 |

仅供本机管理台使用，写请求要求同源 `Origin`。会话保存在 Nest 进程内，最长 8 小时，重启服务后失效。现有微信扫码接口仍采用其原有的本机访问限制，不依赖管理员会话。

## 在项目里运行 wx

根目录依赖中已包含 `@agent-wechat/cli`，不需要全局安装。在仓库根目录执行：

```sh
pnpm wx version
pnpm wx --help
```

也可以用 `pnpm exec wx --json version` 直接运行本地命令。安装依赖时，CLI 会通过安装脚本下载并校验当前平台的原生二进制；如果禁用了安装脚本，可用 `pnpm exec wx-native-install` 补装。

Nest 在开发和生产模式下都会启动 `wx serve`，默认仅监听本机 `127.0.0.1:6174`。wx 随 Nest 退出而停止；如果 wx 启动失败，Nest 会记录错误并继续提供后端 API。自动启动只拉起服务，不执行扫码登录或发消息命令。

| 环境变量                | 用途                                                                                                               |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `WX_AUTO_START=0`       | 只启动 Nest，不启动 wx（例如已有独立的 wx 服务）。                                                                 |
| `WX_PORT`               | 修改 wx 的监听端口，默认 `6174`，与 Nest 的 `PORT` 独立。                                                          |
| `AGENT_WECHAT_DATA_DIR` | 指定 wx 数据目录，默认使用仓库根目录的 `.wx-data/`，相对路径以 `apps/api` 为基准。首次运行可让 wx 自己创建该目录。 |
| `WX_API_TOKEN`          | 可选的后端令牌覆盖项。自管 wx 一般留空；`WX_AUTO_START=0` 使用外部 wx 时需明确设置。                               |

默认由 Nest 启动的 wx 会在数据目录首次生成 `api-token`。Nest 等自己启动的 wx 报告就绪后，直接从该文件读取令牌，不需要把值复制到 `.env`。启动期间受保护接口可能返回 `wx_token_not_ready`，稍后重试即可。手动设置的 `WX_API_TOKEN` 优先。

在后端业务模块中导入 `WxModule`，并注入 `WxService`，通过 `wxService.api` 调用按功能分组的 wx 4.7.1 客户端。使用方法见 [wx SDK](packages/wx/README.md)，所有方法见 [接口清单](packages/wx/API.md)。SDK 只供后端使用；Web UI 通过下面的专用登录接口调用。

### Web UI 扫码登录接口

在本机 Web UI 用相对路径 `/api/wx/accounts` 发请求。Vite 开发模式会代理 `/api`，生产模式由 Nest 同源提供。只允许本机访问，写操作校验同源，不适合直接暴露到局域网或公网；二维码和登录状态不缓存。令牌只在后端使用，浏览器不需要也不应携带它。

管理员登录后进入微信账号列表，可刷新、分页和查看账号详情；「添加账号」会先创建账号，再开始微信扫码。未上线的账号可从详情重新扫码，取消本次扫码不会移除已创建的账号。

微信扫码成功后显示本人昵称、微信号（未设置自定义微信号时显示微信用户名）和头像；头像权限或资料不可用时显示占位头像。账号详情可退出指定微信账号并查询操作结果，不移除账号。右上角「退出」仅结束管理员登录，不影响微信连接。

### 账号工作台

Web UI 通过 Vue Router 导航：`/login` 是管理员登录页，`/accounts` 是账号列表，`/accounts/:accountId` 是工作台，详情子页使用 `/tasks`、`/analytics` 和 `/settings`。生产模式在这些地址前加 `/ui`。页面可以刷新、直接访问或使用浏览器前进/后退；未登录访问受保护地址时，登录成功后返回原页面。

点击微信账号卡片进入工作台。左侧菜单可切换工作台、待办事项、数据分析和账号设置。待办和备注按账号 ID 隔离，存放在 SQLite（默认 `.wx-data/workbench.sqlite`），可用 `WORKSPACE_DB_PATH` 更改路径。启动存储时加载 `sqlite-vec`；当前待办与备注是普通表，没有建立向量索引。

近 7 天、30 天统计按北京时间基于 wx 已保存的消息生成，只返回计数，不向浏览器返回正文，也不往工作台数据库复制消息。最多读取 5 页、每页 200 条；达到扫描上限或本地库覆盖不全时，界面会标注统计不完整。账号移除需先退出微信并输入账号 ID 确认，清除该账号的工作台待办和备注，保留微信本地文件。

工作台首页「实时收件」汇总当前账号私聊和群聊收到的消息。先读取最近的本地消息，再通过 `GET /inbox?after=<事件游标>` 获取新收到的消息；正常约每 2 秒刷新，游标过期会重新加载最近消息。仅显示最近 30 条，文本最多预览 2000 字符，媒体仅显示类型或已有摘要；浏览器切到后台或离开工作台时停止刷新。它不依赖自动回复，也不把消息另存到工作台数据库。

工作台接口位于 `/api/admin/workbench/:accountId`，要求管理员会话和本机访问，写操作须同源：`GET /` 读取工作台数据，`GET /inbox` 读取最近或增量收件，`PATCH /note` 保存备注，`POST /tasks` 添加待办，`PATCH /tasks/:taskId` 更新完成状态，`DELETE /tasks/:taskId` 删除待办，`GET /analytics?days=7` 读取统计，`DELETE /` 确认移除账号。

### 智能回复、人设与知识库

账号工作台侧栏可直接进入「联系人」「群组」「人设」「知识库」和「回复设置」。在联系人或群组列表中点击一项可展开专属配置，覆盖账号默认的人设、回复方式、知识库与命令；群内成员补充仅作用于同一账号、同一群中的当前发言人。列表的会话总开关独立保存，关闭后连命令也不会回复，重新开启时保留原配置，且仍受账号与服务端开关限制。「回复设置」负责账号默认规则、账号命令、模型、调试与执行记录。未知或被禁用的显式命令不会回退；群默认只响应真实 @ 或有效命令。

**默认不自动发送微信**。先用「回复调试」预览匹配来源，或选择「生成预览」调用模型。两种预览都不向微信发消息。知识库支持文件导入 TXT、Markdown 或粘贴文本/问答；先保存库和会话绑定，再发布资料。发布、替换、撤回及重建都会更新配置版本；向量化未完成时，旧版仍保持当前发布状态。

群组专属配置可开启「由模型决定 @ 谁」，默认关闭。模型生成回复时会收到当前发言人、可验证的被引用者和从当前群读取的至多 60 位候选成员（使用群名片或昵称，不发送私有备注）。回复可选择不 @，或最多 @ 3 位候选成员。本地发送层把模型选中的临时编号转换为微信原生 @，忽略未知编号，不支持 @所有人。此功能不改变触发条件，固定命令和私聊也不会产生模型 @。

联系人或群组的「专属配置」可开启「图片理解」，默认关闭。私聊可直接发图；群聊默认请**引用图片并 @ 机器人**，或使用群里已配置的触发规则。后端只读取触发消息携带的图片（不会从聊天记录随意选图），最多 8 MiB，接受 JPEG、PNG、GIF、WebP，读取需要 wx 令牌有 `media` 权限。图片会提交给当前回复场景的视觉模型，例如 `deepseek-flash` 或 Pi 模型目录中支持图像输入的 OpenAI 模型；不支持看图时不会自动切换提供商。机器人不将图片字节写入 RAG 或执行日志。

**接入自己的模型密钥：** 在账号工作台侧栏打开「模型提供商」，配置 OpenAI 或 DeepSeek。密钥由所有账号共用，后台仅返回配置状态；后台密钥优先于服务端环境变量，清除后台密钥会恢复使用环境变量（如已设置）。在「回复设置 → 场景提供商」按账号分别选择普通对话/人设任务、知识问答生成的提供商及可选模型 ID，点「保存账号配置」。DeepSeek 默认使用 `deepseek-flash`；固定命令不调用模型，生成失败不会改用其他提供商。知识问答的向量化仍使用 OpenAI，切换生成提供商无需重建知识库。

后台保存的密钥经本地加密后存入机器人 SQLite；数据库旁的 `<数据库文件>.providers.key` 是解密所需的本地密钥文件。迁移时需要同时迁移两者，并限制其他本机用户读取，不要将密钥文件或数据库提交到 Git。预览和实际回复会将本轮所需文本发给选中的提供商，使用前请确认有权向其发送数据。

| 服务端环境变量 | 用途 |
| --- | --- |
| `BOT_DB_PATH` | 智能回复 SQLite 文件，默认 `.wx-data/bot.sqlite`。 |
| `BOT_OPENAI_API_KEY` | OpenAI 的环境变量密钥，可用于回复生成和向量化。 |
| `BOT_DEEPSEEK_API_KEY` | DeepSeek 的环境变量密钥，仅用于回复生成。 |
| `BOT_CHAT_MODEL` | Pi Agent Core 使用的 OpenAI 对话模型，默认 `gpt-4.1-mini`。 |
| `BOT_EMBED_MODEL` | 默认 OpenAI 向量模型，初始为 `text-embedding-3-small`。「重建并切换嵌入模型」先向量化账号当前发布的资料，再在同一事务中切换（每次最多 12 份）；失败时保留旧模型和发布索引。不同模型的向量不会混搜。 |
| `BOT_LIVE` | 默认 `0`；设为 `1` 且在指定账号开启自动回复后，才消费 wx 实时文本事件并发送。 |

- 私聊不回复时，先核对「回复设置」是否显示服务端自动回发已开放。修改 `apps/api/.env` 的 `BOT_LIVE=1` 后需重启 API；再确认账号开关已保存、联系人会话未关闭，最后用另一个微信账号发一条新文本测试。服务端开关对所有已启用自动回复的账号生效，进程环境变量优先于文件。
- 发送前复查账号、配置版本和回复开关；只处理近期实时收到的文本。首次开启从事件流末尾开始，不回发历史消息。接入令牌需要目标账号的 `read` 与 `send` 权限。
- 私聊和群聊的自动回复使用微信原生引用，指向触发回复的那条消息。原消息没有微信服务器 ID 或回复超过引用长度限制时，直接发普通文本。发送使用稳定幂等键；回执无法确认时，在「执行记录」查询原回执，不重发。记录不含消息正文。短期上下文限定在同一账号与会话，群内还按发言人隔离。

### 会话 RAG 记忆

- 从联系人或群组的专属配置进入「管理此会话的 RAG 记忆」，也可从侧栏进入「RAG 记忆管理」。默认不索引任何聊天。单独启用后，后台扫描 wx 已保存的最近 30 天文本，每条最多保存 480 字符，每会话最多保留 2,000 条。不会索引附件或复制媒体。历史分页和后续事件游标持久化，重启后继续；事件游标失效时重新扫描当前会话。
- 同一 SQLite 内按微信账号和会话隔离。检索先限定当前会话，用 FTS5 与 sqlite-vec 向量距离混合排序；向量不可用时使用关键词。回复前最多注入 8 条相关片段，并排除触发回复的原消息。暂停会停止同步与检索；清空会移除本会话索引，但不会删除微信聊天记录。此索引和现有「知识库」资料是两个独立数据源。
- 实时回复另外从 wx 读取当前已启用记忆的会话最近最多 50 条消息，不等待向量索引。排除触发消息、撤回、媒体及重复项，最多注入 4,800 个正文字符。未启用记忆或读取失败时，退回当前会话的短期缓存（最多 25 轮，同样受长度限制）。
- 默认「仅本地」向量化：第一次需下载固定版本的 BGE-small-zh-v1.5 量化模型，随后在独立 Worker 中本机推理，并在空闲后卸载。仅本地限制的是向量化，不是聊天模型；匹配的片段仍可能作为回复上下文发给所选聊天模型。
- 「向量化提供商」显示模型、能力检测状态及维度。选「自动」时按已验证的聊天提供商、已验证的独立备用服务、本地模型的顺序选择。独立备用服务通过 `BOT_RAG_EMBED_BASE_URL`、`BOT_RAG_EMBED_API_KEY`、`BOT_RAG_EMBED_MODEL` 配置；填写兼容 API 的基础地址（例如以 `/v1` 结尾），然后重启 API。检测只发固定样例；只有显式选择允许远程向量化的会话才会上传聊天片段。更换向量模型会单独构建向量，不会用新模型查询旧模型的向量；未构建完成时使用仍兼容的旧索引或关键词检索。
- sqlite-vec 查询在排名前限定账号、知识库、发表版本和嵌入模型，默认取 8 条候选、最多 3 条证据。会话与命令授权取交集，群成员补充不能扩大权限。向量化会将导入正文发送给配置的外部嵌入服务；生成会发送本轮所需消息及证据，导入和启用前请确认数据允许发送。
- 后端入口为 `/api/admin/bot/:accountId`，要求管理员 Cookie、本机访问且写请求同源。支持配置查询/保存、通讯录查询、预览、知识发布/重建/撤回及日志查询/回执核对。
- 提供商配置使用 `GET /api/admin/bot-providers`、`PATCH /api/admin/bot-providers/:provider`，同样需要本机管理员会话；密钥不可读回。

| 方法   | 路径                                                | 用途                                                                                    |
| ------ | --------------------------------------------------- | --------------------------------------------------------------------------------------- |
| GET    | `/api/wx/accounts`                                  | 返回 `{ items }`，供页面选择账号；需要 `read`。                                         |
| POST   | `/api/wx/accounts`                                  | 创建一个本地账号，可传 `{}` 或 `{ "alias": "my-wechat" }`；需要不限账号范围的 `admin`。 |
| POST   | `/api/wx/accounts/:accountId/login`                 | 发起扫码登录，返回 HTTP 202 和操作 `id`；可传 `Idempotency-Key`。                       |
| GET    | `/api/wx/accounts/:accountId/login/:operationId`    | 查询登录状态。                                                                          |
| GET    | `/api/wx/accounts/:accountId/login/:operationId/qr` | 读取当前二维码 PNG。                                                                    |
| DELETE | `/api/wx/accounts/:accountId/login/:operationId`    | 取消该次登录，不会注销已登录的账号。                                                    |
| GET    | `/api/wx/accounts/:accountId/avatar`                | 读取本人缓存头像，需要 `read` 和 `media`。 |
| POST   | `/api/wx/accounts/:accountId/avatar/refresh`        | 请求更新本人头像，需要 `read` 和 `media`。 |
| POST   | `/api/wx/accounts/:accountId/logout`                | 退出该微信账号，需要 `login`；可传 `Idempotency-Key`。 |
| GET    | `/api/wx/accounts/:accountId/logout/:operationId`   | 查询退出操作，`succeeded` 表示退出成功。 |

登录操作需要令牌具备对应账号的 `login` 权限。流程是：选择或创建账号 → 发起登录 → 用返回的 `id` 轮询状态 → `awaiting_scan` 时显示二维码 → `awaiting_approval` 时提示在手机确认 → `succeeded` 时停止轮询。用户取消时才发送 DELETE；不要在每次轮询时重新 POST。

首次使用时，如果账号列表为空，先创建账号。别名只允许 1–64 个英文字母、数字、下划线或短横线；不需要别名时直接传 `{}`。发起登录时，将示例里的 `account-example` 换成创建接口返回的真实 `id`。

## 构建与检查

Nest 当前对外接口另有 [OpenAPI 文档](docs/openapi/nest-api.openapi.json)，可导入 Apifox。它不包含内部 wx daemon 接口，也不包含真实令牌。

```sh
pnpm build       # 构建前后端，包含前端类型检查
pnpm typecheck   # 检查前后端类型，包含后端测试
pnpm lint        # 用仓库根 ESLint 配置检查 Nest、Vue 和 wx SDK
pnpm test        # 后端单元测试
pnpm test:e2e    # 后端 HTTP 端到端测试
pnpm test:wx     # wx 客户端测试，不需要启动 wx 或登录微信
```

## 部署

```sh
pnpm build       # 先打包 Vue，再构建 Nest 和 EJS 模板
pnpm start:prod  # 启动 Nest，并由 Nest 启动本地 wx
```

启动后，默认在 `http://localhost:3000/ui` 看 Web UI。Nest 用 EJS 渲染页面入口，按 Vite 的构建清单加载带哈希的 JS/CSS；Vue 组件仍在浏览器运行，并非 Vue SSR。生产模式保留原有控制器：`GET /` 仍返回 `Hello World!`，`GET /api/health` 仍返回健康状态。页面、`/assets/*` 与 `/api/*` 使用同一端口，不需要另启 Vite 或静态服务器。

部署时保留 `apps/api/dist`、`apps/api/views`、`packages/wx`、Nest 和 wx 的生产依赖，以及 `apps/web/dist`（含隐藏的 `.vite/manifest.json` 和 `assets`），保持仓库中的相对目录结构。如需更换 Nest 的端口，通过 `PORT` 环境变量设置。
