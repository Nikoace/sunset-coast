# 视觉精致化改造 Spec（Graphics Polish）

> 状态：提案（proposal）· 未实现 · 2026-10-28
> 目标：把当前「low-poly + heightfield 程序化场景」的**粗糙观感**提升为「风格化但精致」，在不改动核心玩法/物理/路线架构的前提下，主要靠材质、光照、后处理、水面、色彩分级来拔高画面。
> 关联：[架构说明](architecture.md) · [改进点清单（代码/性能）](improvements.md) —— 本文档只谈**视觉**，与性能清单正交。

---

## 0. 背景与定位

- 本项目**不是体素（voxel）游戏**：没有方块网格、没有 marching cubes。地形是 8 m 网格的连续高度场（`lake-terrain.ts` `LakeTerrain`），景物是 Three.js 几何体程序化拼装（`coastal-vegetation.ts` / `coastal-props.ts` / `lake-scenery.ts`）。
- 「粗糙」主要来自 5 处，按影响排序：**材质/光照 > 后处理缺失 > 水面 > 几何分段 > 环境叙事（雾/调色）**。
- 结论：**优先靠材质 + 光照 + 后处理**提升观感（性价比最高），几何面数放在最后按帧率余量补。加面数不是第一手段。

### 现状事实（来自源码核对）

| 项 | 现状 | 位置 |
| --- | --- | --- |
| 渲染器 | 单 `WebGLRenderer`，`ACESFilmicToneMapping`，exposure 1.08，`PCFSoftShadowMap`，`antialias: true` | `main.ts:34-42` |
| 主循环 | 单 `renderer.setAnimationLoop`，循环末尾 `renderer.render(world.scene, rig.camera)` | `main.ts:584-649` |
| 画质档 | `prefs.quality ∈ {'standard','eco'}`；eco 关阴影、pixelRatio 上限 1（标准 1.6） | `main.ts:392-415` |
| 后处理 | **无**（直接 `renderer.render`） | `main.ts:648` |
| 地形材质 | `MeshStandardMaterial{ vertexColors, roughness:1 }` + 程序化**颜色** `map`（128² DataTexture），**无法线贴图** | `lake-scenery.ts`、`surface-textures.ts` |
| 水面材质 | `MeshPhysicalMaterial{ roughness:0.24, normalMap: rippleNormals, envMap }`，平面扇形，单层法线 | `lake-scenery.ts`、`ocean.ts` |
| 植被 | `MeshStandardMaterial{ roughness:0.92, flatShading:true }`；树干 `Cylinder(7段)`、树冠 `Dodecahedron(0)`、松 `Cone(7段)`；`InstancedMesh` 分格实例化 | `coastal-vegetation.ts` |
| 天空 | `ShaderMaterial` 天空球 + 太阳/月亮 `MeshBasicMaterial`；`CycleSky` 时钟驱动，PMREM 复用 | `day-night.ts` |
| 雾 | `scene.fog`，颜色随 `horizon` 更新 | `day-night.ts:128` |
| 场景切换 | `SceneTransition` 在 `renderer.render` 后同步 `drawImage` 抓帧 | `main.ts:155`、`app/scene-transition.ts` |
| 可用的后处理 addons | `EffectComposer / RenderPass / UnrealBloomPass / GTAOPass / SSAOPass / SMAAPass / FXAAPass / OutputPass`（three r180 `examples/jsm/postprocessing`） | `node_modules` |

> ⚠️ **关键约束**：`SceneTransition.capture()` 依赖「`renderer.render(...)` 之后 drawing buffer 仍可读」来抓整帧。一旦渲染改走 `EffectComposer`，抓帧必须改为从 composer 的读缓冲取像素，否则切换时的「旧画面冻结」会变黑/变空。见 §7。

---

## 1. 目标与非目标

**目标**
- 观感从「低配程序化」提升到「有氛围、有层次、不塑料」。
- 保持现有 low-poly 艺术方向，不追求写实。
- 每条改动可独立开关（画质档 / 特性开关），eco 档必须仍能跑。
- 不改物理、驾驶手感、路线数据、UI 结构。

**非目标**
- 不做体素化、不做写实材质扫描贴图、不引入外部美术资源（继续本地程序化生成）。
- 不引入需联网的资产/HDR 环境贴图；仍用 `CycleSky` 的 PMREM 目标。
- 不做 SSR 级实时反射（可选项里用低成本近似）。

---

## 2. 优先级路线（建议落地顺序）

> 原则：先用**后处理 + 材质贴图**拿到 80% 观感收益，再补水面与环境叙事，几何细节最后。

