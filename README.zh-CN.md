# RepoCanopy

**[一键安装油猴脚本](https://github.com/100pangci/RepoCanopy/releases/latest/download/RepoCanopy.user.js)** ·
[Chromium 扩展下载](https://github.com/100pangci/RepoCanopy/releases/latest/download/RepoCanopy-chromium.zip) ·
[Firefox 扩展下载](https://github.com/100pangci/RepoCanopy/releases/latest/download/RepoCanopy-firefox.zip) ·
[全部发行版本](https://github.com/100pangci/RepoCanopy/releases)

开放、去中心化的 GitHub 仓库文件夹。开发者在自己的公开仓库发布 JSON，
安装扩展的访问者即可在 GitHub 原生仓库列表中查看分类。无需令牌、OAuth、
服务器或外部数据库，不修改实际仓库。

[English](README.md) · [协议](spec/README.md) · [安全](docs/security.md) · [隐私](docs/privacy.md)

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

## 发布

个人账户：在公开同名 Profile 仓库默认分支创建 .github/repository-folders.json。
组织账户：在公开 .github 仓库根目录创建 repository-folders.json。

```json
{
  "version": 1,
  "folders": [{ "id": "tools", "name": "工具", "repositories": ["RepoCanopy"] }]
}
```

使用 JSON / 发布界面校验、预览、复制、下载公开配置，然后手动提交。
扩展不会写入 GitHub 仓库。公开导出仅包含经 GitHub 公开接口重新确认的公开仓库引用，
发布前需检查文件夹名称及描述。导入导出可用于跨设备迁移公开分类。需要迁移完整本地布局时，可显式确认下载私有备份，请勿公开。

## 开发

Node 24，npm ci；执行 npm run check、npm test、npm run package、npm run verify。
产物在 dist/ 和 artifacts/，不含运行时依赖。协议实现独立于浏览器，其他客户端
可直接依据 spec/ 实现。项目使用 MPL-2.0。

## 用户脚本

发行包包含自包含的 `RepoCanopy.user.js`，使用脚本管理器隔离存储，
与扩展共享核心代码。公开配置使用无凭据原生 Fetch，无跨站特权请求权限。
Tampermonkey 和 Violentmonkey 实际安装测试尚待完成。

## 编辑与发布（私有功能处于试验阶段）

在仓库页面选择公开布局编辑或完整布局编辑，在文件夹操作菜单设置可见性。
新建或修改的文件夹元数据必须明确批准公开。点击发布布局，重新确认公开仓库，
检查两棵预览树；分别准备公开或私有发布，进入 GitHub 原生编辑器后主动复制、
粘贴并确认提交，再回到仓库列表验证。保存草稿不等于发布。配置仓库缺失时，
先使用 GitHub 原生创建页面。私有读取仍为显式试验功能，任何验证失败都回退；
尚未宣称自动私有同步和原生编辑器自动填充已完成。必要时先通过 GitHub 建立
初始私有配置。
