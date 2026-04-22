// WXSS 处理器：rpx → px 换算，样式作用域隔离（简化版）
const fs = require('fs');
const path = require('path');

// 默认基准宽度 750rpx = 100vw
const BASE_DEVICE_WIDTH = 750;
const DEVICE_WIDTH = 375; // 可根据实际设备宽度调整

function rpx2px(value) {
  return value.replace(/([\d.]+)rpx/g, (m, num) => {
    // 750rpx = 375px
    return Math.round((parseFloat(num) * DEVICE_WIDTH) / BASE_DEVICE_WIDTH) + 'px';
  });
}

function compileWxss(wxssContent, scope = '') {
  // rpx → px
  let css = rpx2px(wxssContent);
  // 组件级样式隔离（简单实现：加前缀）
  if (scope) {
    css = css.replace(/(^|\n)([\w\.#][^{]*){/g, (m, pre, selector) => {
      return `${pre}${scope} ${selector}{`;
    });
  }
  return css;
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
