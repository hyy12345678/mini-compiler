// WXML 编译器：将 WXML 模板编译为 render 函数
// 简化实现，仅支持 wx:if、wx:for、{{}} 插值、事件绑定
const fs = require('fs');
const path = require('path');
const acorn = require('acorn');



// 简单 WXML -> VNode(h) AST 转换（仅支持常见用法）
const parse5 = require('parse5');

const SUPPORTED_DIRECTIVES = new Set([
  'wx:if', 'wx:elif', 'wx:else', 'wx:for', 'wx:for-item', 'wx:for-index', 'wx:key'
]);
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
const EVENT_BINDING = /^(bind|catch)(tap|longtap)$/;
const BLOCKED_PROPERTIES = new Set(['__proto__', 'constructor', 'prototype']);

function compileError(code, message) {
  return new Error(`${code}: ${message}`);
}

function parseExpression(expression, context) {
  try {
    const ast = acorn.parseExpressionAt(expression, 0, { ecmaVersion: 'latest' });
    if (expression.slice(ast.end).trim()) {
      throw new Error('包含多余内容');
    }
    return ast;
  } catch (error) {
    throw compileError('WXML004', `${context} 表达式无效: ${expression}`);
  }
}

function assertSupportedMustaches(value, context) {
  const source = String(value);
  if (source.includes('{{') && !source.includes('}}')) {
    throw compileError('WXML004', `${context} 中的插值未闭合`);
  }
  for (const match of source.matchAll(/{{\s*([^{}]*?)\s*}}/g)) {
    parseExpression(match[1], context);
  }
}

function directiveExpression(value, directive) {
  const source = String(value).trim();
  const match = source.match(/^{{\s*([^{}]+?)\s*}}$/);
  const expression = match ? match[1] : source;
  parseExpression(expression, directive);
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
    if (attr.name === 'wx:else') {
      if (attr.value.trim()) {
        throw compileError('WXML003', 'wx:else 不能包含表达式');
      }
      return;
    }
    if (attr.name === 'wx:for-item' || attr.name === 'wx:for-index') {
      if (!IDENTIFIER.test(attr.value.trim())) {
        throw compileError('WXML003', `${attr.name} 必须是合法标识符: ${attr.value}`);
      }
      return;
    }
    if (attr.name === 'wx:if' || attr.name === 'wx:elif' || attr.name === 'wx:for' || attr.name === 'wx:key') {
      directiveExpression(attr.value, attr.name);
      return;
    }
    assertSupportedMustaches(attr.value, `属性 ${attr.name}`);
  });

  (node.childNodes || []).forEach(validateNode);
}

function stripMustache(val) {
  if (!val) return '';
  const m = val.match(/^{{\s*([^{}]+?)\s*}}$/);
  return m ? m[1] : val;
}

function isLoopIdentifier(name, forScope) {
  return forScope && (name === forScope.item || name === forScope.index);
}

function compileExpressionNode(node, scopeVar, forScope, context) {
  if (node.type === 'Literal') {
    return JSON.stringify(node.value);
  }
  if (node.type === 'Identifier') {
    return isLoopIdentifier(node.name, forScope) ? node.name : `${scopeVar}.${node.name}`;
  }
  if (node.type === 'MemberExpression') {
    if (node.computed || node.property.type !== 'Identifier' || BLOCKED_PROPERTIES.has(node.property.name)) {
      throw compileError('WXML004', `${context} 不支持计算属性或危险属性访问`);
    }
    return `${compileExpressionNode(node.object, scopeVar, forScope, context)}.${node.property.name}`;
  }
  if (node.type === 'UnaryExpression' && ['!', '+', '-'].includes(node.operator)) {
    return `(${node.operator}${compileExpressionNode(node.argument, scopeVar, forScope, context)})`;
  }
  if ((node.type === 'BinaryExpression' && ['+', '-', '*', '/', '%', '<', '<=', '>', '>=', '==', '!=', '===', '!=='].includes(node.operator))
    || (node.type === 'LogicalExpression' && ['&&', '||'].includes(node.operator))) {
    return `(${compileExpressionNode(node.left, scopeVar, forScope, context)} ${node.operator} ${compileExpressionNode(node.right, scopeVar, forScope, context)})`;
  }
  if (node.type === 'ConditionalExpression') {
    return `(${compileExpressionNode(node.test, scopeVar, forScope, context)} ? ${compileExpressionNode(node.consequent, scopeVar, forScope, context)} : ${compileExpressionNode(node.alternate, scopeVar, forScope, context)})`;
  }
  throw compileError('WXML004', `${context} 不支持表达式类型: ${node.type}`);
}

function resolveExpr(expr, scopeVar, forScope, context = 'WXML') {
  return compileExpressionNode(parseExpression(expr, context), scopeVar, forScope, context);
}

function compileAttrValue(rawValue, scopeVar, forScope) {
  const m = String(rawValue).match(/^{{\s*([^{}]+?)\s*}}$/);
  if (!m) {
    return JSON.stringify(rawValue);
  }
  return resolveExpr(m[1], scopeVar, forScope, '属性插值');
}

