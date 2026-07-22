// 打包器：汇总编译结果，生成 app-service.js、app.css、app.json
const fs = require('fs');
const path = require('path');
const acorn = require('acorn');
const { compileWxml } = require('./wxml-compiler');
const { compileWxss } = require('./wxss-compiler');

const pagesDir = path.resolve(__dirname, '../pages');
const distDir = path.resolve(__dirname, '../dist');
const distPagesDir = path.join(distDir, 'pages');
const appConfigPath = path.resolve(__dirname, '../app.json');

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
  return String(pagePath).replace(/^pages\//, '').replace(/^\//, '').trim();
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
      render = compileWxml(wxml, `page-${page}`);
    }
    // WXSS
    let css = '';
    if (pageFiles.wxss) {
      const wxss = fs.readFileSync(pageFiles.wxss, 'utf-8');
      css = compileWxss(wxss, `.page-${page}`, { fromFile: pageFiles.wxss, pageDir });
    }
    // 注入 render 到 Page 配置
    if (js && render) {
      pageScripts[page] = `// pages/${page}.js\n${render}\n${injectRenderIntoPage(js)}\n`;
    } else if (js) {
      pageScripts[page] = `// pages/${page}.js\n${js}\n`;
    }

    if (css) {
      appCss += `/* pages/${page}.wxss */\n${css}\n`;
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
  fs.writeFileSync(path.join(distDir, 'app.css'), appCss, 'utf-8');
  fs.writeFileSync(path.join(distDir, 'app.json'), JSON.stringify(appJson, null, 2), 'utf-8');
  console.log('打包完成，产物已输出到 dist/');
}

// CLI 用法：node scripts/bundler.js
if (require.main === module) {
  bundle();
}

module.exports = { bundle, injectRenderIntoPage };
