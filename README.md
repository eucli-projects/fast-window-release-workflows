# fast-window-release-workflows

FastWindow 领域独立发布工作流仓库（Layer-2 Domain Release Repo），覆盖 **FastWindow 商店应用（`fw-app`）** 与 **FastWindow 桌面宿主安装包（`fw-host` MSI）** 的标准化打包、离线验收、GitHub Release 发布与 `catalog.json` 索引原子更新。

Layer-2 isolated domain release workflows for the FastWindow ecosystem (`fw-app` store apps and `fw-host` desktop MSI installers). Zero npm dependencies, pure Node.js ESM (`>=20`).

## Three-Layer Architecture / 三层拼装架构

1. **Layer-1 通用底座（`eucli-projects/release-workflows`）**：提供零领域知识的物理发布原语（GitHub API 客户端、Release 上传、原子索引引擎、SemVer 校验、SHA-256、安全 ZIP 打包/解包）。
2. **Layer-2 FastWindow 领域层（本仓库 `eucli-projects/fast-window-release-workflows`）**：承载 FastWindow 领域协议（`fw-app.json` 白名单校验、商店图标转码、`data`/`package`/`webview2` 保留顶层目录拦截与 `reservedNameExemptions` 透传校验、宿主三文件 SemVer 一致性校验、`fast-window-<version>-windows-x64.msi` 标准化落位、以及 `eucli-projects/fast-window-plugins-download` `catalog.json` 的 `apps` / `host` 与 `versions` 历史结构）。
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

## Testing & Verification / 本地测试与统一验证

- **Node.js 领域单测**：`RELEASE_CORE_DIR=../release-workflows npm test`
- **快速本地自检（静态门禁 + Node 单测 + `.dev-tools` 自测）**：`go -C .dev-tools run ./cmd/run-actions --root .. verify-fast`（动作清单见 [eucli-run.json](eucli-run.json)）
- **离线全量验收**：`go -C .dev-tools run ./cmd/run-actions --root .. verify-all-local`（或通过 `verify-all` 经 `ci-route` 路由至云端 CI）

## 完整总目录

### 一、开发与治理支撑底座（[开发工具总索引](.dev-tools/README.md)）

| 模块 / 工具 | 干嘛的 | 什么时候翻阅 |
| --- | --- | --- |
| [共享支撑底座 (`common/`)](.dev-tools/common/README.md) | 零依赖公共支撑：自隔离会话、进程树回收、哨兵目录、零污染守卫、造数引擎与 CI 路由 | 维护或扩展仓库级验证原子时 |
| [跨平台动作执行器 (`run-actions`)](.dev-tools/cmd/run-actions/README.md) | 按 `eucli-run.json` 顺序编排薄封装动作并带循环调用栈保护 | 维护分层验证入口时 |
| [云端 CI 路由器 (`ci-route`)](.dev-tools/cmd/ci-route/README.md) | 将 `verify-all` / `verify-instances` 默认路由云端 CI 并保留 `*-local` 兜底 | 排查云端验证路由或离线兜底时 |
| [测试数据生成器 (`eucli-testdata`)](.dev-tools/cmd/eucli-testdata/README.md) | 确定性外部目录测试数据生成器（`list` / `generate` / `clean`） | 准备隔离测试数据时 |

### 二、独立验证原子（均可独立直调且自带负向反证）

| 验证原子 | 干嘛的 | 覆盖边界 |
| --- | --- | --- |
| [静态文档体检 (`verify-doc-check`)](.dev-tools/cmd/verify-doc-check/README.md) | `edm` 严格一跳文档门禁与双项负向反证 | 死链、野文档、一跳深度与依赖锚点 |
| [静态密钥扫描 (`verify-secret-scan`)](.dev-tools/cmd/verify-secret-scan/README.md) | `gitleaks` 三模式脱敏扫描与陷阱负向反证 | 工作区、暂存区、全历史与官方规则继承 |
| [静态代码检查 (`verify-static-lint`)](.dev-tools/cmd/verify-static-lint/README.md) | `gofmt`、`go build`、`go vet` 与 `golangci-lint` | `.dev-tools` Go 模块编译、类型与广义 Lint 门禁 |
| [单一事实源基线 (`verify-ssot`)](.dev-tools/cmd/verify-ssot/README.md) | 通用基线 + 模板提示：核对现存根清单版本一致性并输出单一事实源核查方向 | 多清单版本漂移拦截与 `template_baseline` 定制引导 |
| [多栈 Lint 配置基线 (`verify-lint-baseline`)](.dev-tools/cmd/verify-lint-baseline/README.md) | 通用基线 + 模板提示：递归核对现存 Rust/TS/Python 严格 Lint 基线（`LINT-09/10/11`） | 多栈配置检查与扩展清单引导 |
| [硬编码超时反模式基线 (`verify-timeout-baseline`)](.dev-tools/cmd/verify-timeout-baseline/README.md) | 通用基线 + 模板提示：全仓扫描非测试 Go 与 JS/TS 裸写硬编码超时（`AP-01`） | Go/JS/TS 硬编码超时拦截与定制引导 |
| [测试体系元自检 (`verify-test-system`)](.dev-tools/cmd/verify-test-system/README.md) | 校验测试治理体系自身全部技术栈无关硬规范 | 隔离、原子、配置基线、`CI-01`/`CI-02`、`SIZE-01`、一跳文档与洁净度 |
| [隔离与进程树自检 (`verify-isolation`)](.dev-tools/cmd/verify-isolation/README.md) | 真实探针黑盒验证五项隔离与进程树不变量 | 并发、锁/端口冲突、优先级、孙进程清零与零污染 |
| [测试数据端到端验收 (`verify-testdata`)](.dev-tools/cmd/verify-testdata/README.md) | 校验造数确定性指纹、追加保旧与路径守卫 | 全生命周期与源码树零污染 |
| [可复现构建验收 (`verify-repro-build`)](.dev-tools/cmd/verify-repro-build/README.md) | 双目录独立缓存验证构建产物 SHA-256 逐字节一致 | `.dev-tools` 构建可复现性与通用归档差异定位 |
| [性能基准验收 (`verify-benchmark`)](.dev-tools/cmd/verify-benchmark/README.md) | 预热加多轮采样的中位数/P95 性能门禁原子 | 内置自基准与外部命令基准、绝对阈值与基线回归 |

### 三、按仓定制占位入口（运行即提示补全或删除）

| 占位入口 | 对应场景 | 处理方式 |
| --- | --- | --- |
| [功能正确性 (`verify-functional`)](.dev-tools/cmd/verify-functional/README.md) | 清单、打包、离线校验、索引结构与 CLI 契约回归与属性/模糊测试 | 运行查看指引；就地补全后摘牌 |
| [安全策略判定 (`verify-security-policy`)](.dev-tools/cmd/verify-security-policy/README.md) | 清单白名单、路径穿越守卫、环境变量清洗与保留目录拦截 | 运行查看指引；就地补全后摘牌 |
| [路径与文件名函数化归口 (`verify-path-centralization`)](.dev-tools/cmd/verify-path-centralization/README.md) | 协议文件名、目录名与标准资产路径收口派生（去硬拼接） | 运行查看指引；就地补全后摘牌 |
