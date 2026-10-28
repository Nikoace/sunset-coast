# 改进点清单

## 本轮落实（2026-10-27）

由三个 subagent 分别处理驾驶／物理、道路／地表／静态景物、UI／座舱，主代理整合主循环、事件、镜头、音频、海面和路灯，并交叉复审。原工作区修改完整保留，以下审查正文作为历史依据保留，当前状态以本节为准。

| 原项  | 当前状态                                                                                                                                                                           |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | 原文“impact 下一帧被清零”已证伪：原始实现末尾 `remember()` 已记录碰撞后速度，修改前后五帧衰减一致。新增显式 `setState`、`consumeImpact`，接入碰撞闷响／160 ms 轻震及生命周期回归。 |
| 2–5   | 已加入 μg 有限横向摩擦、渲染插值、车身高度弹簧／车轮平滑，浅海床吃水降至 0.15 m。选用低成本视觉悬挂方案，仍无竖直地面碰撞求解。抓地手感仍适合继续真人试玩调参。                    |
| 6–10  | 已用累计折线弧长与 BVH 统一查询、复用 out 参数、固定两子步、空间桶筛选及传送后立即刷新；巡航改三点曲率前视窗口。                                                                   |
| 11–14 | 路灯固定 top-k 选择、稳定槽位和平滑渐隐；事件补 400 m 回收、候选锚点缓存；可见性和休息镜头向量复用。原 passed 方向判断保留。                                                       |
| 15–21 | 静态景物按材质／阴影／空间格合批，停车湾实例化；画质改变后重新预热；共享地表高度表；bay 只在过渡范围参与混合；HDR 太阳固定世界方向；休息镜头统一地表基准；补 TerrainProfile。      |
| 22    | 当前无场景重建入口，不新增整场景 dispose 生命周期；保留为将来重建路径的要求。                                                                                                      |
| 23–27 | 调试默认固定种子；相机切换加驾驶模式守卫；resize 用 rAF 合并；HUD 脏检查和离屏底图；数字纹理速度按 2 km/h 分档。原小地图已缓存 Path2D，并非原文所称每帧重建900点路径。             |
| 28–30 | 已加偏好对象显式校验、设置 dialog／inert／焦点循环与恢复，以及 any-pointer 触摸显示。原 `null` 偏好本来就由 catch 回默认；这是健壮性改进，无法恢复存储中不存在的旧设置。           |
| P3    | 补齐撞击五帧／一次消费、144 Hz 插值／最短航向／传送、实际可见地表网格、180–300 m／接缝／时间倍率／长退事件、240–360 s 巡航预算及固定道路长度回归。                                 |

交叉复审额外修复：省电切换后路灯槽位不释放、画质预热后失焦仍恢复驾驶、按钮持焦导致驾驶键被过滤。类型检查、完整测试、构建及浏览器实测见 [验证记录](verification.md)。

本机最近点微基准（预热后 10,000 次）：96.87 → 7.36 ms；可合批静态网格 160 → 64。该数据不等于整帧性能承诺。原“审查未修改源码”仅描述下文历史审查阶段。

---

审查日期：2026-10-27。范围：`src/` 全部 18 个模块、`tests/` 10 组 56 项、`docs/` 两份说明。

**基线**：`npm run typecheck` 通过；`vitest run --pool=threads --no-file-parallelism` 10 组 56 项全部通过。（注：默认的 `npm test` 在本机的受限环境里因 `spawn EPERM` 无法启动 forks worker，属环境限制，不是代码问题。）

**总体判断**：这不是一个「欠债很多」的项目。分层清晰、每帧分配控制得当、错误处理（localStorage / WebAudio / 后视镜渲染状态）都有兜底，文档与实现基本吻合，且有大量真实浏览器验证记录。下面的问题按「对玩家体验的实际影响」排序，不按代码洁癖排序。

---

## 先纠正两条「看起来很吓人但不成立」的结论

