import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CLI_ENTRY = path.resolve(__dirname, '..', '..', 'bin', 'ai-cli.js');

/**
 * Invokes the unified AI CLI (`bin/ai-cli.js call --stdin`) so that all AI calls
 * (whether remote APIs or local CLI tools) pass through the exact same CLI contract.
 */
export function invokeUnifiedCli(payload) {
  return new Promise((resolve, reject) => {
    const nodeFlags = process.allowedNodeEnvironmentFlags?.has('--use-system-ca')
      ? ['--use-system-ca']
      : [];
    const child = spawn(process.execPath, [...nodeFlags, CLI_ENTRY, 'call', '--stdin'], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: process.env,
      windowsHide: true
    });

    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
    });

    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });

    child.on('error', (err) => {
      reject(new Error(`启动统一 CLI 接口失败: ${err.message}`));
    });

    child.on('close', (code) => {
      const trimmed = stdout.trim();
      if (!trimmed) {
        return reject(
          new Error(`统一 CLI 未返回数据 (exit ${code})${stderr ? `: ${stderr.trim()}` : ''}`)
        );
      }
      try {
        const parsed = JSON.parse(trimmed);
        if (!parsed.ok) {
          return reject(new Error(parsed.error || '统一 CLI 返回失败'));
        }
        resolve(parsed);
      } catch {
        reject(new Error(`统一 CLI 返回了无法解析的输出: ${trimmed.slice(0, 300)}`));
      }
    });

    child.stdin.write(JSON.stringify(payload), 'utf8');
    child.stdin.end();
  });
}

export function testProviderViaCli(providerId) {
  return invokeUnifiedCli({
    providerId,
    system: '你是一个连通性测试助手。',
    prompt: '请只回复两个字母：OK',
    temperature: 0,
    expectJson: false
  });
}
