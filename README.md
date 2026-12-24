# fast-window-release-workflows

FastWindow 领域独立发布工作流仓库（Layer-2 Domain Release Repo），覆盖 **FastWindow 商店应用（`fw-app`）** 与 **FastWindow 桌面宿主安装包（`fw-host` MSI）** 的标准化打包、离线验收、GitHub Release 发布与 `catalog.json` 索引原子更新。

Layer-2 isolated domain release workflows for the FastWindow ecosystem (`fw-app` store apps and `fw-host` desktop MSI installers). Zero npm dependencies, pure Node.js ESM (`>=20`).

## Three-Layer Architecture / 三层拼装架构

1. **Layer-1 通用底座（`eucli-projects/release-workflows`）**：提供零领域知识的物理发布原语（GitHub API 客户端、Release 上传、原子索引引擎、SemVer 校验、SHA-256、安全 ZIP 打包/解包）。
2. **Layer-2 FastWindow 领域层（本仓库 `eucli-projects/fast-window-release-workflows`）**：承载 FastWindow 领域协议（`fw-app.json` 白名单校验、商店图标转码、`data` 保留目录豁免、宿主三文件 SemVer 一致性校验、`fast-window-<version>-windows-x64.msi` 标准化落位、以及 `eucli-projects/fast-window-plugins-download` `catalog.json` 的 `apps` / `host` 与 `versions` 历史结构）。
3. **Layer-3 业务调用仓库**：仅负责自身构建与测试，上传原始构建产物后通过 `workflow_call` 调用本仓库的可复用工作流。

在单个发布 Job 中，本仓库自动检出三方目录完成拼装：
- `caller/`：调用方业务仓库
- `domain/`：`eucli-projects/fast-window-release-workflows`（由 `domain_ref` 控制）
- `core/`：`eucli-projects/release-workflows`（由 `core_ref` 控制）

## Cloud Reusable Workflows / 云端可复用工作流（默认模式）

### 1. FastWindow Store App (`release-fw-app.yml`)

```yaml
jobs:
  publish:
    needs: build
    permissions:
      contents: write
    uses: eucli-projects/fast-window-release-workflows/.github/workflows/release-fw-app.yml@main
    with:
      app_dir: '.'
      artifact_name: 'fw-app-raw'
      dry_run: ${{ inputs.dry_run }}
      force: ${{ inputs.force }}
      domain_ref: 'main'
      core_ref: 'main'
    secrets:
      INDEX_REPO_TOKEN: ${{ secrets.INDEX_REPO_TOKEN }}
```

### 2. FastWindow Desktop Host MSI (`release-fw-host.yml`)

```yaml
jobs:
  publish:
    needs: build-msi
    permissions:
      contents: write
    uses: eucli-projects/fast-window-release-workflows/.github/workflows/release-fw-host.yml@main
    with:
      artifact_name: 'fw-host-msi'
      dry_run: ${{ inputs.dry_run }}
      force: ${{ inputs.force }}
      domain_ref: 'main'
      core_ref: 'main'
    secrets:
      INDEX_REPO_TOKEN: ${{ secrets.INDEX_REPO_TOKEN }}
```

默认纯索引目标：`eucli-projects/fast-window-plugins-download`（`main` 分支 `catalog.json`）。

## Optional Local CLI / 可选本地 CLI 模式

本地直接运行同一套零依赖 Node.js（`>=20`）发布引擎，通过 `--core <dir>` 或环境变量 `RELEASE_CORE_DIR` 指向本地 `eucli-projects/release-workflows` 检出目录（默认回退为同级目录 `../release-workflows`）：

```bash
# FastWindow Store App (dry-run preview)
node bin/fw-release.mjs app \
  --core ../release-workflows \
  --repo <source-repo-dir> \
  --app-dir . \
  --raw-zip <path-to-raw-zip> \
  --dry-run

# FastWindow Desktop Host MSI (dry-run preview)
node bin/fw-release.mjs host \
  --core ../release-workflows \
  --repo <fast-window-repo-dir> \
  --msi <path-to-host-msi> \
  --dry-run
```

移除 `--dry-run` 即可执行真实发布（需配置 `GITHUB_TOKEN` 与 `INDEX_REPO_TOKEN`）；传入 `--force` 可覆盖同版本 Release 资产与索引快照。

## Testing / 本地测试

```bash
RELEASE_CORE_DIR=../release-workflows npm test
```