审查过程中出现过三个高严重度判断，我已回源码逐一验证，**结论都是不成立**，记录下来避免后续误改：

### ~~阴影每帧全量重绘，且 autoUpdate 拦不住~~ —— 不成立

有观点认为 `renderer.shadowMap.autoUpdate` 只被 `enabled: false` 拦截，因此 3 个 1024² 级联每帧全量重绘。查 three r180 源码 `build/three.module.js:8464`：

```js
this.render = function ( lights, scene, camera ) {
  if ( scope.enabled === false ) return;
  if ( scope.autoUpdate === false && scope.needsUpdate === false ) return;
```

`autoUpdate` **确实**能拦住。省电模式走 `enabled = false`（`main.ts:151`），标准模式每帧重绘属预期设计（车灯、车辆、事件动画都在动，动态阴影是特性不是缺陷）。

→ 可选的优化（非缺陷）：把静态景物与动态物体分层，用 `needsUpdate` 按需重绘。收益存在，但需先测量，不作为改进项强行列入。

### ~~后视镜在 rest 模式下靠“座舱隐藏”副作用才跳过~~ —— 不成立

有观点认为 `main.ts:307` 只挡了 `paused`，`rest` 下靠副作用才不画镜子。实际 `cockpit.ts:439` 第一行就是显式守卫 `if (!this.root.visible) return;`，语义明确，不是副作用。

→ 唯一的实际改进空间：`main.ts:307` 的条件可以写成更直白的 `mode === 'driving'`，并在 `document.hidden` 时跳过。属可读性优化。

### ~~事件结束条件方向写反，自然事件永不消失~~ —— 不成立

`road.ts:50-51` 是 `ahead(from, to) = wrap(to - from)`，因此 `events.ts:107` 的 `ahead(anchor, roadDistance)` 表示「车已经驶过锚点多远」。实测枚举确认：车越过锚点 85 m 后该值为 85~1468，条件正确触发移除。方向是对的。

→ 但暴露了一个**真实的边界缺口**，见下面 P2 第 12 条。

---

## P0 · 影响可感知的手感与流畅度

### 1. 撞了没感觉：`impact` 被自己清零，且全项目无人消费

`driving.ts:110-115` 用「字段值不等于上次记录」判定「外部改过状态」：

```ts
if (
  !s.position.equals(this.lastPosition) ||
  s.speed !== this.lastSpeed ||
  s.heading !== this.lastHeading
)
  this.synchronize();
```

而 `update()` 末尾 `driving.ts:166` 会用刚体速度重算 `s.speed`。碰撞引起速度突变 → 下一帧此判断为真 → `synchronize()` → `driving.ts:100` 把 `impact` 清零。主循环几乎拿不到稳定的撞击强度。全库检索 `impact` 只出现在 `main.ts:229` 的 debug 快照里。

**建议**

- 用显式 `setState()` / `debugOverride()` 替代「浮点相等即外部修改」的隐式约定。
- `synchronize()` 不清 `impact`，或另存 `lastImpact` 供消费。
- 把 `impact` 接进 `Ambience`（一次闷响）和 `CameraRig`（几十毫秒位置抖动）。投入最小、手感提升最大的一处。

### 2. 弯道没有极限感：横向抓地是纯指数衰减

`driving.ts:156-158`：

```ts
const lateral = (vx * cos - vz * sin) * Math.exp(-grip * dt);
```

`config.ts:37` 的 `grip.asphalt = 12` 对应时间常数约 83 ms，横向速度被瞬间抹平，`s.slip` 长期接近 0；叠加 `yawResponse = 14` 的偏航阻尼（`driving.ts:142-147`），结果是「贴地绕轴旋转」，既不推头也不甩尾。

**建议** 改为抓地上限而非无限衰减：按 `μ·N·dt` 给横向速度一个上限（`clamp(lateral, ±maxLateral)`），沙地/水面降低 μ 得到打滑。参数从不可解释的 `grip: 12` 换成 `mu: 1.1` 之类并注明含义。