| 阶段 | 内容 | 观感收益 | 成本 | 风险 |
| --- | --- | --- | --- | --- |
| **A** | 后处理管线（Bloom + SSAO/GTAO + SMAA + OutputPass），eco 降级 | ★★★★★ | 中 | 中（接入抓帧路径） |
| **B** | 地形/道路细节法线贴图 + colorSpace 一致性 + 半球光接时钟 | ★★★★☆ | 中 | 低 |
| **C** | 水面升级（双法线 + 菲涅尔 + 深度渐变），顺带湖面几何修正 | ★★★★☆ | 中高 | 中 |
| **D** | 环境叙事：雾/空气透视精细调色 + 远景层次 | ★★★☆☆ | 低 | 低 |
| **E** | 几何细节：植被分段/树冠细节/卡片叶片（按帧率余量） | ★★☆☆☆ | 中 | 低 |

每阶段结束都要：`typecheck` + 全测试通过 + 浏览器实测（标准/eco 两档）+ 记录 `renderer.info`。

---

## 3. 阶段 A — 后处理管线（最高性价比）

### 3.1 方案
引入 `EffectComposer`，pass 顺序：

```
RenderPass(scene, camera)
  → UnrealBloomPass（threshold 0.9, strength 0.35, radius 0.4）
  → SSAOPass 或 GTAOPass（可选，见 3.4）
  → OutputPass（tone mapping + colorSpace 统一在此，避免重复 tonemap）
```

- **tonemapping 迁移**：接入 composer 后，须关闭 renderer 侧的自动 tonemap 表现或让 `OutputPass` 统一处理（Three 建议 `renderer.toneMapping` 保留 + `OutputPass` 负责最终输出；需实测避免「双重 tonemap 过曝/发灰」）。
- **resolution**：composer `setSize(size×pixelRatio)` 与 `resize()` 中的 `renderer.setSize` 保持同步；`UnrealBloomPass` 分辨率通常用半分辨率省算力。

### 3.2 接入点（最小侵入）
1. 在 `boot()` 中 `renderer` 初始化后创建 `EffectComposer` + `RenderPass` + passes；
2. `resize()` 里追加 `composer.setSize(...)` + 各 pass 分辨率；
3. 主循环末尾 `renderer.render(...)` → `composer.render(dt)`；
4. `quality('eco')` 时：关闭 SSAO、bloom 降到弱档或关、SMAA 保底。

### 3.3 ⚠️ 与 `SceneTransition` 的兼容（必须处理）
- 现状：`changeRoute` 先 `renderer.render(...)` 再 `transitionFrame.capture(renderer.domElement)`。
- 改后：抓帧改为「渲染一帧到 composer → 读 `composer.readBuffer` / 或对 `renderer.domElement` 仍可用（若 composer 直接输出到屏幕则 canvas 仍是最终画面）」。需明确 composer 是**渲染到屏幕**还是**离屏**：
  - 若 `composer.renderToScreen = true`（默认），最终画面在 canvas 上，`drawImage(canvas)` 仍可用 → **优先此方案，兼容性最好**。
  - 需实测：composer 输出到屏幕后，同一帧内 `drawImage` 能读到内容（drawing buffer 默认是瞬态的，但只要不触发下一次 clear 即可读）。
- 验收：切图时旧画面仍能冻结显示，不黑屏、不全白。

### 3.4 SSAO vs GTAO
- `GTAOPass`（r180 提供）质量更高、对 low-poly 遮挡更稳，但 API 较新、参数敏感。
- `SSAOPass` 更经典、更省。建议：**先上 SSAOPass 验证管线**，稳定后再评估换 GTAO。
- 两者都必须能 `quality==='eco'` 时整段关闭（并 `composer` 降核或直接 `renderer.render` 快速路径）。

### 3.5 验收标准
- 标准档：日落、水面反光、暖灯、太阳有柔和 bloom；树叶间/码头桩底/建筑角落有接触暗部。
- eco 档：后处理全部可关，帧率不劣于现状（目标 ≥ 现状 P95）。
- 切图黑屏回归不出现。
- `renderer.info.render.calls` 增量记录；`docs/verification.md` 补一段实测。

---

## 4. 阶段 B — 材质与光照细节

### 4.1 地形/道路细节法线
- 现状：`terrainMaterial()` 只有颜色 `map`，无 `normalMap` → 大面片在光下是平的。
- 改动：在 `surface-textures.ts` 为每种 `style`（asphalt/sand/grass/gravel）**程序化生成一张法线贴图**（从现有噪声高度场用 Sobel 求法线，128² 或 256²，平铺），赋给 `material.normalMap` + `normalScale`（0.3~0.6）。**复用现有 `textures` Map 的缓存机制**。
- 风险：法线贴图需 `colorSpace = NoColorSpace`（与颜色贴图不同），否则法线会偏色。注意区分。

