# Release notes

First formal RepoCanopy release, distributed from GitHub Releases.

- Self-contained Userscript with isolated userscript-manager storage; Chromium
  and Firefox MV3 ZIPs share the same TypeScript core.
- Open repository folder protocol, nested folders, multiple memberships,
  personal layouts, draft editing, undo and redo, and public layout export.
- Public projection checks current public repository visibility; publishing
  uses GitHub's native editor with explicit user commit confirmation.

## Current limitations

- Private repository layout reading and synchronization remain experimental.
  Authenticated production GitHub access, permission transitions, cross-device
  private synchronization, native editor integration and concurrent public/private
  conflict resolution have not completed real-world acceptance testing.
- Chromium and Firefox extension smoke tests use actual installed extensions
  against synthetic GitHub HTML fixtures. They do not prove compatibility with
  every live GitHub DOM variation or native interaction.
- Userscript tests use simulated GM storage. Actual Tampermonkey and
  Violentmonkey installation, update behavior and real-browser compatibility
  remain to be independently verified.
- Native publishing uses an explicit copy/paste fallback; automatic editor
  filling is not verified. Firefox ZIP is unsigned and supports temporary
  installation only.

## 中文说明

首次正式发行包含油猴脚本、Chromium 和 Firefox 扩展。私有仓库读取与同步仍为试验
功能，真实 GitHub 登录、权限变化、跨设备私有同步、原生编辑器和公私并发冲突尚未
完成生产环境验收。Chromium 与 Firefox 使用真实浏览器安装扩展，但测试页面为模拟
GitHub 页面；油猴脚本测试使用模拟 GM 存储，Tampermonkey、Violentmonkey 实际安装、
自动更新及真实浏览器兼容性尚待验证。原生发布使用手动复制粘贴，Firefox ZIP 未签名，
仅支持临时安装。