### 3. 高刷屏上的步进抖动：没有渲染插值

`main.ts:279` 只推进模拟，`FixedStepper`（`driving.ts:33-45`）不暴露 `alpha`；车身、接触阴影、粒子、镜头全读同一个离散状态（`main.ts:281-291`）。60 Hz 模拟 + 144 Hz 显示时每帧约采样同一位置 2.4 次，产生周期性抖动，跟车镜头的一阶低通只能把它变成低频摇摆。

**建议** `advance` 返回 `alpha = accumulator / CONFIG.step`；`Vehicle` 记录上一帧 `position/heading`，渲染时插值（heading 用最短弧插值避免 ±π 跳变）。改完后 `camera.ts` 的低通系数可显著放小，反应更跟手。

### 4. 路肩台阶是「瞬移」不是「颠簸」

`driving.ts:160` 每步把 `body.position.y` 写死为 `surface.height + 0.85`，`driving.ts:164,188` 又用解析高度覆盖 `s.position`。`0.04 → -0.08 → -0.25 → -1.1`（`config.ts:4-16`）的落差都是瞬间赋值，车辆没有竖直自由度，下路肩没有颠簸，车轮 `mount.position.y` 会瞬跳。

同时 `docs/architecture.md:53` 写「接触法线冲量由库求解」，但竖直方向没有任何求解对象（`physics.ts` 无地面 body，重力为零），表述与实现有出入。

**建议** 二选一并同步文档：

- (A) 给状态加带阻尼弹簧的 `verticalOffset`，让车轮与车身平滑过渡（成本低，立刻消除瞬跳）；
- (B) 真给地面建碰撞体（沿切线摆放的长条 Box），Y 交给求解器。

### 5. 入水后车沉到水面以下

`config.ts:12-14`：`shallows = -1.1`、`shallowsEdge = 67`，而水面在 `sea = -0.65`。`surfaceAt` 在 `offset > shallowsEdge` 后仍返回可行走地面高度 -1.1，车体整体没入水面 0.45 m，且 `water` 恒为 1，无法区分「涉水」和「水底」。

**建议** 让 `shallows` 不小于 `sea - 车身吃水`，或在 `surfaceAt` 中对超界处返回水面高度并标记「浮/沉」，由 `driving.ts` 加浮力或限制继续深入。

---

## P1 · 性能与稳定性

### 6. 每帧 3 次 900 段全量最近点扫描

`driving.ts:118` `road.nearest()` → `surfaceAt()` → `groundHeight()` → `surfaceAt()`（`road.ts:96` 未传第二参数，又算一次 `nearest`）→ `driving.ts:188` 再 `groundHeight()`。`nearest()`（`road.ts:66-86`）每次遍历 900 段，外加 `sample()` 里的 `getTangentAt + getPointAt`（Catmull-Rom 求值含弧长二分）。

**建议** 加弧长索引，或用上一帧 `distance` 做局部 ±N 段搜索（闭曲线保证收敛）；`groundHeight` 增加可传入 `near` 的重载，`driving.ts:188` 直接用已有 `surface.height` 删掉。

### 7. 弧长与参数两套度量混用

`road.ts:80` 把第 i 段中心弧长算成 `((i + u) * length) / points.length`，即假设等长；但 `points` 来自 `getSpacedPoints(900)`（`road.ts:43`），段长并不严格相等。而 `sample()`（`road.ts:53-65`）走 `getPointAt(d/length)` 是精确弧长。两套度量随累积弧长漂移，影响巡航前视点、`events.ts:85-87` 的区间判定和 UI 里程显示。

**建议** 构造时预计算累积弧长 `cum[]`；`nearest()` 用 `cum[i] + u·(cum[i+1]-cum[i])`，`sample()` 用 `cum` 反查 + 段内线性插值，既自洽又比 `getPointAt` 的二分更快。

### 8. 物理子步依赖浮点精确性

