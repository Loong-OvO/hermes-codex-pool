# Hermes Codex Pool · Codex 账号管理

[English](README.md) · **简体中文**

在 **设置 → 插件 → Codex 账号管理** 里选择优先使用的 Codex 账号、查看剩余额度、添加或移除登录。连接到同一个网关的客户端共享 `openai-codex` 账号池，不用额外部署服务，也不需要把 OAuth 凭据复制到每台设备。

## 安装

适用于 **Hermes Agent v1.1.1** 的 `default` 配置。能通过网关认证并访问插件的人也能管理账号池，因此请只在可信的单用户网关上安装。插件调用了 Hermes 内部接口，升级 Hermes 前请先验证兼容性。

### 1. 网关只需安装一次

先审阅源码，再在目标网关的默认配置下运行：

```sh
hermes plugins install --enable Loong-OvO/hermes-codex-pool
hermes plugins doctor hermes-codex-pool
```

要锁定已审阅的版本，在 `install` 后加入 `--ref` 和完整的 40 位提交 SHA。网关需要支持插件 API。客户端不需要填写 API Key。

### 2. 打开设置页

| 客户端 | 操作 |
| --- | --- |
| Hermes 网页版 | 刷新 Webapp，在 **设置 → 插件 → 管理插件**（部分版本在「能力 → 插件」）找到 `hermes-codex-pool`，打开 **桌面** 开关。网页代码由网关提供，每个浏览器单独记住开关状态。 |
| 连接远程网关的原生 Hermes Desktop | 在需要使用的电脑上选择 **从 Git 安装**，填入 `https://github.com/Loong-OvO/hermes-codex-pool`，**只勾选桌面目标**，安装后在本机启用。不要在网关重复安装 Agent 部分。 |

进入 **设置 → 插件 → Codex 账号管理**。界面跟随 Hermes 的显示语言：中文环境显示简体中文，其余语言显示英文。重置时间按设备本地时区显示。插件安装和启用开关不会跨端同步，也没有独立的手机应用安装包。

## 使用账号池

- **调整主备**：点击「设为主用」，或逐个上移、下移。只有 `fill_first` 策略支持固定排序。调整会在下次选择账号时生效，不强制切换已有会话。
- **看懂状态**：「主用」表示排在列表首位，「下次首选」表示按当前状态预计会优先尝试的账号。例如，主用账号触发限额时，备用账号可能成为下次首选。这不保证下一条消息一定使用该账号。
- **查看额度**：按 OpenAI 实际返回的额度窗口显示剩余百分比和重置时间。没显示某个窗口不代表额度为零。网关缓存查询结果一分钟，读取失败不会刷新凭据或清除冷却状态。
- **添加账号**：点击「添加账号 → 获取设备码」，使用另一个账号在 [OpenAI 官方设备授权页](https://auth.openai.com/codex/device) 登录。请勿分享设备码。新账号排在末尾，重复授权已有账号可能让原登录失效。要停止授权，请点「取消添加」；仅关闭页面不会取消网关正在等待的授权。
- **移除账号**：确认后仅移除 Hermes 中保存的登录，不会注销 OpenAI 账号。正在使用这个登录的请求可能中断。不能移除最后一个账号，也不能移除唯一可用的账号。
- **跨端同步**：设置页收到变更通知或重新获得焦点时会刷新列表，前台另有 15 秒轮询。其他客户端先一步修改列表时，请刷新后再操作。

## 隐私与停用

`/api/plugins/hermes-codex-pool/` 由 Hermes 负责鉴权，请勿单独暴露这些路由。凭据保存在 Hermes 自己的存储中。前端接收池条目标识、脱敏提示、套餐和状态，不接收原始账号标签、访问令牌或刷新令牌。套餐仅供识别，不是订阅凭证。额度只向官方 Codex 端点查询。

停用时，在插件管理中关闭「桌面」，并在网关执行 `hermes plugins disable hermes-codex-pool`。这不会删除账号，也不会恢复之前的排序。已加载的路由是否立即卸载取决于 Hermes 版本。

## 开发与测试

[`dashboard/plugin_api.py`](dashboard/plugin_api.py) 提供 FastAPI 路由；[`desktop/plugin.js`](desktop/plugin.js) 是无需打包的 ESM，React、插件 SDK 和当前语言由 Hermes 提供。插件不注册模型工具，也不启动额外的推理进程。

使用包含完整 ICU 的 Node.js 20+，以及能导入 Hermes、FastAPI 和 httpx 的 Python 3.11+ 环境，在仓库根目录运行：

```sh
python -B tests/test_pool.py
node --input-type=module --check < desktop/plugin.js
node --experimental-vm-modules --test tests/i18n.test.mjs
hermes plugins validate . --json
```

Python 测试使用临时 HOME 和虚构账号，额度与设备授权使用模拟响应。Node 测试检查双语词条、设置页标题、动态参数和时间格式。集成测试请使用隔离网关，不要用生产账号测试移除或换号。
