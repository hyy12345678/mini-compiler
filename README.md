# mini-compiler

用于 [MiniFramework](https://github.com/hyy12345678/MiniFramework) 的 WXML / WXSS / JS 编译工具链。

跨项目路线图、架构决策和手工验收记录由相邻的 [mini-management](../mini-management/README.md) 仓库统一维护。

## 功能

- 将 `pages/<page>/index.wxml` 编译为 `render(data)` 函数，支持单根节点、简单路径插值、同级 `wx:if` / `wx:elif` / `wx:else`、`wx:for`、`wx:for-item`、`wx:for-index`、`wx:key` 与 `bindtap` / `catchtap` / `bindlongtap` / `catchlongtap` 事件属性。
- 使用 PostCSS AST 编译 WXSS：通过 selector AST 为每个页面隔离 `.page-<name>` 作用域，并通过 value AST 执行 `rpx -> px` 转换，不会误改字符串、URL 或 `@keyframes` selector。每页 render tree 自动包裹同名 scope 节点，使页面根节点和内部节点都能命中 scoped CSS。
- 将编译后的 `render` 注入 `Page({...})`，输出运行时脚本。
- 生成应用级产物：
  - `dist/app-service.js`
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
  ],
  "tabBar": {
    "list": [
      { "pagePath": "pages/index", "text": "Home" },
      { "pagePath": "pages/second", "text": "Second" }
    ]
  }
}
```

- `entryPage`：决定启动时写入 `app-service.js` 的入口页。
- `pages`：控制页面顺序与生成的页面列表。
- `tabBar`：可选。`list` 中每个 `pagePath` 必须引用一个已声明的唯一页面；编译器会规范化路由并将 TabBar 元数据写入 `dist/app.json`。runtime 会以 WebView shell 渲染 `text`、颜色和位置，并支持缓存式 `switchTab`；图标与 Native TabBar 仍待实现。
- WXML 组件标签使用同页 JS 中声明的 `Component()` token：`<component:tap-summary title="{{title}}"></component:tap-summary>` 会引用 `TapSummary`。属性会作为 props 传递，支持 `wx:key`；组件标签暂不支持 children、slots、template/is/use 或自定义事件，并且必须显式闭合。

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
  - 监听 `pages/` 与源 `app.json`
  - 文件变更后自动重编译并同步

- `npm test`
  - 执行 WXML、WXSS 与 bundle 的编译器回归测试
  - 同时执行 `framework.js` runtime 与真实 `renderer.html` 的 jsdom DOM 回归（HTML/CSS、六类 patch、事件冒泡/catch、dataset、longtap）
  - 当前共 61 项测试，包含 tabBar manifest 校验、WebView shell 渲染/点击、WXML 组件标签 token/props/key/children 诊断及其 framework runtime 集成，以及 `switchTab` 的首次加载、缓存恢复、detail 清理、无副作用重选和输入校验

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
- WXML 当前必须只有一个根元素；空模板和多根模板会报编译错误。
- 插值与条件支持经 AST 白名单校验的路径、字面量、`!`/正负号、算术/比较/逻辑运算和三元表达式；函数调用、赋值、计算属性与 `__proto__` / `constructor` / `prototype` 访问会报编译错误。template/is/use 暂未实现。
- 通过 bundler 编译页面时，WXML001-WXML005 诊断会附带相对 `.wxml` 路径及行列，例如 `[pages/index/index.wxml:2:9]`；`WXML005` 用于组件标签名称无效或组件 children 尚不受支持的情况。
- 页面不需要手动添加 `.page-<name>` class；编译器会为页面 WXML 根树生成稳定的 scope wrapper。
- WXSS `@import` 仅支持当前页面目录及其子目录中的相对 `.wxss` 文件；越界、绝对/远程路径和循环依赖会报编译错误。
- 构建会生成 `dist/app.css.map` 并同步到 Android assets；内联 CSS 使用 `file:///android_asset/app/app.css.map` 注释，以便 WebView DevTools 映射回原始 `.wxss`。CSS nesting 尚未实现。