`physics.ts:74`：`Math.max(1, Math.ceil(dt / (1 / 120)))`。已实测：`dt = 1/60` 时比值恰为 2，行为正确。但这是「恰好」而非「保证」——一旦 `CONFIG.step` 改成 `1/50`，子步就不再是文档承诺的 2 次 120 Hz。

**建议** 用 `CONFIG.physics.substeps = 2` 常量直接 `world.step(dt / substeps)`，或 `Math.round` 替代 `ceil`，把「120 Hz」变成显式承诺。

### 9. 传送后碰撞体筛选滞后一帧

`physics.ts:65-73` 每步对约 900–1500 个障碍做 `distanceSquared` 筛选；`teleport/reset`（`driving.ts:195-209`）只改刚体位置，不立即重筛，新位置周围的障碍要等下一次 `update()` 才进世界。

**建议** `teleport/reset` 末尾显式 `physics.refresh(body.position)`；障碍按赛道弧长分桶，只查当前 ±2 桶。

### 10. 每帧分配与巡航时的 GC

- `cruiseInput`（`driving.ts:211-236`）每帧 `nearest()` + `sample()` 各一次（`nearest` 内部还会再 `sample`），并 `target.point.clone()`。巡航是可能长期挂机的模式，是主要 GC 源。
- 曲率用切线夹角（`driving.ts:224`），`curve * 15`（`driving.ts:225`）让弯中速度逐帧微抖，且不区分 S 弯与长弯。
- `camera.ts` 每次 `update` 新建 3 个 `Vector3`（渲染帧调用）。
- `road.ts:98-123` 的 `surfaceAt` 固定 `new Vector3()` 并按 15 个 bay 循环。

**建议** 临时向量提为模块级/类字段并加 `out` 参数；曲率改三点拟合并做前视窗口取最大值。

### 11. 路灯每帧全量排序

`lighting.ts:38-39` 每帧对全部路灯（`world.ts:275-286`，约 30–45 盏）算距离并 `sort` 后取前 4。同时 `light.position.copy(lamp.position)` 是瞬时跳变，第 5 近的灯会突然变成最亮的第 1 近，没有强度平滑。

**建议** 只在灯集合变化时重排或改用固定大小 top-4 选择；`intensity` 用 `MathUtils.damp` 平滑。

---

## P2 · 工程与可维护性

