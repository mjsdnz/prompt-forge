#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "[错误] 未检测到 Node.js，请先安装 Node.js (建议 v20+): https://nodejs.org/"
  exit 1
fi

if [ ! -d "node_modules" ]; then
  echo "[首次启动] 正在自动安装依赖..."
  npm install
fi

exec node src/server/app.js --open
