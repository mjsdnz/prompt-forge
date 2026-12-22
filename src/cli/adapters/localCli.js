import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { resolveExecutable } from '../../config/detect.js';

function stripAnsi(text) {
  // Strip CSI & OSC terminal escape sequences emitted by interactive/colored CLIs
  return String(text || '')
    .replace(/\x1B\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/\x1B\][^\x07]*(?:\x07|\x1B\\)/g, '');
}

function buildFullPrompt(request) {
  const parts = [];
  if (request.system) {
    parts.push(`[System Instructions]\n${request.system}`);
  }
  if (Array.isArray(request.messages) && request.messages.length > 0) {
    for (const msg of request.messages) {
      const label = msg.role === 'assistant' ? 'Assistant' : 'User';
      parts.push(`[${label}]\n${msg.content}`);
    }
  } else if (request.prompt) {
    parts.push(request.prompt);
  }
  return parts.join('\n\n');
}

function interpolateArg(arg, vars) {
  return String(arg)
    .replaceAll('{{full_prompt}}', vars.fullPrompt)
    .replaceAll('{{prompt}}', vars.prompt)
    .replaceAll('{{system}}', vars.system)
    .replaceAll('{{model}}', vars.model);
}

/**
 * Unwraps standard npm `.cmd` shims on Windows so we can invoke `node <script.js>`
 * directly with `shell: false` (avoiding cmd.exe multiline argument corruption).
 */
function unwrapNpmCmdShim(cmdFilePath) {
  try {
    const content = fs.readFileSync(cmdFilePath, 'utf8');
    // Match `"%dp0%\node_modules\..."` or `"%~dp0\node_modules\..."`
    const match = content.match(/"%(?:~)?dp0%\\(node_modules\\[^"]+\.(?:m?js|cjs))"/i);
    if (!match) return null;
    const scriptPath = path.resolve(path.dirname(cmdFilePath), match[1]);
    if (fs.existsSync(scriptPath)) {
      return { command: process.execPath, prefixArgs: [scriptPath] };
    }
  } catch {
    // ignore and fall back to normal execution
  }
  return null;
}

function spawnOnce(command, args, stdinText, timeoutMs, useShell) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: useShell,
      windowsHide: true
    });

    let stdout = '';
    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill('SIGTERM');
        reject(new Error(`本地 CLI 执行超时（>${timeoutMs}ms）`));
      }
    }, timeoutMs);

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
    });

    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });

    child.on('error', (err) => {
      clearTimeout(timer);
      if (!settled) {
        settled = true;
        reject(err);
      }
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      if (!settled) {
        settled = true;
        resolve({ code, stdout, stderr });
      }
    });

    if (stdinText !== null && stdinText !== undefined) {
      child.stdin.write(stdinText, 'utf8');
    }
    child.stdin.end();
  });
}

export async function callLocalCli(provider, request) {
  if (!provider.command) {
    throw new Error(`本地 CLI 配置 ${provider.name} 缺少 command`);
  }

  const fullPrompt = buildFullPrompt(request);
  const vars = {
    fullPrompt,
    prompt: request.prompt || fullPrompt,
    system: request.system || '',
    model: request.model || provider.model || ''
  };

  const rawArgs = (Array.isArray(provider.args) ? provider.args : []).map((a) =>
    interpolateArg(a, vars)
  );
  const inputMode = provider.inputMode === 'args' ? 'args' : 'stdin';
  const stdinText = inputMode === 'stdin' ? fullPrompt : null;
  const timeoutMs = request.timeoutMs || provider.timeoutMs || 120000;

  // Automatically resolve executables in PATH OR Windows app install directories / AppX / IDE extensions
  const resolved = resolveExecutable(provider.command);
  let execCommand = resolved ? resolved.path : provider.command;
  let execArgs = rawArgs;
  let useShell = false;

  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(execCommand)) {
    const unwrapped = unwrapNpmCmdShim(execCommand);
    if (unwrapped) {
      execCommand = unwrapped.command;
      execArgs = [...unwrapped.prefixArgs, ...rawArgs];
      useShell = false;
    } else {
      execArgs = ['/d', '/c', execCommand, ...rawArgs];
      execCommand = 'cmd.exe';
      useShell = false;
    }
  }

  let result;
  try {
    result = await spawnOnce(execCommand, execArgs, stdinText, timeoutMs, useShell);
  } catch (err) {
    throw new Error(
      `无法启动本地命令 "${provider.command}"${resolved ? ` (${resolved.path})` : ''}: ${err.message}`
    );
  }

  if (result.code !== 0) {
    const errMsg = (result.stderr || result.stdout || '').trim();
    throw new Error(
      `本地命令 "${provider.command}" 退出码 ${result.code}${errMsg ? `: ${errMsg.slice(0, 400)}` : ''}`
    );
  }

  const content = stripAnsi(result.stdout).trim();
  if (!content) {
    throw new Error(`本地命令 "${provider.command}" 没有输出内容`);
  }

  return {
    content,
    model: vars.model || provider.command
  };
}