| #   | 项                                     | 位置                                   | 说明与建议                                                                                                                                                                                                                                                                                         |
| --- | -------------------------------------- | -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 12  | 事件滞留边界缺口                       | `events.ts:103-113`                    | `passed` 在 85–(环线一半，约 1468 m) 之间才触发移除。玩家掉头回退很长距离后 `passed` 会超过半圈，此时只剩 `age > duration` 兜底；若事件恰好在视野内（`visible`），两者都不成立，道具会滞留。建议补一条「与锚点直线距离 > 400 m 时强制 `finish()`」的兜底。**注意：这不是方向写反，原方向是对的。** |
| 13  | 事件抽取时批量分配                     | `events.ts:75-88`                      | 每次抽取对每个 kind 做 `Array.from({length:25})` + `filter` + `sort`，`road.sample` 每次新建多个 `Vector3`。建议缓存每个 kind 的候选锚点，只在 `from` 附近做窗口裁剪。                                                                                                                             |
| 14  | `visible()` / `restView()` 每帧分配    | `event-visuals.ts:215-227`、`:229-254` | 都在 `main.ts:188,288` 的每帧路径上做 `clone()` / `project()`。建议复用成员向量。                                                                                                                                                                                                                  |
| 15  | 静态景物未合批                         | `world.ts` `batch()`                   | 只有 6 类走实例化，停车湾 ×15、长椅 ×15、房屋 ×15、灯塔、山体 ×16 都是独立 mesh，主 pass 粗算 100+ draw。建议改成 `InstancedMesh` 或 `mergeGeometries`。                                                                                                                                           |
| 16  | 画质切换未重新预热                     | `main.ts:147-159`                      | `resize()` 切画质只改 pixelRatio 与 `shadowMap.enabled`，没重跑 `prepareGraphics`；而 `shadowMap.enabled` 参与着色器宏，切到标准画质时材质需重新链接，与 `warmup` 想避免的停顿相矛盾。建议切画质后重新预热一次。                                                                                   |
| 17  | `surfaceAt` 与可见网格各写一套高度阶梯 | `config.ts:4-16`、`world.ts`           | road/shoulder/land/sand/shallows 的魔法数字在两处重复、靠手工对应。建议抽成 `SURFACE_BANDS` 表供两边生成。                                                                                                                                                                                         |
| 18  | bay 距离污染 `pavementDistance`        | `road.ts:101-111`                      | 远离道路但靠近某个 bay 的点可能被判为铺装。建议仅在 `distance < transition` 或 `inBay` 时参与 `min`。                                                                                                                                                                                              |
| 19  | 环境反射随相机平移旋转                 | `ocean.ts` `envMapRotation`            | 由相机位置差计算，太阳方向不应随平移变化，表现为水面反射缓慢转动。建议只取相机朝向。                                                                                                                                                                                                               |
| 20  | 事件结束高度基准不一致                 | `event-visuals.ts:158` 与 `:229-254`   | `sync()` 用 `road.groundHeight`，`restView` 按固定高度构图，两者在非路面地形上会错位。建议统一用 `surfaceAt(...).height`。                                                                                                                                                                         |
| 21  | `keyof typeof terrain.grass`           | `driving.ts:121-126`                   | 类型约束脆弱。建议定义 `interface TerrainProfile` 并 `satisfies`；顺手给反直觉的 `water.rollingDrag = 0.2` 加注释。                                                                                                                                                                                |
| 22  | 无 `dispose()`                         | 全项目                                 | 单页应用且画质切换复用两套预建几何体（已确认 `ocean.ts:258-261` 是可见性切换），当前不构成泄漏；若将来出现「重建场景」路径需补。                                                                                                                                                                   |
| 23  | 调试种子不可复现                       | `main.ts:42`                           | `seed ?? String(Date.now())` 让默认行为不可复现，不利于对比两次 `coastDebug.snapshot()`。建议调试模式下默认固定种子。                                                                                                                                                                              |
| 24  | `camera` 分支缺模式守卫                | `main.ts:109-113`                      | 相邻的 `cruise`（`:105`）与 `reset`（`:114`）都有 `mode === 'driving'` 守卫，唯独 `camera` 没有。在开始/暂停界面按 C 会静默翻转 `prefs.camera` 并落盘，下次进入变成车内视角而用户以为是跟车。建议补齐守卫。                                                                                        |
| 25  | `resize` 未节流                        | `main.ts:160`                          | 直接挂在 `window.resize` 上，无 rAF 合并。拖动窗口时每秒可触发数十次，每次都 `setPixelRatio` + `setSize`（重建 drawing buffer）并触发 `shadows.updateFrustums()`。手机地址栏收起/展开也会触发。建议用 rAF 合并，且仅在 `aspect` 实际变化时调 `cockpit.resize()`。                                  |
| 26  | HUD 10Hz 无脑重写 DOM                  | `ui.ts:136-155`                        | 每 100ms 写 5 次 `textContent` + 切换若干 class，即使值没变；小地图整幅 `clearRect` 后重描 900 点路径。建议脏检查 + 静态路径预渲染到离屏 canvas。                                                                                                                                                  |
| 27  | 仪表读数 key 抖动                      | `cockpit.ts:412-415`                   | `key` 含未量化的 `speed`，巡航定速时在 44/45 之间抖动会导致 10Hz 满频重绘并每 100ms 上传一张 768×88 纹理。建议把速度量化到 2 km/h 一档。                                                                                                                                                           |
| 28  | `saved` 为 `null` 时全量丢设置         | `ui.ts:21-36`                          | `JSON.parse('null')` 返回 `null`，随后 `saved.environment` 抛 TypeError，被外层 `catch` 吞掉后整体回落默认值，用户所有偏好静默丢失。建议先校验 `saved && typeof saved === 'object'`。                                                                                                              |
| 29  | 设置面板无焦点管理                     | `ui.ts:84-89`                          | 面板是全屏遮罩但无 `role="dialog" aria-modal` 与焦点陷阱，Tab 会穿到被遮挡的工具栏按钮上；关闭后焦点落到 `body`。建议加 `aria-modal` + `inert` 或简易 Tab 循环。                                                                                                                                   |
| 30  | 触摸设备判定遗漏混合输入               | `style.css`                            | 只在 `@media (pointer: coarse)` 下显示触摸控件，带触摸屏的笔记本（`pointer: fine`）用户触摸时看不到虚拟按键。建议改用 `any-pointer: coarse` 或 `navigator.maxTouchPoints > 0`。                                                                                                                    |

