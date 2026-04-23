# mini-compiler

用于 [MiniFramework](https://github.com/hyy12345678/MiniFramework) 的 WXML / WXSS / JS 编译工具链。

## 功能

- 将 `pages/<page>/index.wxml` 编译为 `render(data)` 函数。
- 编译 WXSS，支持简单样式作用域隔离（`.page-<name>`）与 `rpx -> px` 转换。
- 将编译后的 `render` 注入 `Page({...})`，输出运行时脚本。
- 生成应用级产物：
  - `dist/app-service.js`
  - `dist/app-view.js`
  - `dist/app.css`
  - `dist/app.json`
- 生成按页面导航脚本：
  - `dist/pages/<page>.js`
- 自动将构建产物同步到 MiniFramework 资源目录：
  - `MiniFramework/app/src/main/assets/app/`

## 项目结构

```text
mini-compiler/
  app.json                 # 源配置：pages + entryPage
  pages/
    index/
      index.js
      index.wxml
      index.wxss
    second/
      index.js
      index.wxml
      index.wxss
  scripts/
    build.js
    dev.js
    preview.js
    bundler.js
    wxml-compiler.js
    wxss-compiler.js
    sync-assets.js
  dist/                    # 构建产物（已忽略）
```

## 源配置（`app.json`）

`app.json` 是源码配置来源（不是 `dist/app.json`）。

示例：

```json
{
  "entryPage": "pages/index",
  "pages": [
    "pages/index",
    "pages/second"
  ]
}
```

- `entryPage`：决定启动时写入 `app-service.js` 的入口页。
- `pages`：控制页面顺序与生成的页面列表。

## 页面目录规范

每个页面应放在 `pages/` 下独立目录中。

推荐文件命名：

- `pages/<page>/index.js`
- `pages/<page>/index.wxml`
- `pages/<page>/index.wxss`

同时也兼容：

- `pages/<page>/<page>.js`
- `pages/<page>/<page>.wxml`
- `pages/<page>/<page>.wxss`

## 可用脚本

- `npm run build`
  - 编译全部页面
  - 生成 `dist/*`
  - 同步产物到 MiniFramework assets

- `npm run dev`
  - 监听 `pages/`
  - 文件变更后自动重编译并同步

- `npm run sync`
  - 仅将当前 `dist/*` 同步到 MiniFramework assets

- `npm run preview`
  - 输出待同步产物列表并执行同步

## 同步目标目录

默认同步目标：

`../MiniFramework/app/src/main/assets/app`

可通过环境变量覆盖目标目录：

```bash
MINI_ASSETS_DIR=/absolute/path/to/assets/app npm run sync
```

## 典型工作流

1. 在 `pages/<page>/` 下编辑页面文件。
2. 执行 `npm run build`（或 `npm run dev`）。
3. 在 MiniFramework 中构建并运行 Android 应用。

## 注意事项

- `dist/` 为自动生成目录，不建议手改。
- `dist/app.json` 由源码 `app.json` 自动生成。
