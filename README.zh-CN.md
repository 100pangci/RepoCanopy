# RepoCanopy

开放、去中心化的 GitHub 仓库文件夹。开发者在自己的公开仓库发布 JSON，
安装扩展的访问者即可在 GitHub 原生仓库列表中查看分类。无需令牌、OAuth、
服务器或外部数据库，不修改实际仓库。

[English](README.md) · [协议](spec/README.md) · [安全](docs/security.md) · [隐私](docs/privacy.md)

## 安装与使用

从 [Releases](https://github.com/100pangci/RepoCanopy/releases) 下载 ZIP（初始构建也可从 [downloads](downloads/) 获取）并解压。
Chromium：打开 chrome://extensions，开启开发者模式，加载已解压的目录。
Firefox：打开 about:debugging#/runtime/this-firefox，临时加载 manifest.json
或 ZIP。正式安装需 Mozilla 签名；当前构建未签名。安装后刷新 GitHub 页面。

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
扩展不会写入 GitHub 仓库。公开导出仅包含当前页面已确认公开的仓库引用，
发布前需检查文件夹名称及描述。导入导出可用于跨设备迁移公开分类。需要迁移完整本地布局时，可显式确认下载私有备份，请勿公开。

## 开发

Node 24，npm ci；执行 npm run check、npm test、npm run package、npm run verify。
产物在 dist/ 和 artifacts/，不含运行时依赖。协议实现独立于浏览器，其他客户端
可直接依据 spec/ 实现。项目使用 MPL-2.0。

## 用户脚本

发行包包含自包含的 `RepoCanopy.user.js`，使用脚本管理器隔离存储，
与扩展共享核心代码。公开配置使用无凭据原生 Fetch，无跨站特权请求权限。
Tampermonkey 和 Violentmonkey 实际安装测试尚待完成。
