# NetEaseHub

网易云音乐云盘上传中心，支持 macOS、Windows、iOS 与 Android。

NetEaseHub 把「找歌 → 试听确认版本 → 整理标签 → 批量上传到网易云云盘」放在一个桌面应用里。应用内置酷我、酷狗、QQ 音乐、网易云音乐、咪咕音乐的歌曲、专辑、歌单与歌手搜索，并兼容洛雪音乐助手的自定义音源脚本，由脚本负责解析实际音频地址。

> 非官方工具。NetEaseHub 与网易云音乐、洛雪音乐助手无隶属关系。请仅下载、试听和上传你有权使用的内容。

## 界面预览

| 五平台歌曲聚合搜索 | 专辑 / 歌单 / 歌手检索 |
| --- | --- |
| ![五平台歌曲聚合搜索](docs/screenshots/01-search.png) | ![专辑、歌单和歌手检索](docs/screenshots/02-entities.png) |

| 精确歌手曲目 | 60 秒试听与批量上传 |
| --- | --- |
| ![精确歌手曲目](docs/screenshots/03-artist.png) | ![60 秒试听](docs/screenshots/04-preview.png) |

## 功能

- 网易云音乐扫码登录，登录凭证通过系统安全存储加密
- 五大音乐平台聚合搜索歌曲、专辑、歌单和歌手
- 按平台歌手 ID 查看精确歌手曲目
- 导入多个洛雪兼容音源脚本，按优先级自动回退
- 专辑、公开歌单链接/ID 解析
- 60 秒版本试听，自动在第 60 秒停止
- 上传前编辑标题、歌手、专辑、音轨、年份、流派、封面和歌词
- 按网易云云盘兼容格式写入封面和歌词，未匹配歌曲也可显示文件内元数据
- 歌词自动回退：洛雪脚本 → 平台接口 → LRCLIB，仅使用带时间轴的同步 LRC
- 可选自定义歌词/封面接口，在自动来源全部失败后补全文件标签
- 单曲快速上传、专辑/歌单批量上传
- 下载、写标签、MD5 云盘去重、流式上传与失败重试
- 云盘歌曲列表、删除、网易云曲目匹配与取消匹配
- 智能匹配建议，必须人工确认后应用
- 上传完成后可高置信度自动匹配网易云曲目，恢复 SQ / Hi-Res 等展示信息

## 技术栈

- Electron 42
- React 19 + TypeScript
- electron-vite + Tailwind CSS 4
- `@neteasecloudmusicapienhanced/api`
- `music-metadata`（读写音频标签）
- Zustand + TanStack Query
- Expo SDK 58 + React Native 0.89（移动端）

桌面端与移动端共享 `packages/shared`、`packages/core`、`packages/netease-client`、`packages/source-runtime` 与 `packages/tag-writer`，登录态、设置和任务各自保存在本机，不做跨端同步。

## 开发

环境要求：

- Node.js 24+
- pnpm 11+

```bash
pnpm install
pnpm dev
```

Electron 首次安装需要下载对应平台运行时。如果 Electron 安装脚本被包管理器拦截，请允许 `electron` 与 `electron-winstaller` 执行安装脚本。

## 校验

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm test:e2e
pnpm build
pnpm mobile:typecheck
pnpm mobile:export
```

端到端测试使用 Playwright Electron，首次运行需要先生成 `out/` 构建产物。
`pnpm test:e2e` 会先串行执行 `install-electron`，避免多个 Playwright worker 并发下载 Electron 运行时。

真实平台连通性冒烟：

```bash
pnpm smoke:providers
```

该命令会启动桌面应用，真实请求五个平台的歌曲、专辑、歌单、歌手与歌手曲目接口，并在任一平台无结果或报错时返回失败。

## 打包

```bash
# macOS arm64 + x64
pnpm pack:mac

