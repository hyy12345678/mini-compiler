const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { SourceMapConsumer } = require('source-map-js');
const test = require('node:test');
const vm = require('node:vm');

const { bundle, injectRenderIntoPage, normalizeTabBar } = require('../scripts/bundler');
const { compileWxml } = require('../scripts/wxml-compiler');
const { compileWxss } = require('../scripts/wxss-compiler');

const compilerDir = path.resolve(__dirname, '..');
const distDir = path.join(compilerDir, 'dist');
const frameworkRuntimePath = path.resolve(compilerDir, '../MiniFramework/framework/src/main/assets/framework.js');

test('WXML compiles interpolation, conditional rendering, and tap handlers', () => {
  const renderCode = compileWxml(
    '<view wx:if="{{visible}}" bindtap="onTap" catchtap="onCatch" bindlongtap="onLongTap"><text>{{title}}</text></view>'
  );

  assert.match(renderCode, /data\.visible/);
  assert.match(renderCode, /"bindtap": "onTap"/);
  assert.match(renderCode, /"catchtap": "onCatch"/);
  assert.match(renderCode, /"bindlongtap": "onLongTap"/);
  assert.match(renderCode, /data\.title/);
});

test('WXML can wrap a page render tree in a stable style scope', () => {
  const renderCode = compileWxml('<view class="container">content</view>', 'page-index');

  assert.match(renderCode, /h\("view", \{ "class": "page-index" \}, h\("view", \{ "class": "container" \}/);
});

test('WXML compiles wx:for with item properties and keys', () => {
  const renderCode = compileWxml(
    '<view wx:for="{{items}}" wx:key="id">{{item.name}}</view>'
  );

  assert.match(renderCode, /\(data\.items \|\| \[\]\)\.map/);
  assert.match(renderCode, /key: item\.id/);
  assert.match(renderCode, /item\.name/);
  assert.doesNotMatch(renderCode, /item\.item/);
});

test('WXML compiles token-backed component tags and rejects component children', () => {
  const renderCode = compileWxml(
    '<view><component:status-badge wx:for="{{items}}" wx:key="id" title="{{item.name}}" count="{{item.count}}"></component:status-badge></view>'
  );

  assert.match(renderCode, /h\(StatusBadge, \{ "title": item\.name, "count": item\.count, key: item\.id \}\)/);
  const StatusBadge = { component: 'status-badge' };
  const h = (type, props, ...children) => ({ type, props, children });
  const render = new Function('h', 'StatusBadge', `${renderCode}; return render;`)(h, StatusBadge);
  const rendered = render({ items: [{ id: 7, name: 'Ready', count: 3 }] });
  assert.equal(rendered.children[0][0].type, StatusBadge);
  assert.deepEqual(rendered.children[0][0].props, { title: 'Ready', count: 3, key: 7 });

  assert.throws(
    () => compileWxml('<component:status-badge><text>unsupported child</text></component:status-badge>'),
    /WXML005: 组件标签暂不支持 children/
  );
  assert.throws(
    () => compileWxml('<component:invalid_name />'),
    /WXML005: 组件标签名称无效/
  );
});

test('compiled component WXML expands through the framework Component runtime', () => {
  const renderCode = compileWxml(
    '<view><component:status-badge title="{{title}}"></component:status-badge></view>'
  );
  const messages = [];
  const context = {
    console: { log() {}, warn() {}, error() {} },
    __bridgePostMessage__(json) { messages.push(JSON.parse(json)); }
  };

  vm.createContext(context);
  vm.runInContext(fs.readFileSync(frameworkRuntimePath, 'utf8'), context, {
    filename: frameworkRuntimePath
  });
  vm.runInContext(`
    const StatusBadge = Component({
      properties: { title: String },
      render(data, properties) { return h('text', { class: 'badge' }, properties.title); }
    });
    ${renderCode}
    Page({ data: { title: 'Ready' }, render });
  `, context, { filename: 'compiled-component-page.js' });

  assert.equal(messages[0].method, 'renderHTML');
  assert.equal(messages[0].data.html, '<view><text class="badge">Ready</text></view>');
});

test('WXML supports custom wx:for item and index names', () => {
  const renderCode = compileWxml(
    '<view wx:for="{{items}}" wx:for-item="entry" wx:for-index="position" wx:key="id">{{position}}:{{entry.name}}</view>'
  );

  assert.match(renderCode, /\.map\(\(entry, position\) =>/);
  assert.match(renderCode, /key: entry\.id/);
  assert.match(renderCode, /position/);
  assert.match(renderCode, /entry\.name/);
  assert.doesNotMatch(renderCode, /entry\.entry/);
  assert.throws(
    () => compileWxml('<view wx:for="{{items}}" wx:for-item="not-valid">x</view>'),
    /WXML003: wx:for-item 必须是合法标识符/
  );
});

test('WXML rejects empty and multi-root templates with diagnostics', () => {
  assert.throws(() => compileWxml('  '), /WXML001: 模板必须包含一个根元素/);
  assert.throws(
    () => compileWxml('<view></view><view></view>'),
    /WXML002: 当前仅支持一个根元素/
  );
});

test('WXML rejects unsupported directives and complex expressions', () => {
  assert.throws(() => compileWxml('<view><text wx:else>orphan</text></view>'), /WXML003: wx:elif\/wx:else 必须紧随/);
  assert.throws(
    () => compileWxml('<view>{{format(title)}}</view>'),
    /WXML004: 文本节点 不支持表达式类型: CallExpression/
  );
});

test('WXML diagnostics include the supplied source path and precise attribute location', () => {
  assert.throws(
    () => compileWxml('<view>\n  <text wx:if="{{format(title)}}">x</text>\n</view>', '', {
      sourcePath: 'pages/example/index.wxml'
    }),
    /WXML004: wx:if 不支持表达式类型: CallExpression \[pages\/example\/index\.wxml:2:9\]/
  );
  assert.throws(
    () => compileWxml('<view></view>\n<view></view>', '', { sourcePath: 'pages/example/index.wxml' }),
    /WXML002: 当前仅支持一个根元素 \[pages\/example\/index\.wxml:2:1\]/
  );
});

test('WXML safely compiles whitelisted expressions and rejects unsafe AST nodes', () => {
  const renderCode = compileWxml(
    '<view wx:if="{{enabled && count > 1}}" title="{{count + 1}}">{{enabled ? title + "!" : "off"}}</view>'
  );
  const h = (type, props, ...children) => ({ type, props, children });
  const render = new Function('h', `${renderCode}; return render;`)(h);

  const rendered = render({ enabled: true, count: 2, title: 'ready' });
  assert.equal(rendered.props.title, 3);
  assert.equal(rendered.children[0], 'ready!');
  assert.equal(render({ enabled: false, count: 2, title: 'ready' }), null);
  assert.throws(
    () => compileWxml('<view>{{title.constructor}}</view>'),
    /WXML004: 文本节点 不支持计算属性或危险属性访问/
  );
  assert.throws(
    () => compileWxml('<view>{{items[0]}}</view>'),
    /WXML004: 文本节点 不支持计算属性或危险属性访问/
  );
  assert.throws(
    () => compileWxml('<view>{{count = 1}}</view>'),
    /WXML004: 文本节点 不支持表达式类型: AssignmentExpression/
  );
});

test('WXML compiles wx:if, wx:elif, and wx:else as one sibling conditional chain', () => {
  const renderCode = compileWxml(`
    <view>
      <text wx:if="{{first}}">first</text>
      <text wx:elif="{{second}}">second</text>
      <text wx:else>fallback</text>
    </view>
  `);
  const h = (type, props, ...children) => ({ type, props, children });
  const render = new Function('h', `${renderCode}; return render;`)(h);

  assert.equal(render({ first: false, second: true }).children[0].children[0], 'second');
  assert.equal(render({ first: false, second: false }).children[0].children[0], 'fallback');
  assert.throws(
    () => compileWxml('<view><text wx:else>invalid</text></view>'),
    /WXML003: wx:elif\/wx:else 必须紧随/
  );
  assert.throws(
    () => compileWxml('<view wx:elif="{{visible}}">invalid root</view>'),
    /WXML003: wx:elif\/wx:else 必须紧随/
  );
});

test('WXSS scopes selectors and converts rpx values', () => {
  const css = compileWxss('.title { margin: 32rpx; }', '.page-index');

  assert.match(css, /\.page-index \.title/);
  assert.match(css, /margin: 16px/);
});

test('WXSS scopes complex selectors without modifying strings, URLs, or keyframe selectors', () => {
  const css = compileWxss(`
    .title, button:hover, [data-kind="card"]::before { margin: -1.5rpx; content: "32rpx"; background: url("32rpx.png"); }
    @media (min-width: 600px) {
      .title:is(.active, .selected) { padding: .5rpx; }
    }
    @keyframes fade {
      from { transform: translateX(10rpx); }
      to { transform: translateX(0rpx); }
    }
  `, '.page-index');

  assert.match(css, /\.page-index \.title,\s*\.page-index button:hover,\s*\.page-index \[data-kind="card"\]::before/);
  assert.match(css, /margin: -1px/);
  assert.match(css, /padding: 0px/);
  assert.match(css, /content: "32rpx"/);
  assert.match(css, /url\("32rpx\.png"\)/);
  assert.match(css, /@media \(min-width: 600px\)\s*\{\s*\.page-index \.title:is/);
  assert.match(css, /@keyframes fade\s*\{\s*from \{ transform: translateX\(5px\)/);
  assert.doesNotMatch(css, /\.page-index from/);
});

test('WXSS inlines page-local imports and rejects unsafe or cyclic imports', (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mini-wxss-'));
  const pageDir = path.join(tempDir, 'index');
  const stylesDir = path.join(pageDir, 'styles');
  fs.mkdirSync(stylesDir, { recursive: true });
  t.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));

  const entryFile = path.join(pageDir, 'index.wxss');
  fs.writeFileSync(path.join(stylesDir, 'shared.wxss'), '.shared { width: 20rpx; }');
  fs.writeFileSync(entryFile, '@import "./styles/shared.wxss"; .page { height: 10rpx; }');

  const css = compileWxss(fs.readFileSync(entryFile, 'utf8'), '.page-index', { fromFile: entryFile, pageDir });
  assert.match(css, /\.page-index \.shared \{ width: 10px/);
  assert.match(css, /\.page-index \.page \{ height: 5px/);
  assert.doesNotMatch(css, /@import/);

  fs.writeFileSync(entryFile, '@import "../outside.wxss";');
  assert.throws(
    () => compileWxss(fs.readFileSync(entryFile, 'utf8'), '.page-index', { fromFile: entryFile, pageDir }),
    /WXSS002/
  );

  const cycleFile = path.join(stylesDir, 'cycle.wxss');
  fs.writeFileSync(entryFile, '@import "./styles/cycle.wxss";');
  fs.writeFileSync(cycleFile, '@import "../index.wxss";');
  assert.throws(
    () => compileWxss(fs.readFileSync(entryFile, 'utf8'), '.page-index', { fromFile: entryFile, pageDir }),
    /WXSS003/
  );
});

test('render injection preserves statements outside a top-level Page call', () => {
  const source = [
    "const pageName = 'index';",
    'Page({ data: { pageName } });',
    'console.log(pageName);'
  ].join('\n');
  const injected = injectRenderIntoPage(source);

  assert.match(injected, /Page\(Object\.assign\(\{ render \}, \{ data: \{ pageName \} \}\)\)/);
  assert.match(injected, /console\.log\(pageName\);/);
  assert.doesNotThrow(() => new Function(`const render = () => null; const Page = () => {}; ${injected}`));
});

test('render injection rejects ambiguous Page registrations', () => {
  assert.throws(
    () => injectRenderIntoPage('Page({}); Page({});'),
    /BUNDLE002: 每个页面脚本只能注册一次 Page\(\)/
  );
});

test('tabBar manifest entries are normalized and must reference unique pages', () => {
  assert.deepEqual(normalizeTabBar({
    color: '#666',
    selectedColor: '#1989fa',
    list: [
      { pagePath: 'pages/index', text: 'Home', iconPath: 'icons/home.png' },
      { pagePath: '/pages/second', text: 'Second' }
    ]
  }, ['index', 'second']), {
    color: '#666',
    selectedColor: '#1989fa',
    list: [
      { pagePath: 'pages/index', text: 'Home', iconPath: 'icons/home.png' },
      { pagePath: 'pages/second', text: 'Second' }
    ]
  });
  assert.equal(normalizeTabBar(null, ['index']), null);
  assert.throws(() => normalizeTabBar({ list: [] }, ['index']), /BUNDLE005/);
  assert.throws(() => normalizeTabBar({ list: [{ pagePath: 'pages/missing' }] }, ['index']), /BUNDLE007/);
  assert.throws(() => normalizeTabBar({ list: [{ pagePath: 'pages/index' }, { pagePath: 'index' }] }, ['index']), /BUNDLE008/);
});

test('bundle emits the configured entry page and injects its render function', () => {
  bundle();

  const manifest = JSON.parse(fs.readFileSync(path.join(distDir, 'app.json'), 'utf8'));
  const entryScript = fs.readFileSync(path.join(distDir, 'app-service.js'), 'utf8');

  assert.deepEqual(manifest, {
    entryPage: 'pages/index',
    pages: ['pages/index', 'pages/second', 'pages/detail'],
    tabBar: {
      color: '#667085',
      selectedColor: '#0f766e',
      backgroundColor: '#ffffff',
      borderStyle: 'black',
      list: [
        { pagePath: 'pages/index', text: 'Home' },
        { pagePath: 'pages/second', text: 'Second' }
      ]
    }
  });
  assert.match(entryScript, /function render\(data\)/);
  assert.match(entryScript, /"class": "page-index"/);
  assert.match(entryScript, /Page\(Object\.assign\(\{ render \},/);
  assert.equal(fs.existsSync(path.join(distDir, 'app-view.js')), false);

  const appCss = fs.readFileSync(path.join(distDir, 'app.css'), 'utf8');
  const appCssMap = JSON.parse(fs.readFileSync(path.join(distDir, 'app.css.map'), 'utf8'));
  assert.match(appCss, /sourceMappingURL=file:\/\/\/android_asset\/app\/app\.css\.map/);
  assert.equal(appCssMap.file, 'app.css');
  assert.ok(appCssMap.sources.some((source) => source.endsWith('pages/index/index.wxss')));
  assert.ok(appCssMap.sourcesContent.some((source) => source.includes('.container')));
  const consumer = new SourceMapConsumer(appCssMap);
  let hasOriginalWxssMapping = false;
  consumer.eachMapping((mapping) => {
    hasOriginalWxssMapping ||= mapping.source && mapping.source.endsWith('.wxss') && mapping.originalLine > 0;
  });
  assert.equal(hasOriginalWxssMapping, true);
});