### 4.2 colorSpace 一致性
- 审查已发现湖畔标志牌 `CanvasTexture` 缺 `SRGBColorSpace`（`lake-scenery.ts` `sign` 处）。**全项目扫一遍**所有 `CanvasTexture` / `DataTexture` 的 `colorSpace`，颜色贴图一律 sRGB、数据/法线贴图 NoColorSpace。

### 4.3 光照接入时钟
- 现状：`CycleSky` 已驱动太阳/月亮/CSM/hemisphere。检查 `HemisphereLight` 的 sky/ground 颜色是否也随时间平滑过渡（`daylight` 曲线），让黄昏/清晨有冷暖呼吸。
- 让 `scene.fog.color` 与 `hemisphere`/天空色更一致（现已有，验证是否够顺）。

### 4.4 验收
- 近景地面在斜光下能看到细纹理起伏，而非纯色块。
- 湖/海标志牌颜色与海岸一致，不发灰/过亮。
- 无新增 colorSpace 相关色偏。

---

## 5. 阶段 C — 水面升级（招牌）

### 5.1 材质
- 现状：单层 `rippleNormals`，`MeshPhysicalMaterial`。
- 目标：
  - **两层法线滚动**（不同速度/方向叠加）形成细腻水纹；
  - **菲涅尔边缘**（掠射角更亮/更透明，正视更暗）；
  - **深度渐变着色**：浅水偏绿蓝、深水偏深蓝（可用顶点色或按到岸距离近似，或给地形加 `depth` 属性）；
  - **环境反射继续走 `CycleSky` 的 PMREM 目标**（低成本，不引入 SSR）。

### 5.2 顺带修湖面几何（审查 H1）
- 现状：湖面是 180 弦 `ShapeGeometry` 扇形，覆盖 17.8% 陆地（实测），山脊处看到「干墙 + 远水塘」。
- 改动二选一：
  - **(推荐)** 用高度场做 **marching-squares at y=0** 生成真实水线多边形，再三角化；
  - 或**整平面 + depth-fade shader**（按 `terrain.sample` 高度决定透明度），实现简单、成本低。
- 同时把 `lake-terrain.ts` 岸坡公式 `-68-(land-1.5)*4.1` 的**坡宽上限**钳到固定带，避免山脊出现 118 m / 27.5% 陡墙。

### 5.3 验收
- 望湖台俯瞰能看到完整湖面，而非干陡坎。
- 水面有层次反光与边缘透明，非单一色块。
- eco 档水面降级但不出错。

---

## 6. 阶段 D — 环境叙事（便宜，常被忽略）

- **雾/空气透视**：fog 颜色随昼夜 + 视距渐变，远景自然「呼吸」；可加轻微高度雾（低处更浓）。
- **远景层次**：远处山体/云 billboard、海岸线远景剪影，破除「空」。
- **色彩分级**：ACES 之上加一层轻 LUT 或三色 balance，统一黄昏暖调——氛围游戏 80% 靠调色。
- **验收**：远景不再「一刀切空」，整体色调统一、昼夜各有情绪。

---

## 7. 阶段 E — 几何细节（最后，按帧率余量）

- 植被：树干/树冠 7 段 → 10~12，树冠 `Dodecahedron(0)` → `Icosahedron(r,1)`，树冠加 alpha-tested 卡片叶片叠层。**必须保持 `InstancedMesh`**。
- 地形网格 8 m → 5~6 m（先试点），或做近景 LOD/clipmap（贵，暂缓）。
- 太阳/月亮加 additive 光晕或交给 bloom。
- 验收：近景植被有层次不棱角；帧率与内存（`renderer.info`）不超预算。

---

## 8. 画质档策略（standard / eco）

| 特性 | standard | eco |
| --- | --- | --- |
| 后处理 | Bloom + SSAO + SMAA + OutputPass | 全关（或仅 SMAA），走 `renderer.render` 快速路径 |
| pixelRatio | ≤ 1.6 | ≤ 1.0 |
| shadowMap | 开 PCFSoft 1024² | 关（现状） |
| 地形法线贴图 | 开 | 开（贴图成本低，可不降） |
| 水面 | 双层法线 + 菲涅尔 | 单层法线 |
| 植被细节 | 高分段 | 低分段（保留现有） |

> eco 必须维持现状级帧率，作为低端机兜底。

---

## 9. 风险与回滚

