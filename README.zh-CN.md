# RepoCanopy

<a name="project-top"></a>

<p align="center"><img src=".github/readme-banner.svg" width="100%" alt="Browser extensions / GitHub — Organize your repositories"></p>

<p align="center"><a href="README.md">English</a> · <strong>简体中文</strong></p>

<p align="center"><a href="#guide-1">安装与使用</a> &nbsp; · &nbsp; <a href="#guide-2">发布</a> &nbsp; · &nbsp; <a href="#guide-5">编辑、私有同步与发布</a></p>

**[一键安装油猴脚本](https://github.com/100pangci/RepoCanopy/releases/latest/download/RepoCanopy.user.js)** ·
[Chromium 扩展下载](https://github.com/100pangci/RepoCanopy/releases/latest/download/RepoCanopy-chromium.zip) ·
[Firefox 扩展下载](https://github.com/100pangci/RepoCanopy/releases/latest/download/RepoCanopy-firefox.zip) ·
[全部发行版本](https://github.com/100pangci/RepoCanopy/releases)

开放、去中心化的 GitHub 仓库文件夹。开发者在自己的公开仓库发布 JSON，
安装扩展的访问者即可在 GitHub 原生仓库列表中查看分类。无需令牌、OAuth、
服务器或外部数据库，不修改实际仓库。

[协议](spec/README.md) · [安全](docs/security.md) · [隐私](docs/privacy.md)

<a name="guide-1"></a>

## 安装与使用

**推荐：** 安装 Tampermonkey 或 Violentmonkey，然后点击
[一键安装油猴脚本](https://github.com/100pangci/RepoCanopy/releases/latest/download/RepoCanopy.user.js)，在脚本管理器中确认安装。
脚本通过 GitHub 最新正式发行版检查更新。

独立扩展：[Chromium ZIP](https://github.com/100pangci/RepoCanopy/releases/latest/download/RepoCanopy-chromium.zip)、
[Firefox ZIP](https://github.com/100pangci/RepoCanopy/releases/latest/download/RepoCanopy-firefox.zip)。
Chromium：解压后打开 `chrome://extensions`，开启开发者模式，加载已解压的目录。
Firefox：打开 `about:debugging#/runtime/this-firefox`，临时加载 ZIP 或解压后的
manifest.json。永久安装需 Mozilla 签名；当前 ZIP 未签名。安装后刷新 GitHub 页面。

进入个人 Repositories 标签页或组织 repositories 页面。开发者分类默认启用。
本地分类独立编辑，混合分类基于开发者布局；可以拖拽、批量移动、创建子文件夹、
通过菜单调整顺序、搜索或恢复原生列表。Ctrl/Command 拖拽仓库可加入多个文件夹。

<a name="guide-2"></a>

## 发布

文件夹菜单提供“在 GitHub 上创建配置仓库”，发布界面也提供初始化链接。
个人账户使用公开同名 Profile 仓库默认分支的 .github/repository-folders.json；
组织账户使用公开 .github 仓库根目录的 repository-folders.json。
私有同步使用私有的 repocanopy-private 仓库；在 GitHub 上确认所有者和私有可见性，
初始化默认分支（例如创建 README），返回仓库页即可通过原生编辑器准备缺失的配置文件。

```json
{
  "version": 1,
  "folders": [{ "id": "tools", "name": "工具", "repositories": ["RepoCanopy"] }]
}
```

使用 JSON / 发布界面校验、预览、复制、下载公开配置，然后手动提交。
扩展不会写入 GitHub 仓库。公开导出仅包含经 GitHub 公开接口重新确认的公开仓库引用，
发布前需检查文件夹名称及描述。导入导出可用于跨设备迁移公开分类。需要迁移完整本地布局时，使用独立的敏感本地
备份下载入口。在相同账户和目标下将备份 JSON 粘贴到高级设置，选择“从 JSON 编辑器
恢复备份”，同时恢复文件夹与可见性策略。该备份不能作为公开或私有发布协议文件，
切勿提交到公开仓库。

发布界面会分别展示公开预览与完整预览、公开/私有目标、隐私提示、差异摘要与
待发布状态。选择发布后，扩展生成已校验的 JSON，跳转到对应的 GitHub 原生编辑
页面并尝试自动填充；请在原生页面检查内容后自行点击 Commit。无法安全自动填充
时可复制到剪贴板。扩展不会自动点击 Commit，也不会调用 GitHub 未公开的写入接口。

## 开发

Node 24，npm ci；执行 npm run check、npm test、npm run package、npm run verify。
产物在 dist/ 和 artifacts/，不含运行时依赖。协议实现独立于浏览器，其他客户端
可直接依据 spec/ 实现。项目使用 MPL-2.0。

## 用户脚本

发行包包含自包含的 `RepoCanopy.user.js`，使用脚本管理器隔离存储，
与扩展共享核心代码。公开配置使用无凭据原生 Fetch，无跨站特权请求权限。
Violentmonkey MV3 的真实安装、脚本确认安装与匿名 GitHub 页面注入已验证；
0.1.1 候选版还通过了 Firefox 下 Violentmonkey 2.50.0、Tampermonkey 5.5.1 的真实公开分类验收。

<a name="guide-5"></a>

## 编辑、私有同步与发布

在个人或组织仓库页打开“编辑文件夹”，即可在本地布局中创建多层文件夹、拖拽
排序、批量移动与调整顺序，并用撤销/重做恢复操作。文件夹操作菜单可设置公开
可见性；未明确批准的元数据不会进入公开导出。新建或修改的文件夹元数据必须
明确批准公开。

私有配置只从当前登录用户可读的同一 GitHub 源页面及其内嵌数据中发现，仅在
当前页面的内存中临时合并，不提取 Cookie/Token，不跨站请求，也不持久化私有
远端缓存。短期权限租约在后台及页面恢复可见时自动验证；确认失去权限时停止
展示私有布局，暂时网络故障则保留已保存的敏感本地草稿。编辑开始时记录远程基线，
跨设备的独立改动自动三方合并，冲突需要逐项选择本地或远程版本，再重新预览。

保存草稿不等于发布。发布前会重新确认公开仓库清单；存在过滤条件、分页未完成、
目标不符或未解决冲突时会失败关闭。预览后远端发生变化需重新预览。
最终提交由 GitHub 原生界面确认；最后一次验证与用户提交之间仍存在并发窗口，
请检查公开文件夹元数据及原生编辑器的准确目的地。
参见[安全模型](docs/security.md)、[隐私说明](docs/privacy.md)和[测试记录](docs/testing.md)。

### 真实环境验收

0.1.1 安全加固之前，2026-12 已在真实 GitHub 登录会话中验证个人与组织仓库列表、匿名访问、原生筛选、
排序、翻页、前后导航、原始列表完整恢复、本地编辑拖拽与公开/私有发布预览。使用
用户授权的公开与私有测试仓库，扩展在 GitHub 原生编辑器中准备配置，由用户检查
并点击 Commit；扩展从不自动提交。公开配置已匿名回读验证，私有配置只从已登录的
同一 GitHub 源 React 页面发现、在内存中合并并展示，未读取任何凭据。后续私有重命名
也通过同一原生流程发布并回读验证。仍待真实验收的是冲突解决交互、反向发布顺序，
以及 Firefox/Tampermonkey 的真实安装；Violentmonkey MV3 注入已单独验证。

### 0.1.1 公开浏览器验收

已在 Firefox ESR 临时安装 0.1.1 候选版并访问真实 GitHub 匿名页面：跨两页
加载个人主页的 45 个仓库，应用已发布公开分类并恢复原始列表，同时检查真实组织页。Chromium 的真实匿名 CI 与 Violentmonkey、Tampermonkey 的真实安装/公开分类也已通过。

![Firefox ESR 真实匿名 GitHub 公开分类](docs/screenshots/firefox-live-public.webp)

登录后发布与双配置文件并发冲突的实测仍待完成，详见[测试记录](docs/testing.md)。

---

<p align="center"><a href="https://github.com/100pangci">100pangci</a> &nbsp; · &nbsp; <a href="#project-top">↑ RepoCanopy</a></p>
