import { spawn } from 'node:child_process';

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

  const args = (Array.isArray(provider.args) ? provider.args : []).map((a) =>
    interpolateArg(a, vars)
  );
  const inputMode = provider.inputMode === 'args' ? 'args' : 'stdin';
  const stdinText = inputMode === 'stdin' ? fullPrompt : null;
  const timeoutMs = request.timeoutMs || provider.timeoutMs || 120000;

  let result;
  try {
    result = await spawnOnce(provider.command, args, stdinText, timeoutMs, false);
  } catch (err) {
    // On Windows, npm/global CLI shims are often .cmd files
    if (process.platform === 'win32' && err.code === 'ENOENT' && !/\.(exe|cmd|bat)$/i.test(provider.command)) {
      try {
        result = await spawnOnce(`${provider.command}.cmd`, args, stdinText, timeoutMs, true);
      } catch (retryErr) {
        throw new Error(`无法启动本地命令 "${provider.command}": ${retryErr.message}（请确认已安装并在 PATH 中）`);
      }
    } else {
      throw new Error(`无法启动本地命令 "${provider.command}": ${err.message}`);
    }
  }

  if (result.code !== 0) {
    const errMsg = (result.stderr || result.stdout || '').trim();
    throw new Error(
      `本地命令 "${provider.command}" 退出码 ${result.code}${errMsg ? `: ${errMsg.slice(0, 400)}` : ''}`
    );
  }

  const content = result.stdout.trim();
  if (!content) {
    throw new Error(`本地命令 "${provider.command}" 没有输出内容`);
  }

  return {
    content,
    model: vars.model || provider.command
  };
}
