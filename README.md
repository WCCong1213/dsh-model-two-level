# dsh-model-two-level

把输入框旁边的模型选择器改成两级：先选模式（WorkBuddy / 豆包 / DeepSeek 账号 …），点进去再选该模式的模型。原来的做法是把所有模式的模型摊成一张长表。

## 它做了什么

- 向 `conversation.input.model` 这个 `single` 槽注册自己的组件，`priority: -100`（比内置的 `0` 更小，所以接管该位）。
- 数据仍走官方的会话级目录服务 `ctx.modelDirectories`（`/model` 弹窗用的同一份），所以两处选择的当前值始终一致，切换后立即生效。
- 推理强度：当前模型有 reasoning 元数据时，一级菜单底部会多一行「推理强度」，点进去选等级；选模型时自动带上该模型的默认强度。
- 渠道能力标注：一级菜单里 `doubao`（豆包工作模式）那一行固定显示「仅文字，不能看图片」。该插件逆向的是豆包网页聊天协议，请求体只构造文字块，所以它列出的所有模型（包括与 WorkBuddy 同名的 DeepSeek V4.1 Flash）都不能收图。标注是为了避免同名模型选错通道。
- 拿不到目录服务时不注册，保持内置选择器原样（不会把选择器弄没）。

## 已知取舍

- 内置选择器里由其它插件挂进 `conversation.input.model.label`（模型名角标）的内容，在这个新菜单里不会显示——它渲染在内置组件内部，接管整个位就不再渲染内置组件。
- `conversation.input.model.options`（agent-team 的「智能团队」开关）已在本菜单里重做：读同一个 `agentTeam` 投影、调同一个 `remote.agentTeams.setEnabled`。差别只有一点：关闭时不弹原来的二次确认浮层，直接关。
- `/model` 命令弹窗不受影响，仍是原版。

## 文件

- `client.js`：浏览器端，单文件、无需构建（`window.__ModuleLoader__.load`）。
- `index.js`：宿主端，只提供验活路由。
  - `GET /dsh-model-two-level/status` → 版本 + 浏览器端上报的挂载记录
  - `POST /dsh-model-two-level/alive` → 浏览器端 apply 时上报一次
- `test/state.cjs`：jsdom + 真 React 的状态机测试（`node test/state.cjs`）。

## 启用与回退

- 装：`plugin_manager install_bundle <本目录绝对路径>`（会写 `link:` 依赖 + `dsh.profile.bundles`）。
- 宿主要重启才认新插件；客户端改动刷新页面即可。
- 回退：Plugins 页停用它，或从 `package.json` 的 `dependencies` 与 `dsh.profile.bundles` 各删一行后 `pnpm install`。
