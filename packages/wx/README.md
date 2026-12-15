# wx 后端 SDK

本包封装 `@agent-wechat/cli@4.7.1` 启动的本地 daemon。接口来自与发行版一致的 [OpenAPI](https://github.com/thisnick/agent-wechat/blob/v4.7.1/interfaces/http/openapi.json)，覆盖 14 组、166 个操作，包含两个 WebSocket 升级入口。完整的方法、路由和权限见 [API.md](API.md)。

## 在 Nest 使用

业务模块导入 `WxModule`，服务通过构造函数注入 `WxService`。`this.wx.api` 获得按功能分组的客户端，例如：

```ts
const accounts = await this.wx.api.accounts.listAccounts();
const message = await this.wx.api.messages.getMessage({
  path: { a: accountId, id: messageId },
});
```

调用参数统一为 `path`（路径变量）、`query`、`headers`、`body`，另支持 `signal` 和 `timeoutMs`。Nest 默认使用自管 wx 自动生成的令牌；也可以设置 `WX_API_TOKEN` 覆盖它，建议只授予所需权限。接口仅供后端调用，不会自动变成 Nest 的公网路由。

- JSON 接口直接返回响应数据；官方没有声明字段的接口保持 `unknown`，调用方自行校验。
- 上传使用 `FormData` 的 `file` 字段；下载、二维码和其他二进制接口返回原始 `Response`，可流式读取，未读取时应取消响应体。
- 非 2xx HTTP 响应抛出 `WxApiError`，可读 `operation`、`status`、`code`。客户端不自动重试写操作；需要 `Idempotency-Key` 的接口由业务方传入并在重试时复用。

## 订阅新消息

```ts
const stream = await this.wx.api.events.streamEvents({
  path: { a: accountId },
  query: { eventQuery: cursor ? { after: cursor } : { newest: true } },
  signal,
});

for await (const event of stream) {
  if (event.kind === 'message.committed') {
    // 读取并处理消息；成功后再持久化 event.cursor。
  }
}
```

`listEvents` 默认返回 JSON，设 `stream: true` 可改为 SSE。也可通过 `lastEventId` 续接。SDK 不会自动重连，也不会自动 ACK；由业务决定何时更新游标、如何重连。流式接口的超时只限制建立连接，之后可用 `AbortSignal` 主动断开。

## 通话

`api.calls.openCallControlSocket()` 和 `api.calls.openCallMediaSocket()` 返回已连接的 Node WebSocket。建立连接后仍需按 [官方 AsyncAPI](https://github.com/thisnick/agent-wechat/blob/v4.7.1/interfaces/http/asyncapi.json) 发送首帧（分别是 `call.hello` 和 `media.attach`），本包不自动拨号，也不编解码音视频。

## 更新接口

`openapi/` 保存了版本固定的上游规范和 MIT 许可证，来自提交 `95a1232ed4e0a531cbe1a45596921816dfe2ba66`。升级 CLI 时同步更新规范和文档，再运行：

```sh
pnpm --filter @wechat-bot/wx run generate
pnpm test:wx
```

生成过程只读取本地规范，不需要联网。不要手改 `generated/` 或 `API.md`。
