# arknights-draw · 明日方舟自限玩法抽签器

▶ **在线试用：<https://ygeve.github.io/arknights-draw/>** —— 手机打开后可「添加到主屏幕」，当 App 用。

把你**自己真实拥有的干员**当作抽签池，随机抽出「关卡 + 词条 + 难度」，逼自己用不擅长的组合打图。

单文件网页，双击即开，**不需要服务器、不需要登录、不上传任何数据**。

> ⚠ **本项目是玩家自制的同人二创作品，仅供学习与分享，非盈利、与官方无任何关系。**
> 仓库内**不包含任何游戏素材**，素材由脚本在本地从公开第三方源获取。
> 游戏内容版权归上海鹰角网络科技有限公司所有；如权利方认为本项目不妥，联系即配合调整或下线。
> 完整条款见 [NOTICE.md](NOTICE.md)。

---

## ✨ 它做什么

- **按真实 box 抽人**：只从你拥有的干员里抽，不是全图鉴
- **抽关卡**：484 张关卡（主线／活动／剿灭／往期复刻／肉鸽等），带地形与敌人预览
- **抽词条**：81 条自限词条 + 53 条组合规则（例：「禁术师」「全员低费」「只用近卫」）
- **抽难度**：按关卡标定，不是瞎给
- **界面里改 box**：不用编辑文件，打字即选、批量粘贴、导入导出

## 🚀 快速开始

```bash
git clone <your-repo-url> arknights-draw
cd arknights-draw
npm run fetch     # 下载关卡数据 / 地图预览 / 干员头像（首次约 10–15 分钟）
npm run build     # 生成 dist/index.html
npm test          # 跑逻辑契约与数据快照
```

然后双击 `dist/index.html` 就能玩。

> 只想看界面、不下载素材？`npm run build` 也能在没有素材的情况下产出一个「无图版」，图位留空但抽签逻辑完整。

## 🎯 个人适配：导入你自己的 box

**默认状态是全图鉴全选**——打开就是 440 名干员全勾着，你只需要**取消勾选自己没有的**。
不想一个一个点？下面三种方式一次性搞定，都在界面里，**不需要改任何文件**：

| 方式 | 怎么用 | 适合 |
|---|---|---|
| **① 打字即选** | 输入框打两个字母，从候选里点选 | 缺乏的干员不多，补几个 |
| **② 批量粘贴** | 把名单一次性贴进来（换行／逗号／顿号分隔都认） | 手头已有名单 |
| **③ 导入 JSON** | 拖入 `.json` 文件 | 从别处导出的 box |

box 存在**浏览器本地**（localStorage），不上传服务器。也支持导出成 JSON 分享或备份。

⚠ 匹配不上的名字**不会被默默丢掉**，会列出来让你确认——这套形近字陷阱（`子`/`孑`、`炽焰`/`纯烬`、`铝铅`/`钼铅`）我们自己踩过。

## 📱 装成 App（PWA）

```bash
node scripts/build.mjs --pwa     # 产出 dist/pwa/（约 320 KB，不含任何图）
```

把 `dist/pwa/` 用任意静态服务器托管（仓库已配好 GitHub Pages 工作流），手机浏览器打开后
**菜单／分享 → 添加到主屏幕**，就得到一个全屏运行、没有地址栏的 App。

此时图片**不在仓库里**，代码只有 320 KB；地图、干员头像、敌人图标由浏览器在需要时从公开源拉取并存进本地缓存——
**第二次打开离线也能用**。

⚠ **必须走 http(s)**：直接双击 `file://` 打开不行。浏览器在 `file://` 下是 null origin，
跨域拉图会被 CORS 拦死（图空、抽签逻辑仍可用）。

图片加载分三档，不是一股脑全拉：

| 档 | 内容 | 时机 |
|---|---|---|
| 必载 | 当关地图 1 张、当关敌人 ≤8 | 抽到就拉 |
| 预载 | 干员头像 | 滚到视口外 300px 时 |
| 不载 | 收起分组里的全部内容 | **不展开就不生成 `<img>`** |

实测：抽一局 **7 个请求**、首屏 **0 个**、峰值并发锁在 6。

## 🔄 数据怎么更新

数据不随仓库分发，由脚本拉取：

```bash
npm run fetch:manifest   # 只拉文件树，diff 出新增关卡
npm run fetch            # 全量拉取（增量补齐）
```

- **关卡数据**：社区维护的 `Kengxxiao/ArknightsGameData`（JSON，无鉴权）
- **干员主表**：同上 `excel/character_table.json`（ETag 条件请求，省流量）
- **干员头像**：`Aceship/Arknight-Images`
- **地图预览**：优先 GitHub 镜像 `fexli/ArknightsResource`，失败回退 PRTS
- **敌人图标**：同上 fexli 仓库的 `enemy/`（439 张全）；备份源 Aceship（约 70% 覆盖）

地图**拉到即永久缓存、只补缺**——源站挂了你手上的图还能用。

## 📁 目录结构

```
src/
  template.html        界面骨架（含 6 对构建哨兵注释）
  app/app.js           抽签逻辑（纯函数 + DOM 绑定）
  data/                手写内容：词条 81 / 规则 53 / 关卡 484 / 干员 440 / 难度表
  assets/              base64 图（由 fetch 生成，不入库）
scripts/
  fetch-manifest.mjs   拉文件树、diff 新增
  fetch-levels.mjs     拉关卡 JSON
  fetch-maps.mjs       拉地图预览（串行限速）
  fetch-operators.mjs  拉干员表（ETag）
  fetch-avatars.mjs    拉头像
  build.mjs            模板 + 数据 + 资产 → dist/index.html
  verify.mjs           产物校验
config/
  box.example.json     示例 box（不含个人数据）
  box.json             你自己的 box（已 gitignore）
test/
  *.test.mjs           逻辑契约（fixture）+ 数据快照
```

## ⚠️ 已知限制

- **地图预览不是官方产物**。官方资源包里没有按关卡 ID 命名的预览图，这些图是社区用关卡数据渲染出来的。所以图偶尔会缺、会滞后。
- **磨难关卡（`tough_`）通常没有预览图**，这是游戏本身的特性，不是 bug。
- **PRTS 有限流**，且限流时返回 **404 而不是 429**——所以脚本用 GitHub 镜像优先，PRTS 只做兜底。
- 干员表里的 `race`/`gender` 字段缺失，种族性别另有来源。
- 新干员上线到各数据源更新之间有延迟，抽签池会短暂缺人。

## 🙏 致谢

- 数据：[Kengxxiao/ArknightsGameData](https://github.com/Kengxxiao/ArknightsGameData)、[Aceship/Arknight-Images](https://github.com/Aceship/Arknight-Images)、[fexli/ArknightsResource](https://github.com/fexli/ArknightsResource)
- 地图渲染与资料：[PRTS.wiki](https://prts.wiki)
- 游戏素材版权：上海鹰角网络科技有限公司

## 📄 许可证

代码 [MIT](LICENSE)。游戏素材不在授权范围内，见 [NOTICE.md](NOTICE.md)。
