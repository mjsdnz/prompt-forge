import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const version = pkg.version || '1.0.0';
const releaseName = `prompt-forge-v${version}`;
const distDir = path.join(ROOT, 'dist');
const stageDir = path.join(distDir, releaseName);
const zipPath = path.join(distDir, `${releaseName}-portable.zip`);

const INCLUDE_ITEMS = [
  'bin',
  'src',
  'public',
  'node_modules',
  'package.json',
  'package-lock.json',
  'README.md',
  'start.bat',
  'guide.bat',
  'start.sh'
];

if (!fs.existsSync(path.join(ROOT, 'node_modules'))) {
  console.error('错误: 未找到 node_modules，请先运行 npm install');
  process.exit(1);
}

fs.mkdirSync(distDir, { recursive: true });
fs.rmSync(stageDir, { recursive: true, force: true });
fs.rmSync(zipPath, { force: true });
fs.mkdirSync(stageDir, { recursive: true });

console.log(`正在打包 ${releaseName}（免安装便携版，不含本地 data 密钥与历史）...`);

for (const item of INCLUDE_ITEMS) {
  const srcPath = path.join(ROOT, item);
  if (!fs.existsSync(srcPath)) continue;
  const destPath = path.join(stageDir, item);
  fs.cpSync(srcPath, destPath, { recursive: true });
}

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
console.log(`- 便携目录: ${stageDir}`);
console.log(`- 压缩包  : ${zipPath} (${sizeMb} MB)`);
console.log(`- 使用方式: 解压后直接双击 start.bat 即可启动并自动打开浏览器（无需再次 npm install）。\n`);
