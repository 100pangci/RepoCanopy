# Release notes

## 0.1.1 candidate (unreleased)

- Common fail-closed public projection for preview, clipboard, download and
  publishing; distinct sensitive backup and scoped visibility restore.
- Page-scoped cancellation, short revalidation leases and native editor
  identity/path/remote revision verification.
- Editing-start baseline, explicit concurrent conflicts and reviewed
  three-way rebasing, including policy and order changes.
- 42 automated checks, actual anonymous Firefox acceptance and bounded
  performance workload. Actual Chromium live CI and both Violentmonkey and
  Tampermonkey public grouping passed. Real authenticated dual-profile acceptance
  remains outstanding; no formal tag/release yet.

## Previous development build (historical)

- Native GitHub visual refactor built on observed production DOM, Primer
  variables and vendored Octicons; no runtime framework, CDN or emoji icons.
- Shared grouped tree for the legacy user list and the React organization list,
  with native filtering, sorting, pagination, Turbo navigation and complete
  Original List restoration.
- Single-file configuration dialog, publish previews for public and full
  layouts, target and privacy checks, pending-task status and advanced JSON.
- Three-way private/public merge with explicit per-conflict resolution; private
  classification is never silently discarded.
- Same-origin private discovery from authenticated HTML and embedded page data,
  with no Cookie, token or private API access and fail-closed degradation.
- Native editor handoff that revalidates identity, target, path, branch and
  visibility, fills the editor when safe and never activates Commit. Clipboard
  copy remains the fallback.
- Real GitHub acceptance completed for public personal and organization views,
  anonymous viewing, search/filter/sort/history, narrow layout, dark theme,
  local editing, drag-and-drop, public and private publish previews, native
  editor handoff, same-origin private discovery, and merged private display.
- User-authorized public and private test configurations were committed by the
  user through GitHub's own editor; the extension never clicked Commit.
- Expand-all/collapse-all, filter input, mode switches and folder building were
  tuned to avoid needless full-tree rebuilds and live-row re-parenting.

### Limitations

- Conflict resolution is covered by unit fixtures but the live divergent
  public/private conflict flow and the reverse publish order still need a real
  acceptance pass.
- Chromium and Firefox extension smoke tests install the real extensions but use
  synthetic GitHub HTML fixtures, so they do not cover every live DOM variation.
- Violentmonkey MV3 installation, confirmation and anonymous GitHub injection
  were verified. Actual Tampermonkey installation remains to be verified.
- Grouped userscript rendering with a published public configuration is covered
  by the smoke test but was not exercised through a real manager on live GitHub.
- Firefox ZIP is unsigned and supports temporary installation only.

## 0.1.0

First formal RepoCanopy release, distributed from GitHub Releases.

- Self-contained Userscript with isolated userscript-manager storage; Chromium
  and Firefox MV3 ZIPs share the same TypeScript core.
- Open repository folder protocol, nested folders, multiple memberships,
  personal layouts, draft editing, undo and redo, and public layout export.
- Public projection checks current public repository visibility; publishing
  uses GitHub's native editor with explicit user commit confirmation.

## 中文说明

### 0.1.1 候选版（未发行）

- 公开预览、复制、下载及发布统一使用独立验证的安全投影；敏感本地备份与协议分离。
- 页面会话取消、短期权限租约、原生编辑器写入前重新验证身份、路径及远端版本。
- 从开始编辑时的基线三路合并、逐项并发冲突选择、可见性与排序冲突处理。
- 42 项自动化测试通过，完成真实 Firefox 匿名 GitHub 验收及受限性能测试。
  Chromium 真实匿名 CI 与 Violentmonkey、Tampermonkey 公开分类已通过；登录后的双配置文件并发仍待验收，尚未正式发行。

### 上一开发版本（历史记录）

- 基于真实 GitHub DOM、Primer 变量和内置 Octicons 的原生视觉重构，无运行时
  框架、CDN 或 emoji 图标。
- 用户列表与 React 组织列表共用分组树，支持原生筛选、排序、翻页、Turbo
  导航与原始列表完整恢复。
- 单文件配置对话框、公开/完整发布预览、目标与隐私检查、待发布状态和高级
  JSON。
- 公开/私有三路合并与逐项冲突选择，私有归类不会被静默丢弃。
- 仅从已登录可见的同一 GitHub 源 HTML 和内嵌数据发现私有布局，不读取
  Cookie/Token、不调用私有 API，失败时安全回退。
- 原生编辑器交接会重新校验身份、目标、路径、分支和可见性，仅在安全时填充，
  绝不点击 Commit；复制到剪贴板作为回退。
- 已完成真实 GitHub 的公开个人/组织页面、匿名访问、搜索/筛选/排序/历史、
  窄屏、深色主题、本地编辑、拖拽与公开/私有发布预览验收。
- 经用户授权的公开与私有测试配置均由用户在 GitHub 原生编辑器中检查并提交；
  扩展从未点击 Commit。
- 私有配置通过已登录的同一 GitHub 源 React 页面发现并在内存中合并；原生编辑器
  自动填充与私有发布均已回读验证。
- 展开/折叠、筛选输入、模式切换与文件夹构建已避免不必要的全树重建和原生行搬运。

#### 已知限制

- 冲突解决由单元测试覆盖，但真实公开/私有分歧冲突流程与反向发布顺序仍待验收。
- Chromium 和 Firefox 扩展冒烟测试使用真实安装，但页面为模拟 GitHub HTML，
  不覆盖所有真实 DOM 变体。
- 已验证 Violentmonkey MV3 的真实安装、确认与匿名 GitHub 页面注入；
  Tampermonkey 实际安装仍待验证。油猴脚本在真实管理器下渲染已发布公开配置
  的场景由冒烟测试覆盖，尚未在真实 GitHub 上执行。
- Firefox ZIP 未签名，仅支持临时安装。

### 0.1.0

首次正式发行包含油猴脚本、Chromium 和 Firefox 扩展。提供开放仓库文件夹协议、
多层文件夹、多成员归属、个人布局、草稿编辑、撤销/重做和公开布局导出。公开
投影会重新确认仓库可见性；发布使用 GitHub 原生编辑器并由用户自行确认提交。
