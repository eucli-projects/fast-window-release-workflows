#!/usr/bin/env node
/**
 * FastWindow domain release CLI (`@eucli-projects/fast-window-release-workflows`).
 * Loads Layer-1 universal primitives from `eucli-projects/release-workflows` via `--core`
 * or `RELEASE_CORE_DIR` and executes `app` (store app) or `host` (desktop host MSI) releases.
 */
import { runFwAppRelease } from '../lib/fw-app.mjs';
import { runFwHostRelease } from '../lib/fw-host.mjs';
import { loadReleaseCore } from '../lib/load-core.mjs';

class CliValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ValidationError';
    this.code = 'VALIDATION_ERROR';
  }
}

function printUsage() {
  console.log(`Usage:
  node bin/fw-release.mjs <command> [options]

Commands:
  app            Package, verify, and publish a FastWindow store app
  host           Verify and publish the FastWindow desktop host MSI

Options:
  --core <dir>           Path to eucli-projects/release-workflows core checkout (or RELEASE_CORE_DIR)
  --repo <dir>           Source repository directory (default: .)
  --app-dir <dir>        Relative app directory inside source repo (app only, default: .)
  --raw-zip <path>       Prebuilt raw Windows app ZIP path (app only)
  --msi <path>           Prebuilt host MSI installer path (host only)
  --artifact-dir <dir>   Directory containing the single raw .zip (app) or .msi (host)
  --release-repo <slug>  Override GitHub release repository (owner/repo)
  --index-repo <slug>    Override pure index repository (default: eucli-projects/fast-window-plugins-download)
  --index-branch <name>  Override index branch (default: main)
  --index-file <path>    Override index JSON file path (default: catalog.json)
  --no-index             Skip index preflight and update
  --dry-run              Package, verify, and preview index without mutating GitHub
  --force                Overwrite existing release assets & same-version index snapshot
  --json                 Print machine-readable JSON result
  -h, --help             Show this help message`);
}

function takeValue(argv, index, flag) {
  const val = argv[index];
  if (val === undefined || val.startsWith('--')) {
    throw new CliValidationError(`参数 ${flag} 缺少值`);
  }
  return val;
}

function parseFlags(argv) {
  const opts = {
    coreDir: '',
    repoDir: '.',
    appDir: '.',
    rawZip: '',
    artifactDir: '',
    msiPath: '',
    releaseRepo: '',
    indexRepo: '',
    indexBranch: '',
    indexFile: '',
    noIndex: false,
    dryRun: false,
    force: false,
    json: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case '-h':
      case '--help':
        opts.help = true;
        break;
      case '--core':
        opts.coreDir = takeValue(argv, ++i, '--core');
        break;
      case '--repo':
        opts.repoDir = takeValue(argv, ++i, '--repo');
        break;
      case '--app-dir':
        opts.appDir = takeValue(argv, ++i, '--app-dir');
        break;
      case '--raw-zip':
        opts.rawZip = takeValue(argv, ++i, '--raw-zip');
        break;
      case '--artifact-dir':
        opts.artifactDir = takeValue(argv, ++i, '--artifact-dir');
        break;
      case '--msi':
        opts.msiPath = takeValue(argv, ++i, '--msi');
        break;
      case '--release-repo':
        opts.releaseRepo = takeValue(argv, ++i, '--release-repo');
        break;
      case '--index-repo':
        opts.indexRepo = takeValue(argv, ++i, '--index-repo');
        break;
      case '--index-branch':
        opts.indexBranch = takeValue(argv, ++i, '--index-branch');
        break;
      case '--index-file':
        opts.indexFile = takeValue(argv, ++i, '--index-file');
        break;
      case '--no-index':
        opts.noIndex = true;
        break;
      case '--dry-run':
        opts.dryRun = true;
        break;
      case '--force':
        opts.force = true;
        break;
      case '--json':
        opts.json = true;
        break;
      default:
        throw new CliValidationError(`未知参数：${arg}`);
    }
  }
  return opts;
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  if (!command || command === '-h' || command === '--help') {
    printUsage();
    return;
  }

  const opts = parseFlags(rest);
  if (opts.help) {
    printUsage();
    return;
  }

  if (command !== 'app' && command !== 'host') {
    throw new CliValidationError(`未知命令：${command}（支持 app 或 host）`);
  }

  const core = await loadReleaseCore(opts.coreDir);
  const apiClient = new core.GitHubApiClient();

  const result =
    command === 'app'
      ? await runFwAppRelease(opts, apiClient, core)
      : await runFwHostRelease(opts, apiClient, core);

  if (opts.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    const mode = result.dryRun ? 'DRY-RUN' : 'LIVE';
    console.log(
      `[${mode}] ${result.channel} ${result.id} v${result.version} (${result.tag}) -> ${result.releaseRepo}` +
        (result.indexRepo
          ? ` | index: ${result.indexRepo}/${result.indexPath} (${result.versionPolicy?.status})`
          : ''),
    );
  }
}

main().catch((err) => {
  const code = err?.code ? `[${err.code}] ` : '';
  console.error(`ERROR: ${code}${err?.message || String(err)}`);
  process.exit(1);
});
