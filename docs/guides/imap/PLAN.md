# 指南建设清单（维护用）

本文件给维护者看，不属于用户阅读路径。用户入口是 [README.md](README.md)。

## 目录树

```
docs/guides/imap/
├─ README.md
├─ 163.md
├─ 126.md
├─ qq.md
├─ gmail.md
├─ icloud.md
├─ fastmail.md
├─ custom.md
├─ authorization-codes.md
├─ collect-range.md
├─ common-errors.md
├─ multi-account.md
├─ faq.md
├─ PLAN.md
└─ assets/
   └─ README.md
```

## 每页字数与截图

| 页面                   | 约字数 | 截图位                                                                          | 状态           |
| ---------------------- | -----: | ------------------------------------------------------------------------------- | -------------- |
| README.md              |    900 | 无                                                                              | 完成           |
| 163.md                 |    500 | `assets/163-settings.png`、`assets/163-range.png`                               | 文案完成，待图 |
| 126.md                 |    500 | `assets/126-settings.png`、`assets/126-range.png`                               | 文案完成，待图 |
| qq.md                  |    550 | `assets/qq-settings.png`、`assets/qq-range.png`                                 | 文案完成，待图 |
| gmail.md               |    500 | `assets/gmail-imap.png`、`assets/gmail-app-password.png`                        | 文案完成，待图 |
| icloud.md              |    450 | `assets/icloud-mail.png`、`assets/icloud-app-password.png`                      | 文案完成，待图 |
| fastmail.md            |    450 | `assets/fastmail-app-password.png`                                              | 文案完成，待图 |
| custom.md              |    500 | `assets/custom-server.png`                                                      | 文案完成，待图 |
| authorization-codes.md |    700 | `assets/auth-code-entry.png`                                                    | 文案完成，待图 |
| collect-range.md       |    500 | `assets/range-30d.png`                                                          | 文案完成，待图 |
| common-errors.md       |    900 | `assets/error-auth.png`、`assets/error-imap.png`、`assets/error-permission.png` | 文案完成，待图 |
| multi-account.md       |    600 | `assets/multi-account.png`                                                      | 文案完成，待图 |
| faq.md                 |    600 | 无                                                                              | 完成           |
| assets/README.md       |    250 | 规则 + 18 张清单                                                                | 完成           |

## 截图规范

- 1440 宽、浅色、WebP 优先；关键控件 2px 品牌色框。
- 脱敏：示例地址 `you@example.com` /
  `you@qq.com`；不出现真实授权码、验证码、卡号、身份证、姓名。
- 一张图一个动作；图下一句说明网页路径。
- 命名与完整清单见 [assets/README.md](assets/README.md)。

## 链接入口

- 仓库根 `README.md` 首屏已加「设置指南」入口。
- Gety 卡片「查看文档」= `package.json.homepage`（已核对，不是 `author.url`）。
- 想让卡片直接进指南：发布前把 `homepage` 改为
  `https://github.com/xiaolv-suite/gety-imap-mail/blob/main/docs/guides/imap/README.md`。

## 验收

- [x] 13 个内容页 + assets 规则文件存在。
- [x] 所有相对 `.md` 链接可解析。
- [x] 每页有服务器/端口、凭据步骤、30 天说明、常见错误、截图位（provider 页）。
- [x] 根 README 首屏有指南入口。
- [ ] 18 张脱敏截图补齐。
- [ ] 全站链接在 GitHub 渲染下复查一次。
