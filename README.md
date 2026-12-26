# Hermes Codex Pool

**English** · [简体中文](README.zh-CN.md)

Choose which Codex account Hermes tries first, see how much quota is left, and manage sign-ins from **Settings → Plugins → Codex accounts**. Clients connected to the same gateway share its `openai-codex` pool. You don’t need a separate service or a copy of your OAuth credentials on every device.

## Installation

Designed for **Hermes Agent v1.1.1** and its `default` profile. Install only on a trusted, single-user gateway: anyone with access to this authenticated plugin can change the account pool. The plugin uses internal Hermes APIs. Check compatibility before upgrading Hermes.

### 1. Install on the gateway once

Review the code, then run these commands on the gateway under the default profile:

```sh
hermes plugins install --enable Loong-OvO/hermes-codex-pool
hermes plugins doctor hermes-codex-pool
```

To pin a reviewed revision, insert `--ref` followed by its full 40-character commit SHA after `install`. The gateway must support plugin APIs. You don’t need to enter an API key in the client.

### 2. Open the settings page

| Client | Setup |
| --- | --- |
| Hermes Webapp | Reload the Webapp. Under **Settings → Plugins → Manage plugins** (or **Capabilities → Plugins**), find `hermes-codex-pool` and enable **Desktop**. The gateway serves the code; each browser remembers its own switch. |
| Native Hermes Desktop with a remote gateway | On each computer that needs the UI, choose **Install from Git**, enter `https://github.com/Loong-OvO/hermes-codex-pool` and select **Desktop only**. Enable it locally. Don’t reinstall the Agent component on the gateway. |

Open **Settings → Plugins → Codex accounts**. The interface follows the Hermes display language. Chinese locales use Simplified Chinese; all other locales use English. Reset times use your device’s time zone. Installation and enablement do not sync between clients. There’s no separate mobile app package.

## Using the pool

- **Set priority.** Choose **Make primary** or move an account up or down. Reordering is available only with `fill_first`. It changes the next selection, not a conversation already bound to an account.
- **Read the status.** **Primary** means first in the configured order. **Next in line** is the account Hermes currently expects to try next. For example, if the primary is rate-limited, a backup can be next in line. This is not a guarantee about the next message.
- **Check usage.** The page shows the percentage remaining and reset time for each window OpenAI reports. A missing window is not zero quota. The gateway caches usage for one minute. A failed check does not refresh credentials or clear a cooldown.
- **Add an account.** Select **Add account → Get device code**. Sign in with a different account at [OpenAI’s device authorization page](https://auth.openai.com/codex/device). Keep the code private. The new account goes last. Signing in again with an existing account may invalidate its old login. Select **Cancel sign-in** to stop; closing the page alone does not cancel the gateway’s pending request.
- **Remove an account.** Confirm removal to forget a login in Hermes, not to delete the OpenAI account. Active requests may be interrupted. You can’t remove the last account or the only available one.
- **Work across clients.** An open page reloads the list on change notifications, on focus and every 15 seconds in the foreground. If another client changed the list first, refresh before retrying your action.

## Privacy and disabling

Hermes authenticates `/api/plugins/hermes-codex-pool/`. Don’t expose these routes separately. Credentials stay in Hermes’ own store. The UI receives pool entry IDs, masked hints, plan labels and status, not raw account labels or access and refresh tokens. Plan labels are display hints, not proof of subscription. Usage checks go only to the official Codex endpoint.

To disable the plugin, turn off **Desktop** in the plugin manager and run `hermes plugins disable hermes-codex-pool` on the gateway. This does not remove accounts or restore a previous order. Whether loaded routes unload immediately depends on the Hermes version.

## Development and tests

[`dashboard/plugin_api.py`](dashboard/plugin_api.py) exposes the FastAPI routes. [`desktop/plugin.js`](desktop/plugin.js) is plain ESM; Hermes supplies React, the Plugin SDK and the active locale. No build step, model tools or extra inference process are required.

From the repository root, use Node.js 20+ with full ICU and Python 3.11+ with Hermes, FastAPI and httpx importable:

```sh
python -B tests/test_pool.py
node --input-type=module --check < desktop/plugin.js
node --experimental-vm-modules --test tests/i18n.test.mjs
hermes plugins validate . --json
```

Python tests use a temporary home and fictional accounts. They mock usage and device authorization. Node tests check both translation catalogs, the settings title, placeholders and time formatting. Use a separate gateway for integration tests, never production accounts for removal or reordering tests.
