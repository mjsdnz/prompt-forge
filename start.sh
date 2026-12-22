#!/usr/bin/env bash
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT_DIR"

if [ -x "$ROOT_DIR/runtime/node" ]; then
  NODE_BIN="$ROOT_DIR/runtime/node"
elif command -v node >/dev/null 2>&1; then
  NODE_BIN="$(command -v node)"
else
  echo "[错误] 未检测到 Node.js，请先安装 Node.js (建议 v20+): https://nodejs.org/"
  exit 1
fi

APP_DIR="$ROOT_DIR"
if [ -f "$ROOT_DIR/app/src/server/app.js" ]; then
  APP_DIR="$ROOT_DIR/app"
  export PROMPT_FORGE_DATA_DIR="$ROOT_DIR/data"
fi

if [ ! -d "$APP_DIR/node_modules" ]; then
  echo "[首次启动] 正在自动安装依赖..."
  (cd "$APP_DIR" && npm install)
fi

exec "$NODE_BIN" "$APP_DIR/src/server/app.js" --open
