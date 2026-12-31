import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const version = pkg.version || '1.0.2';
const includeRuntime = !process.argv.includes('--no-runtime');
const platformTag = process.platform === 'win32' ? 'win' : process.platform;
const archTag = process.arch;
const releaseName = `prompt-forge-v${version}-${platformTag}-${archTag}${includeRuntime ? '-standalone' : '-lite'}`;

const distDir = path.join(ROOT, 'dist');
const stageDir = path.join(distDir, releaseName);
const appDir = path.join(stageDir, 'app');
const runtimeDir = path.join(stageDir, 'runtime');
const zipPath = path.join(distDir, `${releaseName}.zip`);

const APP_ITEMS = [
  'bin',
  'src',
  'public',
  'skills',
  'node_modules',
  'package.json',
  'package-lock.json'
];

const ROOT_ITEMS = [
  'start.bat',
  'guide.bat',
  'start.sh',
  'README.md'
];

if (!fs.existsSync(path.join(ROOT, 'node_modules'))) {
  console.error('错误: 未找到 node_modules，请先运行 npm install');
  process.exit(1);
}

fs.mkdirSync(distDir, { recursive: true });
fs.rmSync(stageDir, { recursive: true, force: true });
fs.rmSync(zipPath, { force: true });
fs.mkdirSync(appDir, { recursive: true });

console.log(`正在构建 ${releaseName}...`);
console.log(`- 目录结构: 根目录仅保留启动脚本，应用代码收纳至 app/，用户数据写入 data/`);

// 1. Copy app files into stage/app/
for (const item of APP_ITEMS) {
  const srcPath = path.join(ROOT, item);
  if (!fs.existsSync(srcPath)) continue;
  fs.cpSync(srcPath, path.join(appDir, item), { recursive: true });
}

// 2. Copy root launch scripts & README into stage/
for (const item of ROOT_ITEMS) {
  const srcPath = path.join(ROOT, item);
  if (!fs.existsSync(srcPath)) continue;
  fs.cpSync(srcPath, path.join(stageDir, item));
}

// 3. Bundle standalone Node.js runtime into stage/runtime/ so target PC needs NO local Node.js
if (includeRuntime) {
  fs.mkdirSync(runtimeDir, { recursive: true });
  const nodeBinName = process.platform === 'win32' ? 'node.exe' : 'node';
  const destNodePath = path.join(runtimeDir, nodeBinName);
  fs.copyFileSync(process.execPath, destNodePath);
  if (process.platform !== 'win32') {
    fs.chmodSync(destNodePath, 0o755);
  }
  const nodeSizeMb = (fs.statSync(destNodePath).size / (1024 * 1024)).toFixed(1);
  console.log(`- 已内置独立 Node.js 运行时 (${process.version}, ${nodeSizeMb} MB) -> runtime/${nodeBinName}`);
}

// 4. Compress into portable zip
if (process.platform === 'win32') {
  execFileSync(
    'powershell',
    [
      '-NoProfile',
      '-Command',
      `$ProgressPreference = 'SilentlyContinue'; Compress-Archive -Path '${stageDir.replaceAll("'", "''")}' -DestinationPath '${zipPath.replaceAll("'", "''")}' -Force`
    ],
    { stdio: 'inherit' }
  );
} else {
  execFileSync('zip', ['-rq', zipPath, releaseName], { cwd: distDir, stdio: 'inherit' });
}

const stat = fs.statSync(zipPath);
const sizeMb = (stat.size / (1024 * 1024)).toFixed(2);

console.log(`\n打包完成！`);
console.log(`- 独立目录: ${stageDir}`);
console.log(`- 压缩包  : ${zipPath} (${sizeMb} MB)`);
console.log(`- 运行方式: 解压后直接双击 start.bat，无需安装 Node.js、无需 npm install。\n`);
