// 开发模式入口脚本
const { bundle } = require('./bundler');
const { syncAssets } = require('./sync-assets');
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

// 监听 pages/ 目录变更，自动打包
const watcher = chokidar.watch('../pages', { persistent: true, ignoreInitial: true });
watcher.on('all', (event, path) => {
	console.log(`[dev] 文件变更: ${event} ${path}，重新编译...`);
	bundle();
	syncAssets();
});
