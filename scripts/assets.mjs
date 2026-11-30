import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';

const source = new URL('https://arena.meowllm.top/gen/ep11.376fabff/');
const output = fileURLToPath(new URL('../public/gen/ep11/', import.meta.url));
const manifest = JSON.parse(await readFile(new URL('assets.sha256.json', import.meta.url), 'utf8'));
const files = Object.entries(manifest);
const checkOnly = process.argv.includes('--check');
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

async function download(name, expected, destination) {
  await mkdir(dirname(destination), { recursive: true });
  // 每个文件单独验证和替换。中断后重新运行时可以复用已校验的资源。
  const temp = destination + '.' + randomUUID() + '.partial';
  try {
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const response = await fetch(new URL(name, source), { signal: AbortSignal.timeout(60_000) });
        if (!response.ok) {
          await response.body?.cancel();
          throw new Error('HTTP ' + response.status);
        }
        const bytes = Buffer.from(await response.arrayBuffer());
        if (sha256(bytes) !== expected) throw new Error('上游内容与固定 SHA-256 不匹配');
        await writeFile(temp, bytes);
        await rename(temp, destination);
        return;
      } catch (error) {
        if (attempt === 3) throw error;
        await wait(500 * attempt);
      }
    }
  } finally {
    await rm(temp, { force: true });
  }
}

let cached = 0, downloaded = 0;
const failures = [];
const queue = files.values();
async function worker() {
  for (const [name, expected] of queue) {
    const destination = join(output, name);
    try {
      const local = await readFile(destination).catch(error => {
        if (error.code !== 'ENOENT') throw error;
      });
      if (local && sha256(local) === expected) {
        cached++;
      } else {
        if (checkOnly) throw new Error(local ? '校验失败' : '缺少文件');
        await download(name, expected, destination);
        downloaded++;
        if (downloaded % 20 === 0) console.log('已下载并验证 ' + downloaded + ' 个文件');
      }
    } catch (error) {
      failures.push(name);
      console.error(name + ' — ' + error.message);
    }
  }
}
console.log((checkOnly ? '校验本地赛事资源' : '准备赛事资源 ep11.376fabff') + '（' + files.length + ' 个文件）');
await Promise.all(Array.from({ length: 6 }, worker));
console.log('本地有效 ' + cached + '，下载 ' + downloaded + '，失败 ' + failures.length);
if (failures.length) {
  console.error('请检查网络与上游版本后重试 npm run assets:fetch。已有的有效文件会继续使用。');
  process.exitCode = 1;
}
