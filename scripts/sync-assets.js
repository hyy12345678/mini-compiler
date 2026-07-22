// 同步 mini-compiler dist 产物到 MiniFramework assets/app
const fs = require('fs');
const path = require('path');

const distDir = path.resolve(__dirname, '../dist');
const defaultAssetsDir = path.resolve(__dirname, '../../MiniFramework/app/src/main/assets/app');
const assetsDir = process.env.MINI_ASSETS_DIR
  ? path.resolve(process.env.MINI_ASSETS_DIR)
  : defaultAssetsDir;
const distPagesDir = path.join(distDir, 'pages');
const assetsPagesDir = path.join(assetsDir, 'pages');

const REQUIRED_FILES = ['app-service.js', 'app.css', 'app.css.map', 'app.json'];

function syncAssets() {
  if (!fs.existsSync(distDir)) {
    throw new Error('dist/ 不存在，请先执行 build 生成产物');
  }

  if (!fs.existsSync(assetsDir)) {
    throw new Error(`目标 assets 目录不存在: ${assetsDir}`);
  }

  REQUIRED_FILES.forEach((fileName) => {
    const src = path.join(distDir, fileName);
    const dest = path.join(assetsDir, fileName);
    if (!fs.existsSync(src)) {
      throw new Error(`缺少产物文件: ${src}`);
    }
    fs.copyFileSync(src, dest);
  });

  fs.rmSync(path.join(assetsDir, 'app-view.js'), { force: true });

  if (fs.existsSync(distPagesDir)) {
    fs.rmSync(assetsPagesDir, { recursive: true, force: true });
    fs.mkdirSync(assetsPagesDir, { recursive: true });
    const pageFiles = fs.readdirSync(distPagesDir).filter((name) => name.endsWith('.js'));
    pageFiles.forEach((name) => {
      fs.copyFileSync(path.join(distPagesDir, name), path.join(assetsPagesDir, name));
    });
    console.log(`[sync] 已同步 ${pageFiles.length} 个页面脚本到: ${assetsPagesDir}`);
  }

  console.log(`[sync] 已同步 ${REQUIRED_FILES.length} 个文件到: ${assetsDir}`);
}

if (require.main === module) {
  try {
    syncAssets();
  } catch (error) {
    console.error(`[sync] 失败: ${error.message}`);
    process.exit(1);
  }
}

module.exports = { syncAssets };