# Windows x64
pnpm pack:win
```

产物输出到 `release/`。

当前默认未签名：

- macOS 可能触发 Gatekeeper 提示
- Windows 可能触发 SmartScreen
- 更新检查会跳转到 GitHub Releases

配置 Apple Developer 或 Windows 代码签名证书后，可进一步启用系统签名、公证和 electron-updater 自动更新。

## 移动端（iOS / Android）

移动端是独立的 Expo 应用，位于 `apps/mobile`，功能与桌面端对齐：扫码登录、五平台歌曲/专辑/歌单/歌手检索、洛雪兼容音源、60 秒试听、标签写入、上传队列、云盘管理与曲目匹配。

登录弹窗提供「扫码登录」与「Cookie 登录」两个入口。扫码请求会携带与桌面端一致的设备指纹 Cookie；如果网易云仍返回扫码风控（`8821`），应用会提示改用 Cookie 登录。Cookie 登录可直接粘贴浏览器中 `music.163.com` 的完整 Cookie，或只粘贴 `MUSIC_U` 的值，凭证只保存在系统 Keychain / Keystore。

环境要求：

- Node.js 24+
- pnpm 11+
- iOS：Xcode 26+ 与 CocoaPods
- Android：JDK 17+ 与 Android SDK（API 29+）

```bash
# 生成原生工程（不提交 ios/ 与 android/）
pnpm mobile:prebuild

# iOS 模拟器
pnpm mobile:ios:sim

# Android 调试包 / Release APK
pnpm mobile:android:debug
pnpm mobile:android:release
```

本地产物：

- iOS：`apps/mobile/ios/build/simulator/Build/Products/Release-iphonesimulator/NetEaseHub.app`
- Android：`apps/mobile/android/app/build/outputs/apk/release/app-release.apk`

当前没有 Apple / Expo 账号，因此只交付 iOS 模拟器构建与可侧载 Android APK：

- iOS 真机需要 Xcode 免费 provisioning 手动安装；TestFlight 暂未启用
- Android Release 使用调试签名，可直接安装，但不用于商店发布
- `apps/mobile/eas.json` 已预留 development / preview / production 配置，账号与签名 secrets 就绪后可启用 EAS 构建

移动端上传只在前台执行，进入后台会暂停队列，回到前台自动恢复。移动端与桌面端使用各自的本地数据库、Keychain / Keystore 登录凭证和设置。

## 真实账号冒烟清单

发布前使用自己的网易云账号和可信音源脚本验证：

- 扫码登录、重启后登录态恢复、退出登录
- 扫码被风控时使用 Cookie 登录，无效 Cookie 有明确错误提示
- MP3 与 FLAC 上传，中文标题/歌手/专辑
- 封面、歌词写入后下载文件复核标签
- 五个平台搜索、专辑和公开歌单解析
- 搜索结果、专辑与歌单试听；第 60 秒停止；切换歌曲停止旧试听
- 单曲快速上传、专辑/歌单批量上传、超过 50 首二次确认
- 相同 MD5 文件跳过，以及“仍然上传”
- 断网/音源失败后的任务重试
- 退出应用后重启，中断任务恢复为等待中
- 云盘分页加载、删除、匹配建议确认与取消匹配

网易云接口和第三方音源均可能随平台调整而失效，真实账号测试不能由固定 fixture 完全替代。

## 音源脚本

NetEaseHub 兼容洛雪音乐助手的自定义音源协议：

- 脚本在隐藏的隔离 BrowserWindow 中运行
- 脚本通过 `globalThis.lx` 与应用通信
- 搜索、专辑和歌单解析由应用内置完成
- 脚本负责返回 `musicUrl`，可选提供 `lyric` 和 `pic`

音源脚本属于第三方代码，拥有向外部 HTTP/HTTPS 地址发起请求的能力。请只导入可信来源。

## 歌词与封面补全

上传时如果开启歌词或封面写入，应用按以下顺序查找：

- 歌词：手填 LRC → 洛雪脚本 → 平台内置歌词 → LRCLIB → 自定义歌词接口
- 封面：手填封面 → 来源封面 → 洛雪脚本封面 → 自定义封面接口

LRCLIB 默认启用，只写入 `syncedLyrics` 中带 `[mm:ss]` 时间轴的 LRC，不会使用静态 `plainLyrics`。
自定义歌词与封面接口默认使用 `https://api.lrc.cx/lyrics` 和 `https://api.lrc.cx/cover`。在设置页填写接口时支持 `{title}`、`{artist}`、`{artists}`、`{album}`、`{duration}`、`{provider}`、`{songId}` 占位符；未使用占位符时自动追加同名查询参数。自定义封面接口可直接返回 JPEG/PNG/WebP，也可返回包含封面地址的 JSON。

