# Token 总量 · dsh-go-token-total

给 DSH Go 使用的原生插件：把本机所有对话的累计 Token 消耗放在输入框上方，也可以在对话右侧栏的「插件」页签里查看详情。

## 功能

- 输入框上方状态条实时显示「总消耗 … token」，每 10 秒刷新，点按打开详情。
- 「Token 总量」面板：总消耗、新输入、输出、缓存读取、缓存命中率、本对话用量。
- 按累计用量排序的对话列表（最多 20 个）。
- 中文 / English 界面。

## 数据口径

- 读取 DSH 的会话投影缓存 `$DSH_HOME/storages/session_projcache/sessions/*.json` 中每个对话的完整 `tokenUsage.totals`。
- 如果 `$DSH_HOME/storages/wallet.json` 还保留了已删除对话的累计计数，也会补进总数。
- 总消耗 = 未命中缓存的输入 + 输出 + 缓存读取 + 缓存写入。缓存读取通常占绝大部分。
- 只用于本地统计，不联网、不上传；只使用 token 计数和对话标题，不读取聊天正文。
- 每 10 秒刷新一次。

## 显示位置

- 输入框上方的状态条（`composer.strip`）。
- 对话右侧栏的「插件」页签（`panels`）。DSH Go 内置的「信息」页不能被插件直接修改，内置的「已用 tokens」只统计当前对话。
- 「全部功能」/ 插件聚合入口中的「Token 总量」。

## 安装

```sh
dsh plugin --profile web add github:xiny3929-dotcom/dsh-go-token-total
```

仓库地址：<https://github.com/xiny3929-dotcom/dsh-go-token-total>。社区目录收录后也可以在 DSH Go 的「社区目录」里搜索。

## 兼容性

- DSH 0.2.1-rc.2+ / 0.3.x，需要主机支持 dsh-go 桥接。
- 在手机本机引擎上开发验证：DSH 0.3.0-rc.2，DSH Go 2.3.3。
- 远程宿主没有 dsh-go 桥接时不会显示原生界面。

## 已知限制

- 依赖 DSH 的本地会话投影缓存格式，DSH 以后更换存储结构时可能需要更新。
- 已删除的对话只能统计到钱包账本仍保留的记录；如果清空过钱包账本，旧对话不会计入。
- 没有网络请求、没有金额换算，只显示 Token 数，不估算费用。

## License

MIT

---

## English

Native DSH Go plugin that shows the total token usage of every local conversation in a status strip above the composer and in a panel under the right sidebar's Plugins tab.

- Data source: DSH's local session projection cache (`$DSH_HOME/storages/session_projcache/sessions/*.json`); deleted conversations still present in `$DSH_HOME/storages/wallet.json` are added when available.
- Total = uncached input + output + cache read + cache write.
- Local only: no network requests, no uploads, no message bodies. Refreshes every 10 seconds.
- Requires DSH 0.2.1-rc.2+ / 0.3.x and a host with the dsh-go bridge. Verified on DSH 0.3.0-rc.2 with DSH Go 2.3.3.
- The built-in Information tab is app-owned and cannot be changed by plugins; the panel lives under the Plugins tab.
