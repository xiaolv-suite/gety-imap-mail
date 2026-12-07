# Changelog

## 0.1.0

- 只读同步 IMAP 邮箱（163/126/QQ/Gmail/iCloud/Fastmail/自建），索引为可搜索的
  Markdown 文档。
- 支持客户端授权码与应用专用密码；163/126 自动发送 IMAP `ID`，避免
  `Unsafe Login`。
- 按 `UIDVALIDITY + UID` 增量同步，历史回填与删除对账（24 小时或 20 轮）。
- 只读协议白名单：不修改已读标记、不移动/删除邮件。
- 大邮件只生成占位文档（`skipped_large`），单封解析失败不中断整轮同步。
- 使用 Deno 自带打包器构建，运行时不需要 npm 或远程模块。
