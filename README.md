# 回旋镖大作战改进版

和朋友打一场回旋镖对决，或从 26 个 AI 程序中逐席挑选队员，带两支战队上场。团队赛可以并肩作战，也可以各领一队交手。双堡刺王允许给两队各指定一名国王，真人和 AI 都能担任。

本项目基于《AI 算法对抗大赛》第 11–12 期的开源网页版，保留原版裁判、AI、13 张地图和体素战场。改动覆盖好友房间、阵容编排、个人辅助与操作提示。[游戏规则](docs/README.md) · [地图与选手](docs/地图与选手.md) · [更新记录](docs/更新记录.md)

[GitHub 试玩（单人和好友联机）](https://bruce201333333.github.io/boomerang-arena-online/ep11/play.html) · [旧公开联机站](https://boomerang-ai-arena.steven-zhe-zhang.chatgpt.site/ep11/play.html)

GitHub 试玩页使用 PeerJS 配对与 WebRTC 数据通道。所有人打开上面的 GitHub 试玩页，在「好友联机」中创建或加入同一个六位码房间。GitHub 试玩页和旧公开联机站共用公网房间码。房主保持页面打开，可点「复制邀请链接」发给好友。好友打开链接后房间码会自动填好，点「加入」即可。本机部署的房间仍独立。

[进入多人大厅](https://bruce201333333.github.io/boomerang-arena-online/ep11/play.html?lobby=1)。房主可给房间命名，玩家可填写昵称，2–10 人按赛制分配席位。

## 启动游戏

安装 Node.js 20 或更新版本，在仓库根目录运行以下命令。

```sh
npm ci
npm run build
npm start
```

首次构建会从官方试玩站下载约 89 MiB 的赛事资源，包括裁判和 AI 的 WebAssembly 模块、地图的 3D 网格与贴图、选手模型和回放。下载完成便可本地运行。打开[对战页](http://localhost:4177/ep11/play.html)，或直接观看[火山口“一镖四穿”回放](http://localhost:4177/ep11/play.html#f=r2_g1591)。

- **同一局域网**。两台设备打开终端打印的同一个局域网地址，进入「真人对战 → 好友联机」。房主创建房间并把六位房间码交给好友，好友输入房间码加入。
- **异地联机**。将构建产物与 Node 服务部署到双方都能访问的主机。反向代理请转发同源的 `/room-socket` WebSocket 升级请求，HTTPS 页面通过 WSS 连接。游戏资源和 HTTP/WebSocket 默认共用端口 4177，环境变量 `PORT` 和 `HOST` 可以改变监听配置。
- **开战前**。房主配置左右阵容、好友席位和国王。在「好友联机」下方展开「人类辅助（黑科技）」可以调整子弹时间、劈砍判定时间与距离、瞄准吸附，并指定房主或访客使用个人辅助。双方采用相同的战斗速度。[直接展开辅助面板](http://localhost:4177/ep11/play.html?assist=1)

## 赛事资源与开发

`npm run assets:fetch` 可单独准备资源。`npm run assets:check` 在离线状态下核验本机文件。下载器固定使用资源版本 `ep11.376fabff`，逐个核对 SHA-256，已验证的文件会被复用。网络中断后可重跑。校验失败时会报告具体文件；如上游停止提供该版本，已有完整缓存也可复制到新环境的 `public/gen/ep11/` 再执行校验。[资源校验清单](scripts/assets.sha256.json) · [官方试玩站](https://arena.meowllm.top/ep11/play.html#f=r2_g1591)

这些运行文件在本机生成缓存，Git 仓库提供前端、房间服务、公开图像和资源清单。上游另行提供从比赛材料重建裁判、AI、场景和回放的工具。开源快照与在线裁判存在版本差异，例如该快照的 WebAssembly 桥接层未实现本版劈砍辅助所用的 `ASSIST` 指令。本版测试使用清单固定的在线运行资源。[上游构建说明](https://github.com/chen-006/meow-ai-arena/blob/759a87a4063d9083db5babad387f8774cfac4244/boomerang-team/web-play/README.md) · [裁判桥接源码](https://github.com/chen-006/meow-ai-arena/blob/759a87a4063d9083db5babad387f8774cfac4244/boomerang-team/web-play/native/boomerang/engine_api.cpp)

运行 `npm run dev` 可启动热更新开发服务和房间服务。需要让局域网设备访问时，使用 `npm run dev -- --host 0.0.0.0`。运行 `npm run test:rooms` 验证配对、房间权限及断线清理。

## 许可与署名

源码基于 `chen-006/meow-ai-arena` 的 `boomerang-team/web-play`（提交 `759a87a4063d9083db5babad387f8774cfac4244`）。本项目新增的前端与房间服务同样以 MIT 许可发布，并保留上游版权声明。随仓库提供的上游自制素材遵循上游标明的许可，npm 依赖按各自许可分发。[MIT 许可](LICENSE) · [上游仓库](https://github.com/chen-006/meow-ai-arena) · [前端快照](https://github.com/chen-006/meow-ai-arena/tree/759a87a4063d9083db5babad387f8774cfac4244/boomerang-team/web-play)

角色形象设计参考：小叶子XIYZ（B 站）；美术和制作：喵了个猫了个咪了个猫。模型名与公司名用于标识参赛者。本版为豆包选手绘制了独立的 DB 字标头像；上游原写实头像适用其单独使用条件。场上的豆包体素小人由节目组另行制作。[角色署名](https://github.com/chen-006/meow-ai-arena/blob/759a87a4063d9083db5babad387f8774cfac4244/characters/CREDITS.md) · [头像说明](https://github.com/chen-006/meow-ai-arena/blob/759a87a4063d9083db5babad387f8774cfac4244/boomerang/renderer/assets/avatars/NOTICE.md)
