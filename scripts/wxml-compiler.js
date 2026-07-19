// WXML 编译器：将 WXML 模板编译为 render 函数
// 简化实现，仅支持 wx:if、wx:for、{{}} 插值、事件绑定
const fs = require('fs');
const path = require('path');



// 简单 WXML -> VNode(h) AST 转换（仅支持常见用法）
const parse5 = require('parse5');

const SUPPORTED_DIRECTIVES = new Set(['wx:if', 'wx:for', 'wx:key']);
const SIMPLE_PATH = /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/;
const EVENT_BINDING = /^(bind|catch)(tap|longtap)$/;

function compileError(code, message) {
  return new Error(`${code}: ${message}`);
}

function assertSupportedExpression(expression, context) {
  if (!SIMPLE_PATH.test(expression)) {
    throw compileError('WXML004', `${context} 仅支持简单路径表达式: ${expression}`);
  }
}

function assertSupportedMustaches(value, context) {
  const source = String(value);
  if (source.includes('{{') && !source.includes('}}')) {
    throw compileError('WXML004', `${context} 中的插值未闭合`);
  }
  for (const match of source.matchAll(/{{\s*([^{}]*?)\s*}}/g)) {
    assertSupportedExpression(match[1], context);
  }
}

function directiveExpression(value, directive) {
  const source = String(value).trim();
  const match = source.match(/^{{\s*([^{}]+?)\s*}}$/);
  const expression = match ? match[1] : source;
  assertSupportedExpression(expression, directive);
  return expression;
}

function validateNode(node) {
  if (node.nodeName === '#text') {
    assertSupportedMustaches(node.value, '文本节点');
    return;
  }
  if (!node.tagName) return;

  (node.attrs || []).forEach(attr => {
    if (attr.name.startsWith('wx:') && !SUPPORTED_DIRECTIVES.has(attr.name)) {
      throw compileError('WXML003', `不支持的指令: ${attr.name}`);
    }
    if (attr.name === 'wx:if' || attr.name === 'wx:for' || attr.name === 'wx:key') {
      directiveExpression(attr.value, attr.name);
      return;
    }
    assertSupportedMustaches(attr.value, `属性 ${attr.name}`);
  });

  (node.childNodes || []).forEach(validateNode);
}

function stripMustache(val) {
  // 去除 {{}} 并返回变量名
  if (!val) return '';
  const m = val.match(/^{{\s*([\w.]+)\s*}}$/);
  return m ? m[1] : val;
}

function resolveExpr(expr, scopeVar, forScope) {
  if (expr === 'idx' || expr.startsWith('idx.')) {
    return expr;
  }
  if (forScope && (expr === forScope || expr.startsWith(forScope + '.'))) {
    return expr;
  }
  return `${scopeVar}.${expr}`;
}

function compileAttrValue(rawValue, scopeVar, forScope) {
  const m = String(rawValue).match(/^{{\s*([\w.]+)\s*}}$/);
  if (!m) {
    return JSON.stringify(rawValue);
  }
  return resolveExpr(m[1], scopeVar, forScope);
}

function buildProps(node, scopeVar, forScope, keyExpr) {
  const props = [];
  (node.attrs || []).forEach(attr => {
    if (attr.name === 'wx:if' || attr.name === 'wx:for' || attr.name === 'wx:key') return;
    if (EVENT_BINDING.test(attr.name)) {
      props.push(`${JSON.stringify(attr.name)}: ${JSON.stringify(attr.value)}`);
      return;
    }
    props.push(`${JSON.stringify(attr.name)}: ${compileAttrValue(attr.value, scopeVar, forScope)}`);
  });
  if (keyExpr) {
    props.push(`key: ${keyExpr}`);
  }
  return props.length ? `{ ${props.join(', ')} }` : 'null';
}

function walk(node, scopeVar = 'data', forScope = null) {
  if (node.nodeName === '#text') {
    // 处理 {{}} 插值
    let text = node.value.replace(/{{\s*([\w.]+)\s*}}/g, (_, expr) => {
      return `" + ${resolveExpr(expr, scopeVar, forScope)} + "`;
    });
    if (text.trim() === '') return null;
    return `"${text}"`;
  }
  if (!node.tagName) return null;
  // 处理属性
  let wxIf = null, wxFor = null, wxKey = null;
  (node.attrs || []).forEach(attr => {
    if (attr.name === 'wx:if') wxIf = stripMustache(attr.value.trim());
    else if (attr.name === 'wx:for') wxFor = stripMustache(attr.value.trim());
    else if (attr.name === 'wx:key') wxKey = stripMustache(attr.value.trim());
  });
  let propsStr = buildProps(node, scopeVar, forScope, null);
  // 递归 children
  let children = (node.childNodes || []).map(child => walk(child, scopeVar, forScope)).filter(Boolean);
  let childrenStr = children.length ? children.join(', ') : '';
  // wx:if
  let expr = `h(${JSON.stringify(node.tagName)}, ${propsStr}${childrenStr ? ', ' + childrenStr : ''})`;
  if (wxIf) expr = `(${scopeVar}.${wxIf}) ? ${expr} : null`;
  // wx:for
  if (wxFor) {
    // for 作用域变量名为 item
    const keyExpr = `item.${wxKey || 'id'}`;
    const forPropsStr = buildProps(node, 'item', 'item', keyExpr);
    expr = `(${scopeVar}.${wxFor} || []).map((item, idx) => ` +
      `h(${JSON.stringify(node.tagName)}, ${forPropsStr}, ` +
      `${(node.childNodes || []).map(child => walk(child, 'item', 'item')).filter(Boolean).join(', ')}` +
      `))`;
  }
  return expr;
}

function compileWxml(wxmlContent, scopeClass = '') {
  const ast = parse5.parseFragment(wxmlContent);
  const roots = ast.childNodes.filter(n => n.tagName);
  if (roots.length === 0) {
    throw compileError('WXML001', '模板必须包含一个根元素');
  }
  if (roots.length > 1) {
    throw compileError('WXML002', '当前仅支持一个根元素');
  }

  const root = roots[0];
  validateNode(root);
  const body = walk(root, 'data');
  const scopedBody = scopeClass
    ? `h("view", { "class": ${JSON.stringify(scopeClass)} }, ${body})`
    : body;
  return `function render(data) { return ${scopedBody}; }`;
}

// CLI 用法：node scripts/wxml-compiler.js pages/index.wxml dist/index.render.js
if (require.main === module) {
  const [,, input, output, scopeClass] = process.argv;
  const wxml = fs.readFileSync(input, 'utf-8');
  const renderCode = compileWxml(wxml, scopeClass);
  fs.writeFileSync(output, renderCode, 'utf-8');
  console.log('WXML 编译完成:', output);
}

module.exports = { compileWxml };
