import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  buildCatalogIcon,
  buildFwEntryTemplates,
  loadFwManifest,
  packFwStorePackage,
  parseFwManifest,
  runFwAppRelease,
  verifyFwStorePackage,
} from '../lib/fw-app.mjs';
import { loadReleaseCore, resolveReleaseCoreDir } from '../lib/load-core.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const core = await loadReleaseCore();

function makeFwFixture(dir, { extraTopDirs = [], includeDataDir = false, exemptions = null } = {}) {
  const appDir = path.join(dir, 'app');
  const protoDir = path.join(appDir, '.fast-window-dev-protocol');
  fs.mkdirSync(path.join(protoDir, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(appDir, 'release.json'), JSON.stringify({ version: '2.3.4' }));
  fs.writeFileSync(
    path.join(protoDir, 'assets', 'icon.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
  );
  const manifest = {
    type: 'service-app',
    id: 'sample-app',
    name: 'Sample App',
    description: '样例应用',
    versionSource: 'release.json',
    package: {
      windowsExecutable: 'sample-app.exe',
      icon: '.fast-window-dev-protocol/assets/icon.svg',
    },
    service: {
      ready: { type: 'log', match: 'is ready', timeoutSeconds: 30 },
      stop: { type: 'terminate' },
    },
    commands: [{ id: 'open', title: '打开' }],
    ...(exemptions ? { reservedNameExemptions: exemptions } : {}),
  };
  fs.writeFileSync(path.join(protoDir, 'fw-app.json'), JSON.stringify(manifest, null, 2));

  const rawStage = path.join(dir, 'raw-stage');
  fs.mkdirSync(rawStage, { recursive: true });
  fs.writeFileSync(path.join(rawStage, 'sample-app.exe'), 'MZ-exe');
  const dirsToCreate = [...extraTopDirs];
  if (includeDataDir && !dirsToCreate.includes('data')) {
    dirsToCreate.push('data');
  }
  for (const topDir of dirsToCreate) {
    fs.mkdirSync(path.join(rawStage, topDir), { recursive: true });
    fs.writeFileSync(path.join(rawStage, topDir, 'asset.dat'), 'x');
  }
  const rawZip = path.join(dir, 'sample-app_2.3.4_windows-x64.zip');
  core.packZipDir(rawStage, rawZip);
  return { appDir, rawZip };
}

function readPackagedManifest(zipPath) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fw-read-manifest-'));
  try {
    core.unpackZipSafe(zipPath, tmpDir);
    return JSON.parse(fs.readFileSync(path.join(tmpDir, 'fw-app.json'), 'utf8'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

test('loadReleaseCore fails fast when core directory lacks lib/index.mjs', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fw-core-missing-'));
  try {
    await assert.rejects(() => loadReleaseCore(dir), /找不到通用发布底座入口/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('parseFwManifest enforces strict whitelist and desktop/service coupling', () => {
  assert.throws(
    () =>
      parseFwManifest(
        {
          type: 'desktop-app',
          id: 'a',
          name: 'A',
          description: 'D',
          versionSource: 'release.json',
          package: { windowsExecutable: 'a.exe', icon: 'icon.svg' },
          service: { ready: { type: 'log', match: 'ok' }, stop: { type: 'terminate' } },
        },
        core,
      ),
    /不允许携带 service 段/,
  );
  assert.throws(
    () =>
      parseFwManifest(
        {
          type: 'desktop-app',
          id: 'a',
          name: 'A',
          description: 'D',
          versionSource: 'release.json',
          package: { windowsExecutable: 'a.exe', icon: 'icon.svg' },
          legacyKey: 1,
        },
        core,
      ),
    /不支持的字段/,
  );
});

test('packFwStorePackage + verifyFwStorePackage + reserved data exemptions + slim history', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fw-app-pack-'));
  try {
    const { appDir, rawZip } = makeFwFixture(dir);
    const { facts } = loadFwManifest(appDir, core);
    const outDir = path.join(dir, 'out');
    const packed = packFwStorePackage(appDir, facts, rawZip, outDir, core);
    const verified = verifyFwStorePackage(appDir, facts, packed.artifact.path, core);
    assert.equal(verified.appId, 'sample-app');
    assert.equal(verified.version, '2.3.4');
    assert.equal(verified.checks.length, 4);

    const icon = buildCatalogIcon(appDir, facts.icon, core);
    assert.equal(icon.type, 'data');
    assert.ok(icon.dataUrl.startsWith('data:image/svg+xml;base64,'));

    const { entryTemplate, historyEntryTemplate } = buildFwEntryTemplates(
      facts,
      verified.version,
      icon,
    );
    assert.equal(entryTemplate.platforms.windows.sizeBytes, '{{sizeBytes}}');
    // Slim history must NOT duplicate base64 icon!
    assert.equal(historyEntryTemplate.icon, undefined);

    // Reserved data/ directory rejected unless exempted.
    const blockedDir = path.join(dir, 'blocked');
    const blocked = makeFwFixture(blockedDir, { includeDataDir: true });
    const blockedFacts = loadFwManifest(blocked.appDir, core).facts;
    const blockedPacked = packFwStorePackage(
      blocked.appDir,
      blockedFacts,
      blocked.rawZip,
      path.join(blockedDir, 'out'),
      core,
    );
    assert.throws(
      () => verifyFwStorePackage(blocked.appDir, blockedFacts, blockedPacked.artifact.path, core),
      /保留顶层目录：data/,
    );

    const allowedExemptions = [{ name: 'data', reason: 'Flutter runtime resources' }];
    const allowedDir = path.join(dir, 'allowed');
    const allowed = makeFwFixture(allowedDir, {
      includeDataDir: true,
      exemptions: allowedExemptions,
    });
    const allowedFacts = loadFwManifest(allowed.appDir, core).facts;
    const allowedPacked = packFwStorePackage(
      allowed.appDir,
      allowedFacts,
      allowed.rawZip,
      path.join(allowedDir, 'out'),
      core,
    );
    const packagedAllowedManifest = readPackagedManifest(allowedPacked.artifact.path);
    assert.deepEqual(packagedAllowedManifest.reservedNameExemptions, allowedExemptions);
    assert.equal(
      verifyFwStorePackage(allowed.appDir, allowedFacts, allowedPacked.artifact.path, core).appId,
      'sample-app',
    );

    // Without exemptions, store manifest omits reservedNameExemptions cleanly.
    const defaultPackagedManifest = readPackagedManifest(packed.artifact.path);
    assert.equal(defaultPackagedManifest.reservedNameExemptions, undefined);

    // Tampering with packaged manifest to strip reservedNameExemptions must fail verification.
    const tamperedDir = path.join(dir, 'tampered');
    core.unpackZipSafe(allowedPacked.artifact.path, tamperedDir);
    const tamperedManifestPath = path.join(tamperedDir, 'fw-app.json');
    const tamperedManifest = JSON.parse(fs.readFileSync(tamperedManifestPath, 'utf8'));
    delete tamperedManifest.reservedNameExemptions;
    fs.writeFileSync(tamperedManifestPath, `${JSON.stringify(tamperedManifest, null, 2)}\n`);
    const tamperedZip = path.join(dir, 'tampered.zip');
    core.packZipDir(tamperedDir, tamperedZip);
    assert.throws(
      () => verifyFwStorePackage(allowed.appDir, allowedFacts, tamperedZip, core),
      /reservedNameExemptions/,
    );

    // Reserved top-level directories package/ and webview2/ are also blocked unless exempted.
    for (const reservedTopDir of ['package', 'webview2']) {
      const topBlockedDir = path.join(dir, `blocked-${reservedTopDir}`);
      const topBlocked = makeFwFixture(topBlockedDir, { extraTopDirs: [reservedTopDir] });
      const topFacts = loadFwManifest(topBlocked.appDir, core).facts;
      const topPacked = packFwStorePackage(
        topBlocked.appDir,
        topFacts,
        topBlocked.rawZip,
        path.join(topBlockedDir, 'out'),
        core,
      );
      assert.throws(
        () => verifyFwStorePackage(topBlocked.appDir, topFacts, topPacked.artifact.path, core),
        new RegExp(`保留.*目录.*${reservedTopDir}`),
      );
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('parseFwManifest validates reservedNameExemptions bounds and case-insensitive duplicates', () => {
  const base = {
    type: 'desktop-app',
    id: 'a',
    name: 'A',
    description: 'D',
    versionSource: 'release.json',
    package: { windowsExecutable: 'a.exe', icon: 'icon.svg' },
  };
  assert.throws(
    () =>
      parseFwManifest(
        {
          ...base,
          reservedNameExemptions: [
            { name: 'data', reason: 'Flutter resources' },
            { name: 'DATA', reason: 'Duplicate ignoring case' },
          ],
        },
        core,
      ),
    /重复/,
  );
  assert.throws(
    () =>
      parseFwManifest(
        {
          ...base,
          reservedNameExemptions: [{ name: 'a'.repeat(65), reason: 'too long name' }],
        },
        core,
      ),
    /64/,
  );
  assert.throws(
    () =>
      parseFwManifest(
        {
          ...base,
          reservedNameExemptions: [{ name: 'data', reason: 'r'.repeat(241) }],
        },
        core,
      ),
    /240/,
  );
});

test('runFwAppRelease publishes store ZIP and updates catalog.json apps + versions history', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fw-app-live-'));
  let catalogContent = JSON.stringify({
    catalogVersion: 2,
    generatedAt: '2026-12-15T00:00:00.000Z',
    apps: [
      {
        type: 'service-app',
        id: 'sample-app',
        name: 'Sample App',
        description: '样例应用',
        version: '2.3.3',
        platforms: {
          windows: {
            downloadUrl: 'https://github.com/eucli-projects/sample-app/releases/download/vsample-app-2.3.3/sample-app_2.3.3_windows-x64.zip',
            sha256: 'a'.repeat(64),
            sizeBytes: 1234,
          },
        },
        commands: [{ id: 'open', title: '打开' }],
      },
    ],
  });

  const uploadedAssets = new Map();

  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const bodyBuf = Buffer.concat(chunks);
      const bodyStr = bodyBuf.toString('utf8');
      const url = req.url || '';
      const parsedUrl = new URL(url, 'http://127.0.0.1');
      res.setHeader('Content-Type', 'application/json');

      if (
        req.method === 'GET' &&
        parsedUrl.pathname === '/repos/eucli-projects/fast-window-plugins-download/releases'
      ) {
        res.end(JSON.stringify([]));
        return;
      }
      if (
        req.method === 'GET' &&
        parsedUrl.pathname === '/repos/eucli-projects/fast-window-plugins-download/tags'
      ) {
        res.end(JSON.stringify([]));
        return;
      }
      if (req.method === 'GET' && url.includes('/contents/catalog.json')) {
        res.end(
          JSON.stringify({
            sha: 'sha-cat-app-1',
            content: Buffer.from(catalogContent, 'utf8').toString('base64'),
          }),
        );
        return;
      }
      if (req.method === 'GET' && url.includes('/releases/tags/vsample-app-2.3.4')) {
        res.statusCode = 404;
        res.end(JSON.stringify({ message: 'Not Found' }));
        return;
      }
      if (req.method === 'POST' && url.endsWith('/releases')) {
        res.statusCode = 201;
        res.end(
          JSON.stringify({
            id: 77,
            html_url: 'https://github.com/eucli-projects/sample-app/releases/tag/vsample-app-2.3.4',
            upload_url: `http://127.0.0.1:${server.address().port}/uploads/77{?name,label}`,
            assets: [],
          }),
        );
        return;
      }
      if (req.method === 'POST' && url.startsWith('/uploads/77')) {
        const assetName = parsedUrl.searchParams.get('name') || '';
        uploadedAssets.set(assetName, bodyBuf.length);
        res.statusCode = 201;
        res.end(JSON.stringify({ id: 701 }));
        return;
      }
      if (req.method === 'PUT' && url.includes('/contents/catalog.json')) {
        const payload = JSON.parse(bodyStr);
        catalogContent = Buffer.from(payload.content, 'base64').toString('utf8');
        res.end(
          JSON.stringify({
            commit: {
              html_url: 'https://github.com/eucli-projects/fast-window-plugins-download/commit/abc123',
            },
          }),
        );
        return;
      }
      res.statusCode = 404;
      res.end(JSON.stringify({ message: `Unhandled ${req.method} ${url}` }));
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const { appDir, rawZip } = makeFwFixture(dir);
    const api = new core.GitHubApiClient({
      releaseToken: 'ghs_release',
      indexToken: 'github_pat_index',
      apiBaseUrl: `http://127.0.0.1:${server.address().port}`,
      probeAssetUrl: async (downloadUrl) => {
        const assetName = decodeURIComponent(new URL(downloadUrl).pathname.split('/').pop() || '');
        const contentLength = uploadedAssets.get(assetName);
        if (contentLength === undefined) {
          return {
            url: downloadUrl,
            finalUrl: downloadUrl,
            status: 404,
            ok: false,
            method: 'HEAD',
            contentLength: null,
          };
        }
        return {
          url: downloadUrl,
          finalUrl: downloadUrl,
          status: 200,
          ok: true,
          method: 'HEAD',
          contentLength,
        };
      },
    });

    const result = await runFwAppRelease(
      {
        repoDir: appDir,
        appDir: '.',
        releaseRepo: 'eucli-projects/sample-app',
        rawZip,
      },
      api,
      core,
    );

    assert.equal(result.channel, 'fw-app');
    assert.equal(result.tag, 'vsample-app-2.3.4');
    if (result.remoteVerification) {
      assert.equal(result.remoteVerification.ok, true);
    }
    const updated = JSON.parse(catalogContent);
    assert.equal(updated.apps.length, 1);
    assert.equal(updated.apps[0].id, 'sample-app');
    assert.equal(updated.apps[0].version, '2.3.4');
    assert.equal(updated.apps[0].icon.type, 'data');
    assert.deepEqual(
      updated.apps[0].versions.map((v) => v.version),
      ['2.3.3', '2.3.4'],
    );
    assert.equal(updated.apps[0].versions[1].icon, undefined);
  } finally {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('bin/fw-release.mjs CLI runs app dry-run with explicit --core', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fw-cli-app-'));
  try {
    const { appDir, rawZip } = makeFwFixture(dir);
    const cliPath = path.join(REPO_ROOT, 'bin', 'fw-release.mjs');
    const coreDir = resolveReleaseCoreDir();

    const helpOut = execFileSync(process.execPath, [cliPath, '--help'], { encoding: 'utf8' });
    assert.match(helpOut, /fw-release\.mjs/);

    const jsonOut = execFileSync(
      process.execPath,
      [
        cliPath,
        'app',
        '--core',
        coreDir,
        '--repo',
        appDir,
        '--app-dir',
        '.',
        '--raw-zip',
        rawZip,
        '--release-repo',
        'eucli-projects/sample-app',
        '--no-index',
        '--dry-run',
        '--json',
      ],
      { encoding: 'utf8' },
    );
    const parsed = JSON.parse(jsonOut);
    assert.equal(parsed.channel, 'fw-app');
    assert.equal(parsed.id, 'sample-app');
    assert.equal(parsed.version, '2.3.4');
    assert.equal(parsed.dryRun, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