---

## P3 · 测试覆盖缺口

1. **`impact` 生命周期**：`physics.test.ts` 只断言撞击那一帧 `impact > 0.1`，恰好绕开第 1 条。补一条「撞击后 5 帧内 `impact` 仍 > 0.1」会立刻暴露它。
2. **渲染插值**：现有测试只比对「模拟位置」，不比对「渲染位置」，第 3 条改动后需要新断言。
3. **地表高度连续性**：`grounding.test.ts` 只有 4 个离散 offset。建议遍历 `offset ∈ [-80, 80]` 断言 `|road.groundHeight(p) - 可视网格高度| < 0.02`，重点覆盖 6.3 / 28 / 55 / 67 四个边界。
4. **事件边界**：`events.test.ts` 未覆盖 180–300 m 窗口、`timeScale` 对 `remaining` 的影响、环线接点处的 `wrap()`，也未覆盖上面第 12 条的滞留场景。
5. **巡航未设耗时预算**：一圈巡航只断言 `maxOffset`，建议加 240–360 s 的耗时区间断言。
6. **`road.length` 未固定**：`events.test.ts` 依赖固定种子，但道路长度由 `arcLengthDivisions` 决定；建议断言其近似值，避免道路调整后测试静默换序列。

---

## 值得肯定、改代码时别误伤的做法

- 每帧对象复用（`lighting.ts` 的 `ranked` 原地更新、粒子固定缓冲区）与「按类型缓存事件模型」。
- 后视镜 `try/finally` 完整恢复了 renderTarget / viewport / `shadowMap.autoUpdate` / 座舱可见性（`cockpit.ts:438-464`）。
- 音频节点在 `onended` 里断开连接（`audio.ts:84-87`）。
- `localStorage` 读写与 `AudioContext.resume` 均有 try/catch 兜底（`ui.ts:20-44`、`audio.ts:39-43`）。
- 启动前 `prepareGraphics` 预热材质与几何体，把首帧停顿前移到加载阶段。
- 场景与事件使用独立随机源，植被改动不影响事件序列。
- 固定光源数量（4 路灯 + 2 前照灯）避免经过路灯时反复改变着色器变体。

---

## 建议的动手顺序

1. **第 1 条**（`impact` 打通 → 撞车音效 + 镜头轻震）——体验收益/成本比最高。
2. **第 3 条**（渲染插值）——高刷屏用户立刻能感觉到。
3. **第 6、7 条**（最近点索引 + 弧长自洽）——一次改动同时降 CPU 并修掉漂移。
4. **第 4、5 条**（竖直过渡 + 入水高度）——需与 `docs/architecture.md:53` 的表述一起改。
5. **第 15、16 条**（静态合批 + 切画质预热）——性能，需先测量再动。
6. **第 2 条**（抓地模型）——涉及手感调参，建议有真人试玩反馈时再做。

---

_本次审查未修改任何源码，`docs/improvements.md` 为新增文件。文中所有行号均已在源码中核对；`typecheck` 与 56 项测试保持通过。_