function buildProps(node, scopeVar, forScope, keyExpr) {
  const props = [];
  (node.attrs || []).forEach(attr => {
    if (attr.name === 'wx:if' || attr.name === 'wx:elif' || attr.name === 'wx:else'
      || attr.name === 'wx:for' || attr.name === 'wx:for-item' || attr.name === 'wx:for-index'
      || attr.name === 'wx:key') return;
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

function directiveValue(node, name) {
  const attr = (node.attrs || []).find(candidate => candidate.name === name);
  return attr ? stripMustache(attr.value.trim()) : null;
}

function isWhitespaceText(node) {
  return node.nodeName === '#text' && node.value.trim() === '';
}

function walkChildren(nodes, scopeVar, forScope) {
  const children = [];
  for (let index = 0; index < nodes.length; index++) {
    const node = nodes[index];
    if (isWhitespaceText(node)) continue;

    if (node.tagName && (directiveValue(node, 'wx:elif') !== null || directiveValue(node, 'wx:else') !== null)) {
      throw compileError('WXML003', 'wx:elif/wx:else 必须紧随 wx:if 或 wx:elif');
    }

    if (node.tagName && directiveValue(node, 'wx:if') !== null) {
      const branches = [{ node, expression: directiveValue(node, 'wx:if') }];
      let cursor = index + 1;
      while (cursor < nodes.length) {
        const candidate = nodes[cursor];
        if (isWhitespaceText(candidate)) {
          cursor++;
          continue;
        }
        if (!candidate.tagName) break;
        const elifExpression = directiveValue(candidate, 'wx:elif');
        if (elifExpression !== null) {
          branches.push({ node: candidate, expression: elifExpression });
          cursor++;
          continue;
        }
        if (directiveValue(candidate, 'wx:else') !== null) {
          branches.push({ node: candidate, expression: null });
          cursor++;
        }
        break;
      }

      let expression = 'null';
      for (let branchIndex = branches.length - 1; branchIndex >= 0; branchIndex--) {
        const branch = branches[branchIndex];
        const branchExpression = walk(branch.node, scopeVar, forScope, true);
        expression = branch.expression === null
          ? branchExpression
          : `(${resolveExpr(branch.expression, scopeVar, forScope)}) ? ${branchExpression} : ${expression}`;
      }
      children.push(expression);
      index = cursor - 1;
      continue;
    }

    const child = walk(node, scopeVar, forScope);
    if (child) children.push(child);
  }
  return children;
}

function walk(node, scopeVar = 'data', forScope = null, suppressConditional = false) {
  if (node.nodeName === '#text') {
    // 处理 {{}} 插值
    let text = node.value.replace(/{{\s*([^{}]+?)\s*}}/g, (_, expr) => {
      return `" + ${resolveExpr(expr, scopeVar, forScope, '文本节点')} + "`;
    });
    if (text.trim() === '') return null;
    return `"${text}"`;
  }
  if (!node.tagName) return null;
  // 处理属性
  let wxIf = null, wxFor = null, wxForItem = null, wxForIndex = null, wxKey = null;
  (node.attrs || []).forEach(attr => {
    if (attr.name === 'wx:if') wxIf = stripMustache(attr.value.trim());
    else if (attr.name === 'wx:for') wxFor = stripMustache(attr.value.trim());
    else if (attr.name === 'wx:for-item') wxForItem = attr.value.trim();
    else if (attr.name === 'wx:for-index') wxForIndex = attr.value.trim();
    else if (attr.name === 'wx:key') wxKey = stripMustache(attr.value.trim());
  });
  let propsStr = buildProps(node, scopeVar, forScope, null);
  // 递归 children
  let children = walkChildren(node.childNodes || [], scopeVar, forScope);
  let childrenStr = children.length ? children.join(', ') : '';
  // wx:if
  let expr = `h(${JSON.stringify(node.tagName)}, ${propsStr}${childrenStr ? ', ' + childrenStr : ''})`;
  if (wxIf && !suppressConditional) expr = `(${resolveExpr(wxIf, scopeVar, forScope)}) ? ${expr} : null`;
  // wx:for
  if (wxFor) {
    const itemName = wxForItem || 'item';
    const indexName = wxForIndex || 'idx';
    const loopScope = { item: itemName, index: indexName };
    const keyExpr = wxKey
      ? resolveExpr(wxKey, itemName, loopScope, 'wx:key')
      : `${itemName}.id`;
    const forPropsStr = buildProps(node, itemName, loopScope, keyExpr);
    expr = `(${resolveExpr(wxFor, scopeVar, forScope)} || []).map((${itemName}, ${indexName}) => ` +
      `h(${JSON.stringify(node.tagName)}, ${forPropsStr}, ` +
      `${walkChildren(node.childNodes || [], itemName, loopScope).join(', ')}` +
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
  if (directiveValue(root, 'wx:elif') !== null || directiveValue(root, 'wx:else') !== null) {
    throw compileError('WXML003', 'wx:elif/wx:else 必须紧随 wx:if 或 wx:elif');
  }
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
