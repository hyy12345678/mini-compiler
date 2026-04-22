// 构建产物脚本
const { bundle } = require('./bundler');
const { syncAssets } = require('./sync-assets');

console.log('mini-compiler build mode');
bundle();
syncAssets();
