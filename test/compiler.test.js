const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const { bundle, injectRenderIntoPage } = require('../scripts/bundler');
const { compileWxml } = require('../scripts/wxml-compiler');
const { compileWxss } = require('../scripts/wxss-compiler');

const compilerDir = path.resolve(__dirname, '..');
const distDir = path.join(compilerDir, 'dist');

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
});

test('WXML rejects empty and multi-root templates with diagnostics', () => {
  assert.throws(() => compileWxml('  '), /WXML001: 模板必须包含一个根元素/);
  assert.throws(
    () => compileWxml('<view></view><view></view>'),
    /WXML002: 当前仅支持一个根元素/
  );
});

test('WXML rejects unsupported directives and complex expressions', () => {
  assert.throws(() => compileWxml('<view wx:else></view>'), /WXML003: 不支持的指令: wx:else/);
  assert.throws(
    () => compileWxml('<view>{{title + subtitle}}</view>'),
    /WXML004: 文本节点 仅支持简单路径表达式: title \+ subtitle/
  );
});

test('WXSS scopes selectors and converts rpx values', () => {
  const css = compileWxss('.title { margin: 32rpx; }', '.page-index');

  assert.match(css, /\.page-index \.title/);
  assert.match(css, /margin: 16px/);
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

test('bundle emits the configured entry page and injects its render function', () => {
  bundle();

  const manifest = JSON.parse(fs.readFileSync(path.join(distDir, 'app.json'), 'utf8'));
  const entryScript = fs.readFileSync(path.join(distDir, 'app-service.js'), 'utf8');

  assert.deepEqual(manifest, {
    entryPage: 'pages/index',
    pages: ['pages/index', 'pages/second']
  });
  assert.match(entryScript, /function render\(data\)/);
  assert.match(entryScript, /"class": "page-index"/);
  assert.match(entryScript, /Page\(Object\.assign\(\{ render \},/);
  assert.equal(fs.existsSync(path.join(distDir, 'app-view.js')), false);
});