# 慢岸 · Sunset Coast

一个没有比赛、没有终点的黄昏海岸驾驶游戏。复古小车、海风、松林与灯塔，偶尔遇见海鸟、海豚、帆船，或者停下来喝一杯咖啡。

## 本地启动

需要 Node.js 22.12+，建议使用 Node.js 24 LTS，以及 npm。

```powershell
npm ci
npm run dev
```

打开终端显示的本地网址，默认是 `http://127.0.0.1:5173/`。依赖安装后，运行不需要外部图片、音频或在线服务；请通过本地服务器打开，不要直接双击 HTML。

### 手机游玩

```powershell
npm run dev:lan
```

电脑和手机连接同一 Wi-Fi，在手机打开终端列出的 Network 地址。横屏体验更好，默认使用省电画质。如果地址不可达，请检查电脑网络访问设置是否允许 Node.js 的本地网络连接。

## 操作

| 操作             | 电脑        | 手机       |
| ---------------- | ----------- | ---------- |
| 加速             | W / ↑       | 油门       |
| 制动、停稳后倒车 | S / ↓       | 刹车       |
| 转向             | A、D / ←、→ | 左右箭头   |
| 自动巡航         | P           | 仪表图标   |
| 跟车 / 车内视角  | C           | 相机图标   |
| 回到公路并停车   | R           | 回转箭头   |
| 暂停 / 继续      | Esc         | 暂停图标   |
| 停靠休息         | E           | “歇一会儿” |

手动操作立即接管巡航。切换到其他窗口后游戏暂停，回来时选择“继续驾驶”。进入停车湾并降到 5 km/h 以下，才能参与咖啡餐车或灯塔观景事件；没有奖励、损失或强制停靠。

可以驶入草地和沙滩，离路后会平缓减速。海水中的阻力更大，可倒车返回岸边，或按 R 回到公路；两侧没有按固定距离强行拉回车辆的空气墙。

设置中可分别调整环境声与车辆声，选择标准／省电画质，开关沿途偶遇。设置和视角仅保存在当前浏览器。没有背景音乐。

## 开发与验证

```powershell
npm run typecheck
npm test
npm run build
npm run preview
npm run format
```

使用 Vite、TypeScript、Three.js、seedrandom、Vitest 和 Prettier。没有后端或前端 UI 框架；依赖版本以 `package-lock.json` 为准。

- [模块与扩展说明](docs/architecture.md)
- [验证记录与范围](docs/verification.md)

开发模式打开 `/?debug=1&seed=example`，可以在浏览器控制台使用 `coastDebug`；追加 `&events=fast` 缩短事件等待。生产构建不暴露调试入口。

```javascript
coastDebug.snapshot(); // 状态、近期 FPS、帧耗时 P95／最大值、绘制调用、资源数量
coastDebug.force('coffee'); // 指定事件，不受近期去重限制
coastDebug.visit(); // 移到事件停车湾或前方观察位置
coastDebug.teleport(800, 2.5); // 道路距离、横向偏移
coastDebug.advance(30); // 仅驾驶状态下推进固定步长模拟
```

首版面向支持 WebGL 2 的现代浏览器。车辆使用宽容的街机运动模型，不包含刚体碰撞、交通 AI、天气切换或多人游戏。
