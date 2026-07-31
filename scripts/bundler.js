// 打包器：汇总编译结果，生成 app-service.js、app.css、app.json
const fs = require('fs');
const path = require('path');
const acorn = require('acorn');
const { SourceMapConsumer, SourceMapGenerator } = require('source-map-js');
const { compileWxml } = require('./wxml-compiler');
const { compileWxss } = require('./wxss-compiler');

const pagesDir = path.resolve(__dirname, '../pages');
const distDir = path.resolve(__dirname, '../dist');
const distPagesDir = path.join(distDir, 'pages');
const appConfigPath = path.resolve(__dirname, '../app.json');
const appCssMapPath = path.join(distDir, 'app.css.map');
const APP_CSS_SOURCE_MAP_URL = 'file:///android_asset/app/app.css.map';

function appendCssMap(generator, cssMap, generatedLineOffset) {
  const consumer = new SourceMapConsumer(cssMap);
  consumer.eachMapping((mapping) => {
    if (mapping.originalLine == null || mapping.source == null) {
      return;
    }
    generator.addMapping({
      generated: {
        line: mapping.generatedLine + generatedLineOffset,
        column: mapping.generatedColumn
      },
      original: {
        line: mapping.originalLine,
        column: mapping.originalColumn
      },
      source: mapping.source,
      name: mapping.name || undefined
    });
  });
  consumer.sources.forEach((source) => {
    const sourceContent = consumer.sourceContentFor(source, true);
    if (sourceContent != null) {
      generator.setSourceContent(source, sourceContent);
    }
  });
}

function getPageFiles(pageDir, pageName) {
  const byPageName = {
    js: path.join(pageDir, `${pageName}.js`),
    wxml: path.join(pageDir, `${pageName}.wxml`),
    wxss: path.join(pageDir, `${pageName}.wxss`)
  };
  const byIndex = {
    js: path.join(pageDir, 'index.js'),
    wxml: path.join(pageDir, 'index.wxml'),
    wxss: path.join(pageDir, 'index.wxss')
  };

  // 优先使用与目录同名文件；没有时回退到 index.*
  return {
    js: fs.existsSync(byPageName.js) ? byPageName.js : (fs.existsSync(byIndex.js) ? byIndex.js : null),
    wxml: fs.existsSync(byPageName.wxml) ? byPageName.wxml : (fs.existsSync(byIndex.wxml) ? byIndex.wxml : null),
    wxss: fs.existsSync(byPageName.wxss) ? byPageName.wxss : (fs.existsSync(byIndex.wxss) ? byIndex.wxss : null)
  };
}

function injectRenderIntoPage(jsCode) {
  let program;
  try {
    program = acorn.parse(jsCode, { ecmaVersion: 'latest', sourceType: 'script' });
  } catch (error) {
    throw new Error(`BUNDLE001: 页面 JS 语法错误: ${error.message}`);
  }

  const pageCalls = program.body
    .filter(statement => statement.type === 'ExpressionStatement')
    .map(statement => statement.expression)
    .filter(expression =>
      expression.type === 'CallExpression' &&
      expression.callee.type === 'Identifier' &&
      expression.callee.name === 'Page'
    );

  if (pageCalls.length === 0) {
    return jsCode;
  }
  if (pageCalls.length > 1) {
    throw new Error('BUNDLE002: 每个页面脚本只能注册一次 Page()');
  }

  const pageCall = pageCalls[0];
  if (pageCall.arguments.length !== 1 || pageCall.arguments[0].type !== 'ObjectExpression') {
    throw new Error('BUNDLE003: Page() 必须传入一个配置对象');
  }

  const pageConfig = pageCall.arguments[0];
  const injectedCall = `Page(Object.assign({ render }, ${jsCode.slice(pageConfig.start, pageConfig.end)}))`;
  return `${jsCode.slice(0, pageCall.start)}${injectedCall}${jsCode.slice(pageCall.end)}`;
}

function normalizePageName(pagePath) {
  if (!pagePath) return '';
  return String(pagePath).replace(/^\/+/, '').replace(/^pages\//, '').trim();
}

function loadAppConfig() {
  if (!fs.existsSync(appConfigPath)) {
    return null;
  }
  try {
    const raw = fs.readFileSync(appConfigPath, 'utf-8');
    return JSON.parse(raw);
  } catch (e) {
    throw new Error(`app.json 解析失败: ${e.message}`);
  }
}

function normalizeTabBar(tabBar, orderedPages) {
  if (tabBar == null) return null;
  if (!tabBar || typeof tabBar !== 'object' || Array.isArray(tabBar)) {
    throw new Error('BUNDLE004: tabBar 必须是对象');
  }
  if (!Array.isArray(tabBar.list) || tabBar.list.length === 0) {
    throw new Error('BUNDLE005: tabBar.list 必须包含至少一个页面');
  }
  const seenPages = new Set();
  const list = tabBar.list.map((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error('BUNDLE006: tabBar.list 项必须是对象');
    }
    const pageName = normalizePageName(item.pagePath);
    if (!orderedPages.includes(pageName)) {
      throw new Error(`BUNDLE007: tabBar 页面不存在: ${item.pagePath}`);
    }
    if (seenPages.has(pageName)) {
      throw new Error(`BUNDLE008: tabBar 页面重复: ${item.pagePath}`);
    }
    seenPages.add(pageName);
    const normalizedItem = { pagePath: `pages/${pageName}` };
    ['text', 'iconPath', 'selectedIconPath'].forEach((field) => {
      if (typeof item[field] === 'string') normalizedItem[field] = item[field];
    });
    return normalizedItem;
  });
  const normalizedTabBar = { list };
  ['color', 'selectedColor', 'backgroundColor', 'borderStyle', 'position'].forEach((field) => {
    if (typeof tabBar[field] === 'string') normalizedTabBar[field] = tabBar[field];
  });
  return normalizedTabBar;
}


