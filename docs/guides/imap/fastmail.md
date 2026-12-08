# Fastmail 设置

[← 返回指南首页](README.md)

## 服务器

| 项目        | 值                           |
| ----------- | ---------------------------- |
| IMAP 服务器 | `imap.fastmail.com`          |
| 端口 / 加密 | `993` / SSL/TLS              |
| 账号        | 完整 Fastmail 邮箱地址       |
| 凭据        | **App 密码**（App password） |

## 生成 App 密码

1. 浏览器登录 Fastmail。
2. 打开「Settings → Privacy & Security → App passwords」。
3. 新建一个 App password，名称可填 `Gety`。
4. 权限只给 **Mail (IMAP)**，不要给全部权限。
5. 复制密码，填到 Gety。

注意：

- Fastmail 的 Basic 套餐不含 IMAP；需要支持 IMAP 的套餐。
- 只支持 993 隐式 TLS，不支持 STARTTLS。
- 30 天收取范围**不适用**于 Fastmail。

> 截图位：`assets/fastmail-app-password.png`（待补；Settings → App passwords）

## 常见错误

| 现象     | 原因                         | 下一步                          |
| -------- | ---------------------------- | ------------------------------- |
| 认证失败 | 用了登录密码；App 密码被撤销 | 重新生成 App 密码               |
| 无法连接 | 套餐不含 IMAP                | 升级套餐或换邮箱                |
| 权限不足 | App 密码没给 Mail/IMAP 权限  | 新建一个只含 Mail (IMAP) 的密码 |

更多见 [常见错误](common-errors.md)。
