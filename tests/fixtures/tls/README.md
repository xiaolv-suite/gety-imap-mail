# 测试用自签 TLS 证书

`cert.pem` / `key.pem` 只用于本地 `dev/fake-imap`
集成测试（`tests/imap/sync.test.ts`）， 把假 IMAP 服务器包成 TLS 端点，验证
`verify_tls=false` 的连接路径。

- 仅自签给 `127.0.0.1` / `localhost`，有效期 30 天，不含任何真实域名或组织信息。
- **不用于生产连接**，也不要复用到任何真实服务器或客户端。
- 连接器发布包（`deno task package`）不会包含 `tests/`，这两个文件不会进入
  GitHub Release 资产或 npm 包。
