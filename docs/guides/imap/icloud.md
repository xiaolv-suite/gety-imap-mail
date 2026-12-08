# iCloud 邮箱设置

[← 返回指南首页](README.md)

## 服务器

| 项目        | 值                                          |
| ----------- | ------------------------------------------- |
| IMAP 服务器 | `imap.mail.me.com`                          |
| 端口 / 加密 | `993` / SSL/TLS                             |
| 账号        | 完整 Apple ID 邮箱；也可只填 `@` 前的用户名 |
| 凭据        | **App 专用密码**，不是 Apple ID 密码        |

## 开启 iCloud 邮件并生成 App 专用密码

1. 在 iPhone/iPad 或 iCloud.com 确认「iCloud 邮件」已开启。
2. 浏览器登录 [appleid.apple.com](https://appleid.apple.com)。
3. 打开「登录与安全 → App 专用密码」。
4. 生成一个 App 专用密码，名称可填 `Gety`。
5. 把密码填到 Gety；账号可填完整邮箱，也可只填 `@` 前的用户名。

注意：

- 修改 Apple ID 密码后，所有 App 专用密码会失效，需要重新生成。
- 一个 Apple ID 最多 25 个 App 专用密码，用完后删掉不用的。
- 30 天收取范围**不适用**于 iCloud。

> 截图位：`assets/icloud-mail.png`（待补；iCloud 邮件开关）
> 截图位：`assets/icloud-app-password.png`（待补；Apple ID → App 专用密码）

## 常见错误

| 现象             | 原因                               | 下一步                         |
| ---------------- | ---------------------------------- | ------------------------------ |
| 认证失败         | 用了 Apple ID 密码；App 密码已失效 | 重新生成 App 专用密码          |
| 连不上           | iCloud 邮件未开启                  | 先在设备或 iCloud.com 开启邮件 |
| 改密码后全部失效 | Apple ID 密码变更                  | 重新生成并更新 Gety            |

更多见 [常见错误](common-errors.md)。