| 风险 | 缓解 |
| --- | --- |
| 后处理接入导致切图黑屏 | §3.3 明确 composer 渲染到屏幕路径；先做冒烟实测再全量接 |
| 双重 tonemap 过曝/发灰 | OutputPass 统一；保留曝光参数校准，逐档目测 |
| SSAO/GTAO 移动端过慢 | eco 全关；标准档先 SSAO，再评估 GTAO |
| 法线贴图 colorSpace 错导致偏色 | 法线/数据贴图强制 NoColorSpace，颜色贴图 sRGB |
| 后处理每帧分配/GC | 复用 pass 实例，`resize` 只在尺寸变化时 `setSize` |
| 内存增长（多 pass render target） | 记录 `renderer.info`；`dispose` 在路线切换/画质切换时按需 |
| 与 `SceneTransition` 抓帧冲突 | §3.3 方案；失败则切图降级为「直接切、不冻结旧帧」 |

**回滚**：后处理、水面、法线贴图均设计为特性开关（可用 `prefs.graphics` 扩展或 URL `?fx=0` 调试开关关闭），任一阶段出问题可单点关掉回到现状。

---

## 10. 新增/改动文件预估

| 文件 | 改动 |
| --- | --- |
| `src/presentation/post-processing.ts`（新） | 封装 `EffectComposer` + passes + `quality()`/`resize()`/`render()` |
| `src/main.ts` | 创建/接线 composer、主循环改 `composer.render`、`resize` 同步、`SceneTransition` 抓帧适配 |
| `src/world/surface-textures.ts` | 生成并缓存法线贴图，赋 `normalMap`/`normalScale` |
| `src/world/lake-scenery.ts` | 水面双法线/菲涅尔/深度；标志牌 colorSpace；湖面几何（marching-squares 或 depth-fade） |
| `src/world/lake-terrain.ts` | 岸坡宽度钳制；可选加 `depth` 属性/水面高度查询 |
| `src/world/day-night.ts` / `lighting.ts` | hemisphere/fog 颜色接时钟曲线；必要时加调色 |
| `src/presentation/style.css` | 若加 UI 开关（可选） |
| `docs/verification.md` | 每阶段实测记录 |
| `tests/` | 见 §11 |

---

## 11. 测试与验收

- **单测（纯函数/DOM-free 部分）**：
  - 法线贴图生成：给定噪声高度场，Sobel 法线向量单位为 1、Z 分量符号正确；
  - marching-squares 水线：闭合、点在界内、与高度场 y=0 一致；
  - colorSpace 断言：所有程序化纹理 `colorSpace` 符合类型约定（颜色 sRGB / 数据 NoColorSpace）。
- **集成/浏览器实测**（沿用项目 verification.md 风格）：
  - 标准/eco 各录一段：日落、湖面、暖灯、切图往返、休息镜头；
  - `renderer.info.render.calls` / `memory.geometries/textures` 前后对比；
  - 帧时 P95/max 采样，确认 eco 不劣化；
  - 切图冻结旧帧不黑屏。
- **回归**：现有 117 项测试不得因视觉改动失败（尤其 `scene-switch`、`lighting`、`day-night`、`world`）。

---

## 12. 里程碑（建议）

1. **M1（阶段 A）**：后处理管线落地 + 抓帧兼容 + eco 降级。→ 第一个可对比的观感跃变。
2. **M2（阶段 B+D）**：法线贴图 + colorSpace + 雾/调色。→ 材质与氛围。
3. **M3（阶段 C）**：水面升级 + 湖面几何修正。→ 湖畔卖点兑现。
4. **M4（阶段 E）**：几何细节按帧率补齐。

> 每个里程碑独立可验收、可回滚；建议每个里程碑单独提交（`feat(graphics): ...`），与上一轮 `refactor` / 功能提交分离，便于 review 与对比。

---

## 13. 待确认的开放问题

1. 后处理 composer 采用**渲染到屏幕**（`renderToScreen=true`，兼容现有 `drawImage` 抓帧）还是**离屏 + 手动呈现**？——倾向前者，需 M1 冒烟验证。
2. 目标设备下限（是否必须支持纯移动端 / 低端集显）？决定 eco 档的激进程度与 SSAO 是否默认关。
3. 是否可接受引入 `LUTPass` + 一张 32³ LUT 纹理（本地生成，非外部资源）做调色？还是坚持零纹理资产、纯 shader 调色？
4. 是否把「视觉开关」暴露到设置面板（音量/画质旁边加「特效」档），还是仅 URL 调试参数？

---

_本文档为改造提案，尚未改动源码。落地时每阶段按 §11 验收，并在 `docs/verification.md` 追加实测记录。_
