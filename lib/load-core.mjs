import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Resolve the local directory path of the Layer-1 universal release core
 * (`eucli-projects/release-workflows`).
 */
export function resolveReleaseCoreDir(coreDir) {
  const candidate =
    coreDir ||
    process.env.RELEASE_CORE_DIR ||
    path.resolve(REPO_ROOT, '..', 'release-workflows');
  return path.resolve(candidate);
}

/**
 * Dynamically import `lib/index.mjs` from the resolved Layer-1 core directory.
 * Uses `pathToFileURL` for cross-platform (Windows & POSIX) ESM compatibility.
 */
export async function loadReleaseCore(coreDir) {
  const resolvedDir = resolveReleaseCoreDir(coreDir);
  const entryPath = path.join(resolvedDir, 'lib', 'index.mjs');
  if (!fs.existsSync(entryPath) || !fs.statSync(entryPath).isFile()) {
    throw new Error(
      `找不到通用发布底座入口：${entryPath}。请通过 --core <dir> 或环境变量 RELEASE_CORE_DIR 指定 eucli-projects/release-workflows 路径。`,
    );
  }
  return import(pathToFileURL(entryPath).href);
}

/**
 * Fail fast if a synchronous domain helper is invoked without a loaded release core.
 */
export function assertReleaseCore(core) {
  if (!core || typeof core !== 'object') {
    throw new Error('缺少 release core 实例：请先通过 loadReleaseCore() 加载并传入 core。');
  }
  return core;
}