function bundle() {
  // 1. 遍历 pages 子目录，收集页面
  const pageDirs = fs.readdirSync(pagesDir, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => entry.name);

  const appConfig = loadAppConfig();

  let orderedPages = pageDirs.slice();
  if (appConfig && Array.isArray(appConfig.pages) && appConfig.pages.length > 0) {
    const fromConfig = appConfig.pages
      .map(normalizePageName)
      .filter((name) => pageDirs.includes(name));
    const remaining = pageDirs.filter((name) => !fromConfig.includes(name));
    orderedPages = fromConfig.concat(remaining);
  }

  // 2. 编译各页面
  let appService = '';
  let appCss = '';
  const appCssMap = new SourceMapGenerator({ file: 'app.css' });
  const pageScripts = {};

  let entryPage = null;
  if (appConfig && appConfig.entryPage) {
    const candidate = normalizePageName(appConfig.entryPage);
    if (orderedPages.includes(candidate)) {
      entryPage = candidate;
    }
  }
  if (!entryPage && orderedPages.includes('index')) {
    entryPage = 'index';
  }
  if (!entryPage) {
    entryPage = orderedPages[0] || null;
  }

  const appJson = {
    entryPage: entryPage ? `pages/${entryPage}` : null,
    pages: orderedPages.map((page) => `pages/${page}`)
  };
  const tabBar = normalizeTabBar(appConfig && appConfig.tabBar, orderedPages);
  if (tabBar) appJson.tabBar = tabBar;

  orderedPages.forEach(page => {
    const pageDir = path.join(pagesDir, page);
    const pageFiles = getPageFiles(pageDir, page);
    if (!pageFiles.js && !pageFiles.wxml && !pageFiles.wxss) {
      return;
    }

    // JS
    let js = '';
    if (pageFiles.js) {
      js = fs.readFileSync(pageFiles.js, 'utf-8');
    }
    // WXML
    let render = '';
    if (pageFiles.wxml) {
      const wxml = fs.readFileSync(pageFiles.wxml, 'utf-8');
      render = compileWxml(wxml, `page-${page}`, {
        sourcePath: path.relative(path.resolve(__dirname, '..'), pageFiles.wxml)
      });
    }
    // WXSS
    let cssResult = null;
    if (pageFiles.wxss) {
      const wxss = fs.readFileSync(pageFiles.wxss, 'utf-8');
      cssResult = compileWxss(wxss, `.page-${page}`, {
        fromFile: pageFiles.wxss,
        pageDir,
        sourceMap: true,
        to: appCssMapPath
      });
    }
    // 注入 render 到 Page 配置
    if (js && render) {
      pageScripts[page] = `// pages/${page}.js\n${render}\n${injectRenderIntoPage(js)}\n`;
    } else if (js) {
      pageScripts[page] = `// pages/${page}.js\n${js}\n`;
    }

    if (cssResult) {
      appCss += `/* pages/${page}.wxss */\n`;
      appendCssMap(appCssMap, cssResult.map, appCss.split('\n').length - 1);
      appCss += `${cssResult.css}\n`;
    }
  });

  if (entryPage && pageScripts[entryPage]) {
    appService = pageScripts[entryPage];
  }

  // 3. 输出到 dist 目录
  if (!fs.existsSync(distDir)) fs.mkdirSync(distDir);
  fs.rmSync(distPagesDir, { recursive: true, force: true });
  fs.mkdirSync(distPagesDir, { recursive: true });

  Object.keys(pageScripts).forEach((page) => {
    fs.writeFileSync(path.join(distPagesDir, `${page}.js`), pageScripts[page], 'utf-8');
  });

  fs.rmSync(path.join(distDir, 'app-view.js'), { force: true });
  fs.writeFileSync(path.join(distDir, 'app-service.js'), appService, 'utf-8');
  fs.writeFileSync(path.join(distDir, 'app.css'), `${appCss}/*# sourceMappingURL=${APP_CSS_SOURCE_MAP_URL} */\n`, 'utf-8');
  fs.writeFileSync(appCssMapPath, appCssMap.toString(), 'utf-8');
  fs.writeFileSync(path.join(distDir, 'app.json'), JSON.stringify(appJson, null, 2), 'utf-8');
  console.log('打包完成，产物已输出到 dist/');
}

// CLI 用法：node scripts/bundler.js
if (require.main === module) {
  bundle();
}

module.exports = { bundle, injectRenderIntoPage, normalizeTabBar };
