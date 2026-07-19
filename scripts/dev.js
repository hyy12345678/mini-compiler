// 开发模式入口脚本
const { bundle } = require('./bundler');
const { syncAssets } = require('./sync-assets');
const path = require('path');
let chokidar;
try {
	chokidar = require('chokidar');
} catch (e) {
	console.error('[mini-compiler] 缺少依赖：chokidar\n请运行：npm install chokidar --save-dev');
	process.exit(1);
}

console.log('mini-compiler dev mode');
bundle();
syncAssets();

const pagesDir = path.resolve(__dirname, '../pages');
const appConfigPath = path.resolve(__dirname, '../app.json');

// 监听页面源码和应用配置变更，自动打包
const watcher = chokidar.watch([pagesDir, appConfigPath], { persistent: true, ignoreInitial: true });
watcher.on('all', (event, changedPath) => {
	console.log(`[dev] 文件变更: ${event} ${changedPath}，重新编译...`);
	bundle();
	syncAssets();
});