自定义接口可能包含访问密钥，应用不会把完整接口 URL 或查询参数写入日志。

写标签时按格式区分歌词字段：MP3/AAC 同时写入 `USLT`、`SYLT` 和网易云读取的 `TXXX:LYRICS`，FLAC/Ogg 写入 `LYRICS`，M4A 写入 `©lyr`。网易云网盘对未匹配曲目只展示文件内嵌的同步歌词，因此歌词必须带 `[mm:ss]` 时间轴；已上传但缺少歌词的文件无法补写，需要删除后重新上传。

## 网易云云盘元数据限制

网易云云盘完成上传接口只接收：

- 标题
- 歌手
- 专辑

封面、歌词、音轨号、年份、流派等会写入上传的音频文件标签。已上传歌曲不能通过公开接口任意改写元数据，只能：

1. 使用「云盘匹配」绑定到网易云曲目，由网易云曲目信息更新显示字段
2. 或删除后重新上传

## 发布与版本

版本号以根 `package.json` 为唯一来源，`apps/mobile/package.json` 和
`apps/mobile/app.json` 的 `expo.version` 必须与之一致。可用以下命令校验：

```bash
pnpm version:check
```

推送到 `main` 后，GitHub Actions 会自动执行：

1. 运行 `typecheck`、`mobile:typecheck`、`lint`、`test`、`build` 等校验
2. 若当前版本对应的 `vX.Y.Z` tag 尚不存在，则自动创建 tag，并并行构建
   macOS（arm64 + x64）、Windows、iOS、Android 四端安装包
3. 自动生成中文 Release notes 并创建 GitHub Release

版本号未变化时只运行 CI 校验，不打包、不打 tag、不发布。也可以手动推送 tag
触发发布，tag 必须与根 `package.json` 版本一致：

```bash
git tag v0.3.0
git push origin v0.3.0
```

Release notes 默认根据 `git log` 生成，按 feat/fix/其他变更分组。若根目录存在
`RELEASE_NOTES.md`，则以其内容作为发布正文，覆盖自动生成结果。

### 安装包说明

- macOS：未签名，首次打开可能被 Gatekeeper 拦截，需右键「打开」或在「系统设置 →
  隐私与安全性」中允许
- Windows：未签名，SmartScreen 提示时选择「更多信息 → 仍要运行」
- iOS：提供未签名 `.ipa`，需使用 AltStore、Sideloadly 等工具自签安装
- Android：提供可直接侧载的 `.apk`

## 目录结构

```text
src/main           Electron 主进程、网易云 API、IPC 与上传队列
src/preload        IPC 桥、洛雪音源运行时 preload
src/renderer       React 界面
apps/mobile        Expo iOS / Android 应用
packages/shared    跨端类型、校验、匹配与工具函数
packages/core      五平台检索、歌词/封面、云盘与自动匹配
packages/netease-client  移动端网易云接口客户端
packages/source-runtime  洛雪 v2 运行时协议
packages/tag-writer      六种音频格式标签写入
tests              单元测试与 Playwright Electron 测试
```

## 许可证

项目使用 Apache-2.0。第三方依赖和参考实现的声明见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)。
