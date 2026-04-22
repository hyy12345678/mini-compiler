// WXML 编译器：将 WXML 模板编译为 render 函数
// 简化实现，仅支持 wx:if、wx:for、{{}} 插值、事件绑定
const fs = require('fs');
const path = require('path');



// 简单 WXML -> VNode(h) AST 转换（仅支持常见用法）
const parse5 = require('parse5');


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
    if (attr.name.startsWith('bind')) {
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

function compileWxml(wxmlContent) {
  const ast = parse5.parseFragment(wxmlContent);
  // 只处理第一个根节点
  const root = ast.childNodes.find(n => n.tagName);
  const body = walk(root, 'data');
  return `function render(data) { return ${body}; }`;
}

// CLI 用法：node scripts/wxml-compiler.js pages/index.wxml dist/index.render.js
if (require.main === module) {
  const [,, input, output] = process.argv;
  const wxml = fs.readFileSync(input, 'utf-8');
  const renderCode = compileWxml(wxml);
  fs.writeFileSync(output, renderCode, 'utf-8');
  console.log('WXML 编译完成:', output);
}

module.exports = { compileWxml };
