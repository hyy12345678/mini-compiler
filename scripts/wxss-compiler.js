const fs = require('fs');
const path = require('path');
const autoprefixer = require('autoprefixer');
const postcss = require('postcss');
const selectorParser = require('postcss-selector-parser');
const valueParser = require('postcss-value-parser');

const BASE_DEVICE_WIDTH = 750;
const DEVICE_WIDTH = 375;

function convertRpx(value) {
  const parsedValue = valueParser(value);
  parsedValue.walk((node) => {
    if (node.type === 'function' && node.value.toLowerCase() === 'url') {
      return false;
    }
    if (node.type !== 'word') {
      return undefined;
    }

    const match = /^(-?(?:\d+\.?\d*|\.\d+))rpx$/i.exec(node.value);
    if (match) {
      node.value = `${Math.round((Number(match[1]) * DEVICE_WIDTH) / BASE_DEVICE_WIDTH)}px`;
    }
    return undefined;
  });
  return parsedValue.toString();
}

function isKeyframesRule(rule) {
  let parent = rule.parent;
  while (parent) {
    if (parent.type === 'atrule' && /(^|-)keyframes$/i.test(parent.name)) {
      return true;
    }
    parent = parent.parent;
  }
  return false;
}

function scopeRule(rule, scope) {
  const scopeRoot = selectorParser().astSync(scope);
  const scopeNodes = scopeRoot.first.nodes;
  const processor = selectorParser((selectors) => {
    selectors.each((selector) => {
      const firstNode = selector.nodes.find((node) => node.type !== 'comment' && node.type !== 'space');
      if (firstNode) {
        firstNode.spaces.before = '';
      }
      const replacesDocumentRoot = firstNode && (
        (firstNode.type === 'tag' && ['html', 'body'].includes(firstNode.value.toLowerCase())) ||
        (firstNode.type === 'pseudo' && firstNode.value === ':root')
      );
      const scopedNodes = scopeNodes.map((node) => node.clone());

      if (replacesDocumentRoot) {
        firstNode.replaceWith(...scopedNodes);
      } else {
        selector.prepend(selectorParser.combinator({ value: ' ' }));
        selector.prepend(...scopedNodes);
      }
    });
  });

  rule.selector = processor.processSync(rule.selector);
}

function parseImportPath(params, fromFile) {
  const nodes = valueParser(params).nodes.filter((node) => node.type !== 'space' && node.type !== 'comment');
  if (nodes.length !== 1 || nodes[0].type !== 'string') {
    throw new Error(`WXSS001: @import 仅支持单个相对 .wxss 路径 [${fromFile}]`);
  }

  const importPath = nodes[0].value;
  if (!importPath.endsWith('.wxss') || path.isAbsolute(importPath) || /^[a-z][a-z\d+.-]*:/i.test(importPath)) {
    throw new Error(`WXSS001: @import 必须是相对 .wxss 路径 [${fromFile}]`);
  }
  return importPath;
}

function inlineImports(root, fromFile, pageDir, importChain) {
  root.walkAtRules('import', (atRule) => {
    const importPath = parseImportPath(atRule.params, fromFile);
    const resolvedPath = path.resolve(path.dirname(fromFile), importPath);
    const relativePath = path.relative(pageDir, resolvedPath);
    if (relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
      throw new Error(`WXSS002: @import 不能超出页面目录 [${importPath}]`);
    }
    if (importChain.includes(resolvedPath)) {
      throw new Error(`WXSS003: 检测到循环 @import: ${importChain.concat(resolvedPath).join(' -> ')}`);
    }
    if (!fs.existsSync(resolvedPath)) {
      throw new Error(`WXSS004: @import 文件不存在 [${importPath}]`);
    }

    const importedRoot = postcss.parse(fs.readFileSync(resolvedPath, 'utf-8'), { from: resolvedPath });
    inlineImports(importedRoot, resolvedPath, pageDir, importChain.concat(resolvedPath));
    atRule.replaceWith(...importedRoot.nodes);
  });
}

function compileWxss(wxssContent, scope = '', options = {}) {
  const fromFile = options.fromFile ? path.resolve(options.fromFile) : null;
  const root = postcss.parse(wxssContent, { from: fromFile || undefined });

  if (fromFile) {
    inlineImports(root, fromFile, path.resolve(options.pageDir || path.dirname(fromFile)), [fromFile]);
  } else if (root.nodes.some((node) => node.type === 'atrule' && node.name === 'import')) {
    throw new Error('WXSS005: 编译包含 @import 的 WXSS 时必须提供 options.fromFile');
  }

  root.walkDecls((declaration) => {
    declaration.value = convertRpx(declaration.value);
  });

  if (scope) {
    root.walkRules((rule) => {
      if (!isKeyframesRule(rule)) {
        scopeRule(rule, scope);
      }
    });
  }

  const result = postcss([autoprefixer]).process(root, {
    from: fromFile || undefined,
    to: options.to,
    map: options.sourceMap
      ? { inline: false, annotation: false, sourcesContent: true }
      : false
  });

  if (options.sourceMap) {
    return { css: result.css, map: result.map.toJSON() };
  }
  return result.css;
}

// CLI 用法：node scripts/wxss-compiler.js pages/index.wxss dist/index.css [scope]
if (require.main === module) {
  const [,, input, output, scope] = process.argv;
  const wxss = fs.readFileSync(input, 'utf-8');
  const css = compileWxss(wxss, scope);
  fs.writeFileSync(output, css, 'utf-8');
  console.log('WXSS 编译完成:', output);
}

module.exports = { compileWxss };
