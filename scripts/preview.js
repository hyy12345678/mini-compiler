// 预览推送脚本
const fs = require('fs');
const path = require('path');
const { syncAssets } = require('./sync-assets');

console.log('mini-compiler preview mode');

const distDir = path.resolve(__dirname, '../dist');
if (!fs.existsSync(distDir)) {
	console.error('请先执行 build，生成 dist/ 产物');
	process.exit(1);
}

// 推送产物到 MiniFramework assets
const files = fs.readdirSync(distDir);
console.log('即将同步以下产物到 MiniFramework assets：');
files.forEach(f => console.log('  -', f));
syncAssets();
