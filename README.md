# Hermes Codex Pool · Codex 账号管理

在 Hermes 的设置页里管理网关上的 `openai-codex` 账号池。无需再起一个服务，也不需要把 OAuth 凭据复制到每台设备。

- **主备顺序**：设为主用、上移、下移。区分配置顺序、冷却状态和预计下次首选；只有 `fill_first` 支持调序。调序不强制换绑已在运行的会话。
- **额度**：按账号显示剩余比例和设备本地时区的重置时间。只展示 OpenAI 实际返回的窗口，网关缓存约一分钟；读取失败不刷新令牌，也不重置冷却。
- **账号管理**：通过 OpenAI 设备码追加不同的账号，或确认后移除 Hermes 中的登录。防止移除最后一个账号或唯一可用账号。移除可能影响正在使用这个登录的请求，不等于注销 OpenAI 账号。
- **多端共享**：打开页面时从同一个网关读取，收到更新通知后重新拉取；另有前台 15 秒轮询和重新聚焦刷新。旧列表上的操作会被拒绝，刷新后再试。

## 安装

针对 Hermes Agent **v1.1.1** 的统一插件包，使用默认配置 `default`。只在自己信任的单用户网关上安装。插件使用了 Hermes 的内部账号池和 OAuth 接口，升级 Hermes 后请先在测试环境验证兼容性。

### 网关（一次）

先审阅代码和提交，在目标网关的默认配置下运行：

```sh
hermes plugins install --enable Loong-OvO/hermes-codex-pool
hermes plugins doctor hermes-codex-pool
```

建议在 `install` 后加 `--ref` 和审阅过的完整 40 位提交 SHA，锁定版本。网关需要支持插件 API 和 Webapp。插件不提供单独的 HTTP 服务，也不需要在客户端填写 API Key。

### 网页版

重新加载 Webapp，进入 **设置 → 插件 → 管理插件**（部分版本在「能力 → 插件」）。找到 `hermes-codex-pool`，打开 **桌面** 开关，再进入 **设置 → 插件 → Codex 账号管理**。网关提供网页端代码，首次启用的选择保存在当前浏览器，不会覆盖其他设备的开关。

### 原生 Hermes Desktop 连接远程网关

在需要使用的电脑上选 **从 Git 安装**，填 `https://github.com/Loong-OvO/hermes-codex-pool`，**只勾选桌面目标**，安装后开启它。不要在远端重复安装 Agent 部分。不同设备连到同一个网关才共享账号池；插件本身不会跨设备自动安装。未提供适用于独立手机应用的安装包。

## 安全与限制

- 后端由 Hermes 挂载在已鉴权的 `/api/plugins/hermes-codex-pool/` 下，限默认配置。能以该网关身份访问插件的人能管理账号池，请保护好网关登录。不要单独暴露路由或在多人共享网关上使用。
- 数据源是 Hermes 自己的凭据存储，不另建凭据文件。列表只返回池条目标识、脱敏提示、方案和状态，不返回原始标签或访问、刷新令牌。方案来自令牌中的显示信息，不是订阅凭证。
- 额度仅查询官方 Codex 端点。冷却和「下次首选」来自本地池状态，不保证下一条消息一定使用对应账号，已有会话绑定、实际限额及后续请求都会影响选择。
- 添加时只在 `https://auth.openai.com/codex/device` 完成授权，不对外分享短期设备码。请使用另一个账号；重复授权可能使原登录失效。停止时请点「取消添加」，仅关闭页面不代表已取消网关的等待。
- 禁用：在插件管理中关闭桌面部分，网关执行 `hermes plugins disable hermes-codex-pool`。这不会恢复以前的账号排序，也不会删除账号。已加载的路由是否即时卸载取决于 Hermes 版本。

## 开发与测试

`dashboard/plugin_api.py` 为 FastAPI 路由；`desktop/plugin.js` 为无需打包的 ESM，React 和组件由 Hermes Plugin SDK 提供。无模型工具、无额外推理进程。

在能导入 Hermes 源码、FastAPI 和 httpx 的 Python 3.11+ 环境中，进入仓库执行：

```sh
python -B tests/test_pool.py
node --input-type=module --check < desktop/plugin.js
hermes plugins validate . --json
```

测试进程会创建并核对临时 HOME，使用虚构的池条目。额度和设备授权使用模拟响应，不会登录真实账号。集成测试请使用独立网关，不要用生产账号验证删除或换号。
