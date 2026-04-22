// 打包器：汇总编译结果，生成 app-service.js、app-view.js、app.css、app.json
const fs = require('fs');
const path = require('path');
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
  if (!/Page\s*\(/.test(jsCode)) {
    return jsCode;
  }
  const replacedStart = jsCode.replace(/Page\s*\(/, 'Page(Object.assign({ render }, ');
  const trailingMatch = replacedStart.match(/(\s*)$/);
  const trailing = trailingMatch ? trailingMatch[1] : '';
  const body = trailing ? replacedStart.slice(0, -trailing.length) : replacedStart;
  if (!body.endsWith('});')) {
    return replacedStart;
  }
  return `${body.slice(0, -3)}}));${trailing}`;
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
  let appView = '';
  let appCss = '';
  const appJson = {
    pages: orderedPages.map((page) => `pages/${page}`)
  };
  const pageScripts = {};
  const pageRenders = {};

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
      render = compileWxml(wxml);
    }
    // WXSS
    let css = '';
    if (pageFiles.wxss) {
      const wxss = fs.readFileSync(pageFiles.wxss, 'utf-8');
      css = compileWxss(wxss, `.page-${page}`);
    }
    // 注入 render 到 Page 配置
    if (js && render) {
      pageScripts[page] = `// pages/${page}.js\n${render}\n${injectRenderIntoPage(js)}\n`;
    } else if (js) {
      pageScripts[page] = `// pages/${page}.js\n${js}\n`;
    }

    if (render) {
      pageRenders[page] = `// pages/${page}.render.js\n${render}\n`;
    }
    if (css) {
      appCss += `/* pages/${page}.wxss */\n${css}\n`;
    }
  });

  if (entryPage && pageScripts[entryPage]) {
    appService = pageScripts[entryPage];
  }
  if (entryPage && pageRenders[entryPage]) {
    appView = pageRenders[entryPage];
  }

  // 3. 输出到 dist 目录
  if (!fs.existsSync(distDir)) fs.mkdirSync(distDir);
  fs.rmSync(distPagesDir, { recursive: true, force: true });
  fs.mkdirSync(distPagesDir, { recursive: true });

  Object.keys(pageScripts).forEach((page) => {
    fs.writeFileSync(path.join(distPagesDir, `${page}.js`), pageScripts[page], 'utf-8');
  });

  fs.writeFileSync(path.join(distDir, 'app-service.js'), appService, 'utf-8');
  fs.writeFileSync(path.join(distDir, 'app-view.js'), appView, 'utf-8');
  fs.writeFileSync(path.join(distDir, 'app.css'), appCss, 'utf-8');
  fs.writeFileSync(path.join(distDir, 'app.json'), JSON.stringify(appJson, null, 2), 'utf-8');
  console.log('打包完成，产物已输出到 dist/');
}

// CLI 用法：node scripts/bundler.js
if (require.main === module) {
  bundle();
}

module.exports = { bundle };
