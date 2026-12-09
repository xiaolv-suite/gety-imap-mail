# IMAP 邮箱设置指南

第一次配置 Gety IMAP 连接器，按这三步走：

1. **选邮箱**：163 / 126 / QQ / Gmail / iCloud / Fastmail / 自建。
2. **填地址和授权码**：授权码不是网页登录密码；各邮箱的获取步骤见下表。
3. **保存**：保存后首轮同步就是连接验证。失败会在同步状态里显示账号和原因，改完点「Update
   now」重试。

> 连接器是**只读**的：不会标记已读、移动或删除邮件。

## 7 类邮箱

| 邮箱        | 服务器                  | 凭据               | 步骤                         | 30 天风险 |
| ----------- | ----------------------- | ------------------ | ---------------------------- | --------- |
| 163         | `imap.163.com:993`      | 客户端授权码       | [163 设置](163.md)           | 有        |
| 126         | `imap.126.com:993`      | 客户端授权码       | [126 设置](126.md)           | 有        |
| QQ          | `imap.qq.com:993`       | 16 位授权码        | [QQ 设置](qq.md)             | 有        |
| Gmail       | `imap.gmail.com:993`    | 应用专用密码       | [Gmail 设置](gmail.md)       | 无        |
| iCloud      | `imap.mail.me.com:993`  | App 专用密码       | [iCloud 设置](icloud.md)     | 无        |
| Fastmail    | `imap.fastmail.com:993` | App 密码           | [Fastmail 设置](fastmail.md) | 无        |
| 自建 / 其他 | 自己填写 `host:port`    | 邮箱密码或应用密码 | [自建设置](custom.md)        | 看服务商  |

所有预设邮箱都使用 **SSL/TLS 993**；当前版本不支持 STARTTLS 143。

## 先记住三件事

- **授权码不是登录密码。** 163/126/QQ
  用网页端生成的授权码；Gmail/iCloud/Fastmail 用应用专用密码。详见
  [授权码说明](authorization-codes.md)。
- **网页端只收 30 天，IMAP 也只有 30 天。** 163/126/QQ
  如果网页端「收取范围」是最近 30
  天，连接器看不到更早的邮件；调大范围后再同步。详见
  [收取范围](collect-range.md)。
- **保存后首轮同步即验证。** 没有「测试连接」按钮；失败原因会点名账号槽位。详见
  [常见错误](common-errors.md)。

## 多账号

一个连接器最多 3 个账号：主邮箱 + 2 个备用。不需要备用邮箱时，把备用 1/2
整块留空即可。三个账号串行同步，每个账号独立预算；某个账号认证/连接失败只影响该账号，
其余继续，错误会点名账号；配置不合法时整轮不启动。详见
[多账号](multi-account.md)。

## 常见问题

会不会把邮件标成已读？多久同步一次？附件怎么处理？见 [FAQ](faq.md)。

## 目录与维护

```
docs/guides/imap/
├─ README.md                  # 本页：三步连接、7 类邮箱、常见错误入口
├─ 163.md / 126.md / qq.md    # 网易与 QQ
├─ gmail.md / icloud.md       # Google / Apple
├─ fastmail.md / custom.md    # Fastmail / 自建
├─ authorization-codes.md     # 授权码 vs 登录密码、应用专用密码
├─ collect-range.md           # 网页端收取范围与 30 天陷阱
├─ common-errors.md           # 8 类错误：现象 → 原因 → 下一步
├─ multi-account.md           # 3 槽位、留空规则、账号级预算
├─ faq.md                     # 只读、频率、附件、重复文档、卸载
└─ assets/                    # 脱敏截图（命名与规则见 assets/README.md）
```

| 页面                | 约字数 | 截图位                              |
| ------------------- | -----: | ----------------------------------- |
| README（本页）      |    900 | 无                                  |
| 163 / 126           | 各 500 | 各 2 张：设置页、收取范围           |
| QQ                  |    550 | 2 张：账号与安全、收取范围          |
| Gmail               |    500 | 2 张：IMAP 开关、应用专用密码       |
| iCloud              |    450 | 2 张：邮件开关、App 专用密码        |
| Fastmail            |    450 | 1 张：App 密码                      |
| 自建                |    500 | 1 张：服务器/端口示意               |
| authorization-codes |    700 | 1 张：授权码生成入口示意            |
| collect-range       |    500 | 1 张：30 天提示                     |
| common-errors       |    900 | 3 张：认证失败、IMAP 未开、网络权限 |
| multi-account       |    600 | 1 张：主/备用字段顺序示意           |
| faq                 |    600 | 无                                  |

截图统一 1440 宽、浅色、脱敏；放入
`assets/`，用相对路径引用。不要贴真实邮箱地址、授权码、验证码、卡号或身份证。

## 连接器卡片的「查看文档」指向哪里

Gety 连接器卡片上的「查看文档」读取的是 `package.json` 的 `homepage`（当前为仓库
README），不是 manifest 的 `author.url`。因此有两种落地方式，二选一：

1. **保持 homepage 指向仓库 README**：本仓库根 `README.md`
   首屏已放「设置指南」入口，用户一步可达。
2. **让卡片直接进指南**：发布前把 `package.json` 的 `homepage` 改为
   `https://github.com/xiaolv-suite/gety-imap-mail/blob/main/docs/guides/imap/README.md`。

不要在 manifest 的字段说明里放链接；字段只能放纯文本。
