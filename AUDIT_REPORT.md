# D&D 5e VTT（秘境桌台 · Arcane Table）全栈深度体检报告

> **审计范围**：`shared/`、`server/`、`client/`、`tests/` 全量源码只读审计（基于实际代码行号与函数/组件名，未修改任何业务代码）  
> **静态类型校验**：`npm run typecheck` 三端（`shared` / `server` / `client`）全部通过，零编译错误；全库仅存 1 处显式 `any`（`server/src/sockets/v27Handlers.ts:239`）。  
> **状态分类标准**：「**已完整自动化**」「**半自动（仅展示或需手动改数）**」「**有 UI 入口但逻辑未接通/写死**」「**完全缺失**」

---

## 一、体检总览

### 1.1 项目当前成熟度评估

**综合评级：B+（高功能完成度 · 生产可用级原型，但存在安全边界漏洞、状态同步隐患与局部规则/性能债务）**

- **核心亮点**：
  - **规则覆盖广度极高**：在纯 Web 轻量 VTT 形态下，已深度实现 12 职业 1–20 级成长框架、两步式战斗结算、PHB p.197 抗性/易伤/重甲大师顺序、全局反应窗口（护盾术回滚/反制/吸收元素/羽落术/直觉闪避/战技/怪物招架）、持续法术领域、墙体/门扉/自动视野驱雾、71 种 SRD 怪物机制与离线 Web Audio 音效。
  - **工程类型纪律优秀**：TypeScript 严格模式全通过，前后端共享 `@dnd-vtt/shared` 纯函数规则层，基本杜绝 `any` 泛滥。
- **核心短板**：
  - **服务端信任边界与健壮性不足**：`clientId` 暴露导致可零成本劫持 DM 会话；多个核心战斗/施法 Socket 事件缺少权限与归属校验；未包裹 `try/catch` 的事件处理与无 Schema 校验的快照导入可直接导致 Node.js 进程崩溃；部分核心变更漏调 `markDirty()` 存在重启丢数据风险。
  - **前后端状态同步与性能瓶颈**：前端 **30/30** 处 `useVttStore()` 调用均未使用 selector，任意事件触发全树重渲染；地图/模组编辑高频广播包含数 MB base64 `imageUrl` 的全量对象；Tailwind v3 中混用了不存在的 `z-35`、`z-15`、`bg-crimson-600/800/950`、`backdrop-blur-xs`，导致 AoE 模板被遮挡、大量红色确认/危险按钮背景透明。
  - **5e 规则“最后一公里”断点**：脱甲 AC 不回落、抗性只增不减、兼职主职升级覆写法术位与额外攻击错算、变体负重两套重量算法冲突且速度惩罚未接通、幸运重掷与护卫风格算错加值、多处专注替换不清理旧领域、DM 点击怪物专注弹窗误用本地人物卡。

### 1.2 最急需修复的 Top 5 问题

| 排名 | 级别 | 问题摘要 | 核心影响 |
| :---: | :---: | :--- | :--- |
| **#1** | **P0** | **DM 身份劫持与服务端防剧透/权限击穿**（`sanitizer.ts:14` + `roomHandlers.ts:127-156` + `diceHandlers.ts` / `combatHandlers.ts`） | 任意 PL 读取 `members` 中泄露的 DM `clientId` 即可直接以 DM 重连并获取全部机密/密码；且多条战斗事件无归属校验，中立 NPC 泄露完整 `statBlock` 与精确 HP/AC。 |
| **#2** | **P0** | **服务端未捕获异常与无校验快照导入导致整服崩溃 + 多处漏 `markDirty()` 丢数据**（`roomHandlers.ts:841`、`combatHandlers.ts:3271`、`mapHandlers.ts`、`moduleHandlers.ts`） | 非法骰子表达式或缺失字段的存档/模组 JSON 可瞬间打崩服务器；移动棋子、导入模组、创建商店/任务等未触发落盘，重启即丢失。 |
| **#3** | **P0** | **全量 Store 无 Selector 重渲染风暴 + 数 MB Base64 全量广播 + Tailwind v3 无效类破坏图层/按钮**（`useVttStore` 全 30 处、`BattleMapCanvas.tsx`、`DmConsole.tsx`、`tailwind.config.ts`） | 拖棋子/刷迷雾/改模组文本时高频广播数 MB 底图且全树重渲染导致严重卡顿；`z-35` 无效使法术 AoE 模板被迷雾与棋子遮挡，`bg-crimson-600/950` 使关键按钮背景透明。 |
| **#4** | **P1** | **高频战斗核心数值 Bug 群（优劣势抵消破坏、幸运重掷/护卫风格错算、专注清理断链与怪物专注误用本地卡）**（`CombatTurnDock.tsx`、`CombatResolutionStrip.tsx:1136`、`combatHandlers.ts:4049`、`HandoutModal.tsx:63`） | 实战跑团核心结算频繁算错：幸运重掷用 `rollTotal - 5` 估算加值、护卫风格裸掷 d20 对比 AC、DM 点怪物专注弹窗误用 PL 人物卡且永不中断怪物专注、新专注不清理旧领域/力墙。 |
| **#5** | **P1** | **人物卡衍生联动与兼职/装备严重断点（脱甲 AC 不回落、抗性只增不减、兼职主职升级覆写法术位、变体负重板甲算 1 lb 且未降速）**（`rules5e.ts:2102, 3996`、`roomHandlers.ts:253`、`CharacterModals.tsx:133, 544`） | 玩家正常穿脱装备、卸下抗性饰品、兼职升级或开启变体负重房规时，核心面板数值永久错位或完全失效。 |

---

## 二、5e 规则自动化覆盖度矩阵

| 规则模块 | 当前状态 | 自动化缺口说明 | 代码位置 | 优先级 |
| :--- | :--- | :--- | :--- | :---: |
| **1–20 级基础升级（HP 增长 / CON 追溯）** | 半自动（仅展示或需手动改数） | 固定均值与掷生命骰、单职 ASI 提 CON 追溯、强健/龙脉均已实现；但**丘陵矮人掷生命骰漏加 +1**，**手动/DM 改 CON 不追溯 HP**，**兼职路径漏加丘陵矮人与强健**，建卡第 2/3 步预览漏读亚种与实际 AC/速度。 | `client/src/components/character/CharacterModals.tsx` (`LevelUpModal`, L150-177, L675, L763)<br>`client/src/components/character/CharacterBuilderModal.tsx` (L891, L1199) | P1 |
| **熟练加值（PB）随总等级重算** | 已完整自动化 | 按 `Math.ceil(level / 4) + 1` 在所有检定、豁免、攻击、法术 DC 中动态实时计算，无缓存过期。 | `shared/src/constants/dnd5e.ts` (`calcProficiencyBonus`, L1040)<br>`shared/src/utils/rules5e.ts` (L1501, L1515, L3264) | P3 |
| **子职选择（1/2/3 级）** | 已完整自动化 | 12 职业解锁等级全部符合 PHB；缺口为每职业仅 2–3 个核心子职，且大地结社无地形法表、龙脉术士无元素分支、图腾勇士写死熊图腾。 | `shared/src/constants/srdProgression.ts` (`CLASS_SUBCLASSES`, L201-294) | P3 |
| **ASI / 专长二选一与 20/24 上限** | 半自动（仅展示或需手动改数） | 4/8/12/16/19（战士 6/14、游荡者 10）自动触发且写入有 `Math.min(20)`；但 **UI 不禁选已满 20 属性（静默吞点）**；**变体人类 1 级半专长（坚韧/重甲大师）未加属性与豁免**；**野蛮人 Lv.20 原初斗士（+4/+4 上限 24）与无限狂暴仅文本未接通**。 | `client/src/components/character/CharacterModals.tsx` (L487-527, L1254-1281)<br>`client/src/components/character/CharacterBuilderModal.tsx` (L259-263)<br>`shared/src/constants/srdProgression.ts` (L570, L789) | P1 |
| **职业专属选项（战斗风格/战技/专精/魔法秘密）** | 已完整自动化 | 战斗风格（6 种）、战斗大师战技（含卓越骰升级）、专精（+2×PB）、魔法秘密均已实装；仅缺冠军 Lv.10 风格去重与战技升级替换。 | `shared/src/constants/srdProgression.ts` (L487-532)<br>`shared/src/constants/srdFeatureActions.ts` (L4-19)<br>`client/src/components/character/CharacterModals.tsx` (L224, L603, L1464) | P3 |
| **魔能祈唤 / 秘法奥义 / 魔契恩赐** | 半自动（仅展示或需手动改数） | 数量与等级符合 PHB，部分祈唤（苦痛/斥力/长枪/魔鬼视界/影甲）已实装；但祈唤未去重/替换、`诡诈影响` 等未授熟练/免费法术；**秘法奥义候选池未按邪术师法表过滤**（可选医疗术/祈愿术）；契约之刃仅文本。 | `shared/src/constants/srdProgression.ts` (L496-549)<br>`client/src/components/character/CharacterModals.tsx` (L202-208, L1135-1190, L1511-1534) | P2 |
| **术士超魔法（Metamagic）** | 有 UI 入口但逻辑未接通/写死 | 升级可勾选超魔法，但**战斗栏对所有 2 级+术士直接展示全部 6 种**；**`empowered` 与 `careful` 扣术法点无任何效果**；**`twin` 单体法术攻击丢弃第 2 目标**；`subtle` 未防服务端法术反制。 | `client/src/components/combat/CombatTurnDock.tsx` (`handleCastSpell`, L2893-3015, L3757, L6246-6255) | P1 |
| **游侠宿敌 / 自然探索者** | 完全缺失 | 全库无数据定义、无 UI 入口、无规则判定。 | 无对应实现 | P3 |
| **龙裔血统与龙息** | 有 UI 入口但逻辑未接通/写死 | 建卡可选 5 系龙裔血统且对应抗性生效，但**龙息吐息写死为火焰+敏豁+15尺锥**，完全忽略所选血统元素与线/锥形状。 | `client/src/components/character/CharacterBuilderModal.tsx` (L669)<br>`shared/src/constants/srdFeatureActions.ts` (`buildRacialFeatureKit`, L764-799) | P2 |
| **兼职系统（Multiclassing）** | 半自动（仅展示或需手动改数） | 12 职业前置条件与合并施法位算法正确；但存在**严重缺陷**：① **主职业升级按总等级覆写合并法术位与主职特性**；② **Extra Attack 用总等级查主职业**（战士 3/法师 2 错拿 2 打，法师 1/战士 5 永远 1 打）；③ 兼职护甲/武器/技能熟练**完全缺失**；④ 副职业无子职/ASI/选法向导、无分职业法术准备/DC；⑤ 3 职兼职漏检副职前置；⑥ 无甲防御未按先获锁定。 | `shared/src/utils/rules5e.ts` (`evaluateMulticlassEligibility5e`, L3912-4012)<br>`client/src/components/character/CharacterModals.tsx` (L133-144, L544-550, L753-805)<br>`client/src/stores/useVttStore.ts` (L2178) | P1 |
| **衍生数值全链路联动** | 半自动（仅展示或需手动改数） | 调整值/技能/豁免/被动/先攻/法术 DC/武器命中实时派生；但**改六维不重算 AC**、**脱甲 AC 不回落**、**服务端抗性并集只增不减**、**PL 调力竭不触发 4 级 HP 减半与 6 级即死**、**升级提 CHA/WIS 不重算资源上限**、**DM 改卡漏同步专长/灵光与武器**。 | `shared/src/utils/rules5e.ts` (`computeEquipmentDerivedStats5e`, L2102-2124)<br>`server/src/sockets/roomHandlers.ts` (L251-272, L620-660)<br>`client/src/components/character/CharacterSheet.tsx` (L2149) | P1 |
| **先攻、排序、回合与轮次推进** | 半自动（仅展示或需手动改数） | 回合推进、跳过死怪/放逐、轮次递增、先攻 20 巢穴动作、反应在自己回合初重置均已自动化；但**先攻掷骰未吃力竭 L1/中毒/恐慌劣势与野蛮人野性本能优势**；平局仅比 `initBonus` 无二次破平/手动换序；**`combat:set-faction` 排序漏 `initBonus` 且可能错乱 `activeTurnIndex`**。 | `server/src/sockets/combatHandlers.ts` (`sortCombatantsDesc`, L68-78; `advanceTurn`, L866-1208; `combat:set-faction`, L4908, L4943) | P1 |
| **动作经济与标准战斗动作** | 已完整自动化 | 动作/附赠/反应/移动力/额外攻击/多重攻击、疾走/撤离/回避/躲藏/协助/预备/擒抱/推撞/起身均完整落地；小缺口：PC 剩余额外攻击仅存前端（刷新丢失）、疾走按基础移速而非力竭/缓慢后有效移速、**巨像杀手无限触发**、角色卡手掷敏豁漏 `回避` 优势。 | `server/src/sockets/combatHandlers.ts` (`resetCombatantTurnEconomy`, L80-241)<br>`client/src/components/combat/CombatTurnDock.tsx` (L5506-5855)<br>`client/src/components/combat/CombatResolutionStrip.tsx` (L1374-1388) | P1 |
| **攻击检定、优劣势、暴击与重掷** | 半自动（仅展示或需手动改数） | Nat 20/1、暴击仅翻倍骰子（含偷袭/至圣斩/猎印等）、5 尺麻痹昏迷必暴均已完整；但**调用层破坏优劣势抵消规则**、**幸运专长重掷用 `rollTotal - 5` 估算加值**、**护卫风格反应裸掷 `1d20` 未加命中加值**。 | `shared/src/utils/rules5e.ts` (`computeAttackAdvantage5e`, L451-546)<br>`client/src/components/combat/CombatTurnDock.tsx` (L2548-2566)<br>`client/src/components/combat/CombatResolutionStrip.tsx` (L318-331, L1136)<br>`server/src/sockets/combatHandlers.ts` (L4049-4053) | P1 |
| **伤害结算（临时 HP / 抗易免 / 即死 / Undo）** | 半自动（仅展示或需手动改数） | 临时 HP 优先扣且不叠加、PHB p.197 减伤→抗性→易伤顺序、溢出即死均已完整自动化；但 **Undo 回滚仅还原 HP/状态/死亡豁免**，不回滚断专注删掉的领域/力墙/Buff、法术位、资源、反伤/吸血、坚韧不屈与战报统计。 | `shared/src/utils/rules5e.ts` (`applyDamageModifiers5e`, L672-829)<br>`server/src/utils/combatResolution.ts` (`applyHpDeltaToCombatant`, L741; `undoCombatEffect`, L1272-1350) | P2 |
| **死亡豁免与濒死/稳定** | 已完整自动化 | 0 HP 自动昏迷+倒地+断专注、3/3 计数、Nat 1=2 败、Nat 20 回 1 HP 苏醒、5 尺近战受击记 2 败、治疗苏醒、阵亡禁疗（需回生术）、医药/治疗包稳伤均已实现；小缺口：先攻表直接手改扣血不计 0 HP 受击失败。 | `server/src/utils/combatResolution.ts` (L749-756, L830-912)<br>`server/src/sockets/combatHandlers.ts` (L2966, L3678, L4356)<br>`client/src/components/character/CharacterSheet.tsx` (L365-503) | P3 |
| **专注（Concentration）机制** | 半自动（仅展示或需手动改数） | 受伤 DC `max(10, floor(dmg/2))`、战地施法者优势、失能/死亡自动断专注已实现；但存在 **4 处严重缺陷**：① 多类新专注法术（力墙/缓慢/放逐/猎印/脆弱诅咒/定身等）**不清理旧 `concentrationLinks`**；② **飞行术与动物召唤术未接入断专注清理**；③ 多伤害源（如魔法飞弹）**单槽弹窗互相覆盖**；④ **DM 点击怪物专注弹窗误用本地 PL 人物卡且永不断怪物专注**。 | `server/src/sockets/helpers.ts` (`clearConcentrationLinks`, L208-375)<br>`server/src/sockets/diceHandlers.ts` (L825, L1192-1364)<br>`client/src/components/handout/HandoutModal.tsx` (`handleRollConcentration`, L63-91)<br>`client/src/stores/useVttStore.ts` (L372, L1000) | P1 |
| **状态（Conditions）15 项全联动** | 半自动（仅展示或需手动改数） | 失明/恐慌/被擒抱/失能/隐形/麻痹/石化/中毒/倒地/束缚/眩晕/昏迷/力竭核心机制大多已接入战斗；但存在明显断口：**耳聋/魅惑**偏展示（魅惑未拦怪物、未给社交优势；听觉法术未检耳聋）；**人物卡手动掷豁免存在 `'目盲'` 拼写 Bug 且漏掉麻痹/昏迷/眩晕/石化力敏必败、束缚敏豁劣势、回避敏豁优势**；力竭 L1 漏先攻/躲藏/搜索/擒抱，L3 漏法术攻击与队列攻击，L4/L6 漏接 PL 同步。 | `shared/src/utils/rules5e.ts` (L364-546, L1384, L1957)<br>`client/src/components/character/CharacterSheet.tsx` (L2275-2320)<br>`server/src/sockets/roomHandlers.ts` (L272)<br>`server/src/sockets/mapHandlers.ts` (L266, L450) | P1 |
| **法术位、升环施法与戏法成长** | 半自动（仅展示或需手动改数） | 法术位/契约位消耗、PHB p.202 双向附赠施法限制、戏法按总等级 5/11/17 缩放已完整自动化；但**医疗术（Heal）升环被 `=== '70'` 写死破坏**、睡眠术 UI 预览骰数错、动物召唤术升环写死 2 狼、困惑术升环不扩半径。 | `shared/src/utils/rules5e.ts` (`computeUpcastSpellEffect`, L629-705)<br>`client/src/components/combat/CombatTurnDock.tsx` (L2838-3078, L3547, L3856) | P1 |
| **准备法术校验与仪式施法** | 半自动（仅展示或需手动改数） | 准备上限仅展示徽章变色**不拦截超额准备**；仪式施法虽不耗法术位，但**不推进时钟 +10 分钟**、**不校验职业是否具备仪式施法能力**（术士/圣武士等可白嫖）、法师未准备仪式法术被过滤无法直接仪式施放。 | `shared/src/utils/rules5e.ts` (`getPreparedSpellRule5e`, L3683)<br>`client/src/components/character/CharacterSheet.tsx` (L3177-3240)<br>`client/src/components/combat/CombatTurnDock.tsx` (L3034, L6326, L6494) | P2 |
| **护甲/盾牌穿戴与 AC 自动计算** | 半自动（仅展示或需手动改数） | 轻/中/重甲、盾牌、无甲防御、防御风格、重甲力量不足降速（矮人豁免）、隐匿劣势、未熟练穿甲禁法/劣势均已实现；但**脱掉所有护甲后 `computedAc === null` 导致 AC 不回落（严重 Bug）**；**法师护甲永久改写 AC 且对盟友无效**；中甲大师专长缺失。 | `shared/src/utils/rules5e.ts` (`computeEquipmentDerivedStats5e`, L2047-2149)<br>`client/src/stores/useVttStore.ts` (`toggleEquipItem`, L1872)<br>`client/src/components/combat/CombatTurnDock.tsx` (L3354-3363) | P1 |
| **武器熟练与词条联动（灵巧/重型/双手/双持/弹药）** | 已完整自动化 | 职业/种族武器熟练、灵巧择高与切换、小体型重型劣势、双手互斥、多用切换、双武器副手减伤修正、装填与弹药扣减均已实现；小缺口：角色卡直接攻击绕过弹药/装填/穿甲/负重校验；背包无箭矢时静默无限射；装填与动作如潮冲突。 | `shared/src/utils/rules5e.ts` (`resolveWeaponAttackProfile5e`, L3259-3464)<br>`client/src/components/combat/CombatTurnDock.tsx` (L2428-2467)<br>`client/src/components/character/CharacterSheet.tsx` (L629-755) | P2 |
| **魔法物品同调（Attunement）** | 已完整自动化 | 强制 3 槽上限拦截，未同调的需同调物品不提供 AC/豁免/速度/抗性加成。 | `client/src/stores/useVttStore.ts` (`toggleAttuneItem`, L1893-1921)<br>`shared/src/utils/rules5e.ts` (L2055-2090) | P3 |
| **负重与变体负重规则** | 有 UI 入口但逻辑未接通/写死 | `computeEncumbrancePenalty5e` 用 `item.weightLb ?? 1`（而目录护甲/武器无 `weightLb`，**板甲被算作 1 lb**，与装备栏 55 lb 矛盾）；**变体负重速度惩罚在服务端与移动计算中零引用**；标准超载仅显示红标不限速；物理劣势未接入角色卡属性/豁免/技能检定。 | `shared/src/utils/rules5e.ts` (`computeEncumbrance5e`, L3880; `computeEncumbrancePenalty5e`, L3996-4062)<br>`client/src/components/dm/RoomSettingsModal.tsx` (L351) | P1 |
| **短休自动化** | 半自动（仅展示或需手动改数） | 生命骰回血、短休资源/契约位重置、奥术/自然复苏已实现；缺口：**兼职多面数生命骰完全不支持**、**奥术回想资源按钮与短休弹窗可双倍白嫖**、不推进时钟 +60 分钟、休憩曲写死 +1d6、Lv.20 短休特性未接通。 | `client/src/components/character/CharacterModals.tsx` (`ShortRestModal`, L1645-1920)<br>`client/src/stores/useVttStore.ts` (L2496-2523) | P2 |
| **长休自动化** | 已完整自动化 | HP/临时 HP/法术位/契约位/资源/死亡豁免/荒野形态/充能魔杖/力竭 -1 均自动化；缺口：**生命骰恢复用了 `Math.ceil`（PHB 应为 `Math.floor`，最低 1）**、**未接通 24 小时冷却时钟**、力竭 4→3 未触发服务端还原被减半的 `maxHp`。 | `client/src/components/character/CharacterSheet.tsx` (`handleLongRest`, L523-600)<br>`shared/src/utils/tier3Rules5e.ts` (`formatGameClock5e`, L448) | P2 |
| **怪物机制与持续法术领域** | 已完整自动化 | 再生/充能 5-6/传奇抗性/传奇动作/巢穴动作/吞咽/石化凝视/烈焰灵光/不死坚韧/灵体卫士/蛛网/油腻/火墙/哈达之饥/力墙术均已实现；缺口：**月华之光（Moonbeam）缺失**、灵体卫士单回合重复进入无去重。 | `server/src/sockets/combatHandlers.ts` (L986-1189)<br>`client/src/components/combat/CombatTurnDock.tsx` (L3615) | P3 |

---

## 三、分优先级问题清单

### P0（阻塞级：崩溃 / 数据丢失 / 安全击穿 / 核心流程阻断）

#### P0-1. DM 身份可通过泄露的 `clientId` 被任意玩家直接劫持，所有防剧透锁形同虚设
- **现象与影响**：任意加入房间的 PL 均可通过浏览器控制台读取服务端发来的 `members` 列表，获取房主 DM 的 `clientId`，随后冒充该 `clientId` 重新 `room:join` 为 DM。服务端会直接绕过房间密码、绕过 DM 锁定与联席 DM 口令，将该攻击者拉入 `dmChannel` 并下发全部模组剧透、暗骰记录、隐藏单位、陷阱、怪物属性卡以及明文房间密码/联席 DM 口令。
- **触发路径**：PL 加入房间 → 查看 `useVttStore.getState().members.find(m => m.role === 'DM').clientId` → 发出 `socket.emit('room:join', { roomCode, role: 'DM', clientId: dmClientId, nickname: 'x' })` → 直接成为 DM。
- **代码定位**：
  - `server/src/utils/sanitizer.ts` `sanitizeMembersForRole` (L14-20)：向 PL 暴露完整 `clientId` 与 `socketId`。
  - `server/src/sockets/roomHandlers.ts` `room:join` (L127-156)：仅凭客户端自报 `clientId === room.dmClientId` 即跳过 `roomPasscode` 与 `dmPasscode` 校验。
- **建议修复方案**：
  1. 在房间创建/首次认证时由服务端通过 `crypto.randomBytes(24).toString('hex')` 签发独立的**私有 `sessionToken`**（仅通过 `ack` 私密返回给本人存 `sessionStorage`/`localStorage`，**严禁**出现在 `members` 广播中）；重连/恢复 DM 身份必须校验 `sessionToken`。
  2. `sanitizeMembersForRole` 对 PL 隐藏 `socketId`，或将对外展示的公开 `memberId` 与内部鉴权凭证彻底分离；密码字段改为哈希或至少禁止持久化明文并在日志中脱敏。

#### P0-2. 多条核心战斗/法术 Socket 事件缺失角色归属与权限校验（PL 越权篡改任意单位）
- **现象与影响**：尽管 DM 管理类事件使用了 `requireDm`，但核心战斗结算事件仅调用 `getAuthorizedRoom(socket)`，信任客户端传入的目标 ID、伤害量、豁免 DC、法术效果与操作者 ID。任意 PL（或异常前端状态）可直接对 Boss 造成 9999 伤害、给队友记 3 次死亡失败、消耗 Boss 反应、探测怪物精确 AC、打断他人专注或删除 DM 光源。
- **触发路径**：任意 PL 发出 `combat:apply-target-effect` / `combat:recheck-attack-hit` / `combat:resolve-reaction-spell` / `combat:record-death-save` / `combat:cast-polymorph` / `combat:cast-dispel-magic` / `combat:turn-undead` / `map:add-hazard-zone` / `map:update-lighting (removeSourceId)`。
- **代码定位**：
  - `server/src/sockets/diceHandlers.ts`: `dice:roll` (L46-909, L818 `targetClientId`), `combat:apply-target-effect` (L961-1551), `combat:initiate-save` (L1554-1616), `combat:recheck-attack-hit` (L1620-1639 — 精确 AC 探测预言机)。
  - `server/src/sockets/combatHandlers.ts`: `combat:add-combatant` (L258-334), `combat:turn-undead` (L2439), `combat:cast-dispel-magic` (L2684), `combat:cast-polymorph` (L2840), `combat:use-item` (L3210), `combat:resolve-reaction-spell` (L3737), `combat:record-death-save` (L4373)。
  - `server/src/sockets/mapHandlers.ts`: `map:add-hazard-zone` (L930-976)。
  - `server/src/sockets/tier3Handlers.ts`: `map:update-lighting` (L195)。
- **建议修复方案**：
  1. 为所有 PL 可调的战斗/法术事件引入统一归属校验函数 `assertCanActAsCombatant(session, room, actorCombatantId)`（DM 可控任意单位，PL 仅可控 `ownerClientId === session.clientId` 的本人单位）。
  2. `combat:recheck-attack-hit` 仅允许服务端依据已记录的 `pendingAttack` 服务端句柄校验，禁止接受客户端任意 `newTotal` 二分枚举怪物 AC。
  3. 对 `combat:record-death-save`、`combat:resolve-reaction-spell`、`map:add-hazard-zone`、`map:update-lighting (removeSourceId)` 强制校验 `isDm || ownerClientId === session.clientId`。

#### P0-3. 服务端未捕获异常与无 Schema 校验的 JSON 导入可直接打崩整个 Node.js 进程
- **现象与影响**：后端绝大多数 Socket 监听函数未包裹 `try/catch`，且未校验入参结构。只要收到格式错误的骰子公式（如自定义陷阱/道具写错公式）或缺失数组字段的存档/模组 JSON，就会抛出未捕获的 `Error`/`TypeError`，导致**整个服务端进程崩溃退出、所有房间断线**。
- **触发路径**：
  1. DM 导入一个缺少 `battleMap.tokens` 或 `combat.combatants` 字段的存档 JSON（`room:import-snapshot`）或缺少 `scenes` 的模组 JSON（`dm:module-set`）。
  2. 触发含非法骰子表达式的陷阱（`map:trigger-trap`）或消耗品（`combat:use-item`），或向 `combat:update-combatant` / `map:update-fog` 传入残缺 payload。
- **代码定位**：
  - `server/src/sockets/roomHandlers.ts:841-863` + `server/src/store/roomManager.ts:242-256`（直接覆盖 `room.battleMap`/`room.combat` 后调用 `sanitizeRoomForRole` 触发 `map.tokens.filter` 空指针崩溃）。
  - `server/src/sockets/moduleHandlers.ts:25-44`（`payload.module?.scenes.length`）。
  - `server/src/sockets/combatHandlers.ts:575, 3271, 3307, 3426`、`server/src/sockets/diceHandlers.ts:1443`、`server/src/sockets/v27Handlers.ts:242`、`server/src/sockets/tier3Handlers.ts:55`。
- **建议修复方案**：
  1. 编写统一安全包装器 `safeOn(socket, event, handler)` 捕获所有同步/异步异常并安全回传 `error:toast` / `ack({ ok: false })`，绝不让单个非法包拖垮进程。
  2. 对 `room:import-snapshot`、`dm:module-set` 和所有 `rollDiceExpression` 入口增加严格 Schema 校验与默认值补全（如使用轻量校验函数验证必需数组/字段类型）。

#### P0-4. 客户端导入残缺人物卡/模组 JSON 与 `localStorage` 满额导致白屏崩溃或无法进房
- **现象与影响**：
  1. 导入旧版或残缺人物卡 JSON 时，仅校验了 `abilities` 与 `hp`，绕过了 `loadSavedCharacter()` 的默认字段补全逻辑，导致渲染 `skills`/`spellSlots`/`currency`/`attacks` 时直接触发 React 崩溃。
  2. `useVttStore.ts:985` 将含数 MB base64 地图的完整 `ModulePackage` 写入 `localStorage`（仅 ~5 MB 配额），很容易撑满配额；一旦满额或处于隐私模式，`createRoom` / `joinRoom` 在无 `try/catch` 的情况下调用 `localStorage.setItem(LS_PROFILE)` 直接抛出 `QuotaExceededError`，导致用户**完全无法创建或加入任何房间**。
- **触发路径**：① 人物卡点击「导入 JSON」载入缺少 `skills`/`spellSlots` 的文件；② 载入带多张高清地图的模组后返回大厅再次建房/进房。
- **代码定位**：
  - `client/src/components/character/CharacterSheet.tsx:832-847`（绕过 `useVttStore.ts:127-160` 的规范化函数）。
  - `client/src/components/dm/DmConsole.tsx:37-79, 127`（`normalizeModuleJson` 未过滤 `null` 元素及非字符串 `title`）。
  - `client/src/stores/useVttStore.ts:985, 3202, 3245`（`LS_DM_MODULE` 塞 base64；`createRoom`/`joinRoom` 的 `localStorage.setItem` 缺少 `try/catch`）。
- **建议修复方案**：
  1. 将 `sanitizeCharacterSheet(parsed)` 提取到 `@dnd-vtt/shared` 中，在 `loadSavedCharacter` 与 JSON 导入时统一走规范化补全，并展示校验错误提示。
  2. 所有 `localStorage.setItem` 必须包裹 `try/catch`（配额溢出时给用户 Toast 提示）；不要把含大体积 base64 图片的模组存入 `localStorage`（改用 IndexedDB 或仅缓存剔除 `data:image` 后的轻量化版本）。

#### P0-5. 多处核心状态变更未调用 `roomManager.markDirty()` 导致重启丢数据 + 断线未清 `socketId` 卡死 AoE 豁免
- **现象与影响**：
  1. **静默丢数据**：DM 导入模组、调整棋子站位、创建商店/任务/NPC 档案、修改部分房规或切氛围音后，若未再触发日志/战斗变动，服务端重启后这些改动全部丢失。
  2. **AoE 豁免队列永久卡死**：玩家掉线时 `disconnect` 未清空 `member.socketId`；随后 DM/队友释放 AoE 法术时，`initiateSaveBatch` 误判该玩家仍在线并向死 socket 发送请求，导致该目标永远停留在 `pending`，无法进入离线自动代掷分支。此外 `SaveBatchState` 绑定了易变的 `casterSocketId`，施法者短断重连后永久收不到豁免结果更新。
- **触发路径**：① DM 导入模组并摆放棋子 → 重启服务 → 棋子与模组消失；② 玩家关闭标签页 → 对其施放火球术 → 豁免批处理永久卡在等待中。
- **代码定位**：
  - 漏 `markDirty()`：`server/src/sockets/mapHandlers.ts:144, 684, 758, 775, 865, 897`、`server/src/sockets/moduleHandlers.ts:25-93`、`server/src/sockets/helpers.ts:648-675`、`server/src/sockets/roomHandlers.ts:313-336, 772-828`、`server/src/sockets/tier3Handlers.ts:601, 793`。
  - 断线与 SaveBatch：`server/src/sockets/roomHandlers.ts:865-874`（`disconnect` 未置 `member.socketId = ''`）、`server/src/utils/combatResolution.ts:83, 1649-1667, 1718-1767`。
- **建议修复方案**：
  1. 在所有 `broadcast*` 辅助函数和关键写操作入口统一调用 `roomManager.markDirty(room.roomCode)`，并将落盘改为异步 `fs.promises.writeFile` + `rename`（失败清理 `.tmp`）。
  2. `disconnect` 时同步置 `member.socketId = ''`；`initiateSaveBatch` 校验 `member?.online && member.socketId`；`SaveBatchState` 改为存储 `casterClientId` 并动态解析当前在线 `socketId`。

#### P0-6. 服务端多处防剧透信息泄露（中立 NPC 完整属性卡、增量 Token 绕过迷雾、隐藏 DC 明文下发、秘密门删段露缺口）
- **现象与影响**：
  1. **中立 NPC 剧透**：伪装反派或中立守卫因不满足 `isCombatantHostileToParty`，服务端把精确 HP、AC 及完整 `statBlock`（含暗杀动作、法术、抗性）全部发给 PL。
  2. **增量事件绕过迷雾**：`token:add` / `token:update` / `token:move` 直接向全体广播原始 token，既泄露 `monsterPresetId`，又让未探索迷雾中的敌方棋子暴露（而敌人走出迷雾进入玩家视野时，客户端却因未收到 `broadcastMap` 一直看不到！）。
  3. **暗门被过滤成墙体缺口**：`sanitizeMapForRole` 直接把未开启的 `secret_door` 过滤掉，若 DM 在连续墙体中间画了一段暗门，PL 地图上会直接露出一段显眼的“墙洞”！
  4. **隐藏 DC 与隐藏敌方名泄露**：`hideDc: true` 的群体/点名检定仍把真实 `dc` 明文发给前端；`Hide` 动作公开日志直接打印隐藏怪物的名字与精确被动察觉；怪物护盾/招架日志公开打印精确新 AC；AoE 响应返回 `hiddenCaughtCount` 可被用来雷达探测隐身/隐藏敌人。
- **代码定位**：
  - `server/src/utils/sanitizer.ts`: L32（过滤 `secret_door`）、L52-89（中立 NPC 未脱敏）、L140（`activeGroupCheck.dc` 未脱敏）。
  - `server/src/sockets/mapHandlers.ts`: L144-149, L684-696, L758-781（增量事件绕过脱敏与迷雾）。
  - `server/src/sockets/combatHandlers.ts`: L2255-2293（Hide 日志泄露隐藏敌方与 PP）、L3794-3809 & L4185-4200（怪物护盾/招架泄露精确 AC）。
  - `server/src/sockets/moduleHandlers.ts:289` & `server/src/sockets/tier3Handlers.ts:569, 586`（下发隐藏 DC）。
- **建议修复方案**：
  1. `sanitizeCombatantForRole` 改为对所有 `type !== 'pc'`（或 `type === 'monster' || (type === 'npc' && faction !== 'ally')`）均剥离 `hp/maxHp/ac/statBlock`。
  2. `sanitizeMapForRole` 将未开启的 `secret_door` 伪装成 `{ ...w, kind: 'wall' }` 而非直接删除。
  3. `token:add/update/move` 对 `plChannel` 必须走迷雾可见性检查与 `monsterPresetId: undefined` 脱敏，敌人跨迷雾边界时主动同步显隐。
  4. `hideDc: true` 时向 PL 端剥离 `dc`；Hide 跳过 `isHidden` 或隐去观察者名；怪物护盾/招架对 PL 隐藏具体数值；AoE 批处理对 PL 隐藏 `hiddenCaughtCount`。

#### P0-7. 撞墙拦截写在扣移动力与触发借机攻击之后 + 刷新/离开房间导致状态残留与身份错乱
- **现象与影响**：
  1. **撞墙白扣移动力与白挨借机**：玩家拖拽棋子跨过墙体或闭门时，服务端先扣除了移动力、广播了战斗更新并触发了借机攻击窗口，最后才检测到墙体阻挡把棋子拉回原地，导致移动力白白蒸发且误触发借机！
  2. **离开房间未通知服务端 & 被踢看不到原因**：`leaveRoom()` 未发 `room:leave` 也未断开 socket，导致离开房间后服务端仍显示在线并持续接收原房间广播（甚至继续播放原房间氛围音）；被 DM 踢出时立即切回 `LobbyPage`，而 `LobbyPage` 不渲染 `toasts`，玩家只看到闪回大厅毫无提示。
  3. **刷新/重连失效**：刷新后 URL `?room=CODE` 被 `LobbyPage.tsx:24-31` 强制改回 `role='PL'` 覆盖 DM 身份；断线重连若 `room:join` 失败（如房间已过期），前端忽略失败停留在假在线的 `TablePage`。
- **代码定位**：
  - `server/src/sockets/mapHandlers.ts:378-427, 550-560` vs `574-615`（扣移动与借机在撞墙检查之前）。
  - `client/src/stores/useVttStore.ts:625-651`（重连失败未处理）、`1516-1518`（`room:kicked`）、`3337-3405`（`leaveRoom` 未离房且漏清 11 项状态）。
  - `client/src/pages/LobbyPage.tsx:24-31`。
- **建议修复方案**：
  1. 将 `findBlockingWall5e` 碰撞检查提到 `token:move` 移动力扣除与借机判定**之前**。
  2. 新增服务端 `room:leave` 事件并完善 `leaveRoom()` 完整状态重置；在 `App.tsx` 顶层挂载全局 Toast 渲染使大厅也能收到被踢/掉线原因；重连失败自动退回大厅并弹窗说明；URL 带 `?room=` 时尊重本地上次在该房间的 DM 身份。

#### P0-8. Tailwind v3 无效类名导致 AoE 法术模板被图层遮挡、关键危险按钮背景透明
- **现象与影响**：项目使用 `tailwindcss@^3.4.17`，但代码中使用了多个未定义或 v4 专属类名：
  - `z-35`（法术 AoE 范围模板 SVG）和 `z-15`（秘密陷阱）编译输出为空（`z-index: auto`），导致玩家施放火球术/锥形法术时，**AoE 瞄准范围渲染在光照(`z-[22]`)、迷雾(`z-[26]`)与棋子(`z-10/20`)之下看不清**！
  - `tailwind.config.ts` 仅定义了 `crimson: { 500, 700, 900 }`，导致 `bg-crimson-600/800/950` 在「确认移出」「执行吞咽」「全体翻脸」「立即触发陷阱」「埋设陷阱」等主按钮和 25+ 警示徽章上渲染为**透明背景**。
  - `backdrop-blur-xs` 在 v3 中无效，7 个核心弹窗失去背景虚化。
- **代码定位**：`client/tailwind.config.ts:39-43`、`client/src/components/map/BattleMapCanvas.tsx:1666, 2327, 2954`、`client/src/components/layout/LeftSidebar.tsx:396`、`client/src/components/dm/DmToolboxModal.tsx:899`、`client/src/components/handout/HandoutModal.tsx:666, 697, 760` 等。
- **建议修复方案**：将 `z-35`/`z-15` 改为 `z-[35]`/`z-[15]`；在 `tailwind.config.ts` 补齐 `crimson: { 600, 800, 950 }`；将 `backdrop-blur-xs` 替换为 `backdrop-blur-sm`。

---

### P1（核心规则级：高频 5e 规则未自动化 / 数值算错 / 逻辑残缺）

#### P1-1. 脱掉所有护甲后 AC 停留在穿甲高值不回落 + 修改基础属性不重算 AC
- **现象与影响**：角色穿上皮甲/链甲/板甲后，若将其全部脱掉且身上没有其他加 AC 的饰品/盾牌，`computeEquipmentDerivedStats5e` 返回 `computedAc = null`，`toggleEquipItem` 直接跳过 AC 更新，导致**裸身角色永久保留板甲 18 AC**。同样，在人物卡修改 DEX/CON/WIS 时不重算 AC。
- **触发路径**：战士装备板甲（AC 变 18）→ 卸下板甲 → AC 仍为 18；或盗贼穿皮甲时将 DEX 从 14 改为 18 → AC 仍为 13。
- **代码定位**：`shared/src/utils/rules5e.ts:2102-2125`、`client/src/stores/useVttStore.ts:1872`、`client/src/components/character/CharacterSheet.tsx:2149-2156`。
- **建议修复方案**：当 `armorBase === null` 时，始终计算无甲基准 AC（`10 + DEX`，结合野蛮人 `10+DEX+CON`、武僧无盾 `10+DEX+WIS`、龙脉术士 `13+DEX` 再加 `flatAcBonus`），仅在玩家开启 DIY 手动锁 AC 时才跳过自动覆写；并在 `abilities` 变更后同步重算 AC 与重甲力量速度惩罚。

#### P1-2. 服务端 `character:sync-summary` 抗性/免疫/易伤只加不减（卸装备/退狂暴后永久残留）
- **现象与影响**：服务端同步 PC 摘要时对 `resistances` / `immunities` / `vulnerabilities` 做了 `new Set([...old, ...incoming])` 并集操作，导致角色卸下抗火戒指、解除狂暴或切换状态后，战斗中的该单位**永久保留旧抗性**，后续所有伤害均错误减半。
- **触发路径**：野蛮人开启狂暴（同步物理抗性）→ 狂暴结束 → 战斗中仍享受物理伤害减半；或装备抗火戒指后卸下，仍永久抗火。
- **代码定位**：`server/src/sockets/roomHandlers.ts:251-260`。
- **建议修复方案**：将 DM 额外赋予的抗性统一存放在 `combatant.customBuffs` 中（现有伤害结算已自动读取 `customBuffs[].resistances/vulnerabilities`），而 `combatant.resistances/immunities/vulnerabilities` 直接以 `summary` 全量覆盖同步，实现装备/种族抗性与 DM Buff 抗性解耦。

#### P1-3. 兼职系统主职升级覆写法术位与特性 + 额外攻击错按总等级查主职业
- **现象与影响**：
  1. 已兼职角色（如战士 3 / 法师 2）再次升级主职业（战士升 4 级）时，`LevelUpModal` 把**总等级 6** 传给了单职升级表和单职法术位表，不仅错发战士 6 级特性，还把合并法术位直接覆盖清零！
  2. `useVttStore.ts:2178` 用总等级查主职业额外攻击：战士 3/法师 2 在 5 级错误拿到 2 打，而法师 1/战士 5 永远只有 1 打！
  3. 兼职新职业完全不发放 PHB p.164 兼职熟练项（护甲/武器/技能），副职业无子职/ASI/选法界面，3 职兼职漏检副职业前置。
- **触发路径**：战士 3 兼职法师 1 → 再升级主职战士 → 法术位被清空、获得 5 级额外攻击。
- **代码定位**：`client/src/components/character/CharacterModals.tsx:133-144, 544-550, 753-805`、`client/src/stores/useVttStore.ts:2178`、`shared/src/utils/rules5e.ts:3936-4012`。
- **建议修复方案**：
  1. 维护各职业独立等级（主职业等级 = `totalLevel - sum(multiclassLevels)`），主职业升级与副职业升级均按**对应职业等级**查表并统一走 `computeMulticlassSpellSlots5e`。
  2. Extra Attack 改为遍历所有职业取 `Math.max(getExtraAttackCountForClassLevel(cls, clsLvl))`（遵循 PHB p.164 不叠加取最高）。
  3. 补齐 PHB p.164 兼职熟练项授予表与全职业前置校验。

#### P1-4. 攻击优劣势抵消逻辑在调用层被破坏 + 幸运专长重掷 & 护卫风格算错加值
- **现象与影响**：
  1. **优劣势抵消失效**：玩家在热键栏手动切劣势时，短路逻辑直接吞掉鲁莽/夹击/协助带来的优势；若状态原本 1 优 + 1 劣已抵消为 `normal`，调用层又强行用 `plBuff.attackAdvantage` 覆盖，导致本应正常掷骰变成优势或劣势。
  2. **幸运专长重掷公式写死错算**：点击「🍀 幸运重掷」时用 `bonusEst = Math.max(0, pendingHitAttack.rollTotal - 5)` 凭空估算命中加值（例如原掷出 `d20=14, +6 => 20` 时被当成 `+15` 加值！），严重破坏平衡。
  3. **护卫风格反应未加攻击者加值**：保护反应强行掷裸 `1d20` 直接对比目标 AC，导致高命中 Boss 几乎必失手。
- **触发路径**：① 任意 1 优 + 1 劣攻击配合 Buff；② 攻击未命中后点「幸运重掷」；③ 触发护卫风格反应。
- **代码定位**：`client/src/components/combat/CombatTurnDock.tsx:2548-2566`、`client/src/components/combat/CombatResolutionStrip.tsx:318-331, 1136`、`server/src/sockets/combatHandlers.ts:4049-4053`。
- **建议修复方案**：
  1. 将手动优劣势、职业特性优势、自定义 Buff 优劣势全部作为独立来源数组汇总进 `computeAttackAdvantage5e` 统一抵消。
  2. 在 `pendingHitAttack` 与 `ReactionSpellWindow` 中保存真实的 `attackBonus` 字段，幸运重掷与护卫风格反应均用 `1d20 + attackBonus` 重新结算。

#### P1-5. 专注机制四连断点（替换不清理旧领域、飞行/召唤断链、多伤覆盖弹窗、DM 点怪物专注误用本地卡）
- **现象与影响**：
  1. **替换不清理旧专注物**：施放 `wall_of_force` / `slow` / `banish` / `pass_without_trace` / `hex` / `hunters-mark` / `定身术` / `妖火` 时未先调用 `clearConcentrationLinks`，旧的灵体卫士/力墙/祝福继续留在场上。
  2. **飞行术 & 动物召唤术无清理分支**：`clearConcentrationLinks` 缺少 `'飞行术'` 处理逻辑，`sp-conjure-animals` 召唤的狼棋子未绑定 `concentrationLinks`。
  3. **多伤害源覆盖专注弹窗**：被 3 发魔法飞弹连续命中时，`concentrationPrompt` 单槽覆盖，玩家只需过 1 次专注检定而非 3 次。
  4. **怪物专注检定彻底坏掉**：DM 点击怪物专注弹窗「立即掷体质豁免」时，`handleRollConcentration` 误读 DM 客户端的本地 `character` 卡（体质豁免与角色名），且服务端只按 `type === 'pc'` 查找，导致**怪物专注检定结果完全错误且失败后永不断专注**！
- **代码定位**：`server/src/sockets/helpers.ts:208-375`、`server/src/sockets/diceHandlers.ts:825, 1192-1364`、`server/src/utils/combatResolution.ts:1889-1992`、`client/src/components/combat/CombatTurnDock.tsx:3070, 3510, 3542`、`client/src/components/handout/HandoutModal.tsx:63-91`、`client/src/stores/useVttStore.ts:372, 1000`。
- **建议修复方案**：
  1. 封装服务端统一的 `startConcentration(io, room, caster, spellName)`，任何新专注法术入口先自动调用 `clearConcentrationLinks`；补齐 `飞行术` 还原移速/触发坠落与召唤棋子移除逻辑。
  2. 将 `concentrationPrompt` 改为 FIFO 队列 `concentrationPrompts: ConcentrationPromptPayload[]`。
  3. `HandoutModal` 按 `prompt.combatantId` 区分 PC 与怪物：若为怪物，读取该怪物 `statBlock.abilities.con` / `savingThrows.con` 掷骰，并在服务端 `diceHandlers.ts` 支持按 `combatantId` 自动中断怪物专注。

#### P1-6. 变体负重两套重量算法冲突（板甲算 1 lb）且速度惩罚完全未接通移动力
- **现象与影响**：开启「变体负重减速」房规后，`computeEncumbrancePenalty5e` 把未写 `weightLb` 的 SRD 护甲/武器一律按 `1 lb` 计算（板甲在装备栏显示 55 lb，在负重惩罚里仅算 1 lb）；更致命的是，算出的 `speedPenaltyFt`（-10/-20/降至 5 尺）在服务端移动力计算中**完全未被引用**，玩家超载依然能跑满 30 尺。
- **触发路径**：DM 开启「变体负重减速」→ 玩家装备板甲与大量重物 → 移动力未扣除、角色卡属性/技能检定也未获得负重劣势。
- **代码定位**：`shared/src/utils/rules5e.ts:3880` (`computeEncumbrance5e`) vs `3996-4062` (`computeEncumbrancePenalty5e`)；`server/src/sockets/combatHandlers.ts`（零引用 `speedPenaltyFt`）。
- **建议修复方案**：统一让 `computeEncumbrancePenalty5e` 复用 `inferItemWeightLb5e(item)`；在 `CharacterSummary` 中同步有效移速（或 `encumbranceSpeedPenaltyFt`）并接入 `resetCombatantTurnEconomy`；在 `CharacterSheet` 的 STR/DEX/CON 检定与豁免中接入 `physicalDisadvantage`。

#### P1-7. 术士超魔法 `empowered`/`careful` 扣点无效果、`twin` 丢弃第 2 目标，且未按已选过滤
- **现象与影响**：所有 2 级以上术士在战斗栏直接看到全部 6 种超魔法；选择「强效（重掷伤害骰）」或「谨慎（保护盟友豁免自动过）」后照常扣除 1 术法点，但伤害和豁免逻辑毫无变化；选择「孪生」施放火焰箭/曳光弹等单体法术攻击时，只攻击 `finalTargetIds[0]`，第 2 个目标被静默丢弃。
- **触发路径**：术士在战斗栏勾选「强效/谨慎/孪生」施法。
- **代码定位**：`client/src/components/combat/CombatTurnDock.tsx:2893-3015, 3757, 6246-6255`。
- **建议修复方案**：从 `featuresAndNotes`（或结构化 `metamagicIds`）读取实际已选超魔法进行过滤；在 `initiateSaveBatch` 支持 `carefulProtectedIds`（自动判过豁免）；在伤害骰阶段支持 `empowered` 重掷最低的 CHA 调整值枚骰子；`twin` 单体法攻拆分为两发目标队列。

#### P1-8. 状态联动与力竭漏接点汇总（`'目盲'` 拼写错、角色卡手掷豁免漏状态、力竭 L1/L3/L4/L6 断口）
- **现象与影响**：
  1. `CharacterSheet.tsx:2291` 拼写成 `'目盲'`（实际为 `'失明'`），且手动点击人物卡 6 项豁免时，漏掉了**麻痹/昏迷/眩晕/石化力敏自动失败**、**束缚敏豁劣势**与**回避敏豁优势**。
  2. PL 在人物卡自调力竭等级同步到服务端时未调用 `applyExhaustionLevelEffects`，**4 级力竭最大 HP 不减半、6 级不即死**（仅 DM 覆盖面板生效）。
  3. **力竭 L1** 漏接先攻、躲藏、搜索、擒抱/推撞与挣脱擒抱；**力竭 L3** 漏接法术攻击与队列攻击。
  4. **巨像杀手**（`CombatResolutionStrip.tsx:1374-1388`）无每回合限 1 次与目标已受伤校验，多打游侠可每击都叠 `+1d8`。
- **代码定位**：`client/src/components/character/CharacterSheet.tsx:2275-2320`、`server/src/sockets/roomHandlers.ts:272`、`server/src/sockets/combatHandlers.ts:498, 2043, 2589`、`client/src/components/combat/CombatTurnDock.tsx:3797, 4165, 5606`、`client/src/components/combat/CombatResolutionStrip.tsx:308, 1374-1388`。
- **建议修复方案**：统一提取共享的 `evaluateSavingThrowModifiers5e` 与 `evaluateAbilityCheckModifiers5e` 供 `CharacterSheet`、`HandoutModal`、`CombatTurnDock` 与服务端共同调用；在 `character:sync-summary` 变更 `exhaustion` 时调用 `applyExhaustionLevelEffects`；给巨像杀手补充回合限次与 `target.hp < target.maxHp` 校验。

#### P1-9. 医疗术（Heal）升环被写死破坏、法师护甲实现错误、野蛮人 20 级与变体人类半专长未接通
- **现象与影响**：
  1. **医疗术**升至 7/8/9 环返回 `'80'`/`'90'`/`'100'`，但 `CombatTurnDock.tsx:3856` 写死 `effectiveDmgExpr === '70'`，导致升环后跳过固定治疗分支、错加施法调整值且不解除失明。
  2. **法师护甲**直接永久覆写 `character.ac`（不检查是否穿甲、不随长休过期），对盟友施放仅弹提示不加 AC。
  3. **变体人类** 1 级选 `Heavy Armor Master` / `Resilient` 不加属性与豁免熟练；**丘陵矮人**升级掷生命骰漏 +1 HP；**野蛮人 Lv.20** 原初斗士（STR/CON +4 上限 24 & 无限狂暴）仅文本未实装。
- **代码定位**：`client/src/components/combat/CombatTurnDock.tsx:3354-3363, 3856-3860`、`client/src/components/character/CharacterBuilderModal.tsx:259-263`、`client/src/components/character/CharacterModals.tsx:487-527, 675`。
- **建议修复方案**：医疗术改为按法术 ID `sp-heal` 判断固定治疗量；法师护甲改用服务端 `CustomBuff`（标注长休失效并检查无甲）；补齐变体人类半专长、丘陵矮人掷骰 +1 与野蛮人 20 级数值结算。

#### P1-10. `combat:set-faction` 敌对入战重排先攻错乱 `activeTurnIndex`
- **现象与影响**：战斗中途玩家挑衅中立 NPC，DM 点击「转为敌对并入战」时，`ensureTokenJoinedInitiative` 直接调用数组 `.sort()` 既漏了 `initBonus` 破平，又没有重新定位当前行动者的 `activeTurnIndex`，导致当前回合突然跳到错误的生物身上。
- **代码定位**：`server/src/sockets/combatHandlers.ts:4908, 4943`。
- **建议修复方案**：统一替换为已有的 `sortCombatantsDesc(room.combat.combatants, currentActiveId)` 并同步更新 `room.combat.activeTurnIndex`。

---

### P2（体验级：交互阻断 / 误操作风险 / 性能卡顿 / 布局与反馈缺陷）

#### P2-1. 30/30 组件无 Selector 订阅全量 Store + 高频多 MB Base64 广播造成严重卡顿
- **现象与影响**：全前端无一处使用 Zustand selector，每条日志、每个 Toast 或每次鼠标拖格都触发 `TablePage`、`BattleMapCanvas`（3,519 行）、`CombatTurnDock`（339 KB）、`LogFeed` 全树重渲染。同时：DM 在模组笔记里**每敲一个字符**都发 `dm:module-set` 携带整套 base64 地图；迷雾/地形画笔无节流、`gridSize` 滑块与自动视野驱雾每次触发 `broadcastMap` 重发整张 base64 底图；迷雾 SVG `<mask>` 在小网格下每帧 diff 上千个 `<rect>`；拖拽棋子带有 `transition-all` 导致跟手延迟橡皮筋感。
- **代码定位**：`client/src/App.tsx:7`、`client/src/pages/TablePage.tsx:83`、`client/src/components/map/BattleMapCanvas.tsx:92, 664-724, 1933, 2120, 2141, 2750`、`client/src/components/dm/DmConsole.tsx:155-160, 214-221`、`server/src/sockets/helpers.ts:97-105`。
- **建议修复方案**：
  1. 为所有 30 处 `useVttStore` 补上细粒度 selector（配合 `useShallow`），并将 `BattleMapCanvas` 拆分为 `React.memo` 图层组件（迷雾改用离屏 `<canvas>`，拖拽时禁用 `transition-all`）。
  2. `DmConsole` 文本编辑做 500ms 防抖或增量事件；服务端新增 `map:patch` 增量广播（不携带未变更的 `imageUrl`）；迷雾/地形画笔改为抬笔批量提交或 200ms 节流；自动驱雾仅重算移动的那一个棋子。

#### P2-2. 高危破坏性操作缺少二次确认（含右键测距误删墙体、左键拖图误触陷阱）
- **现象与影响**：实战跑团中极易发生灾难性误操作：
  - **右键测距误删墙**：右键拖拽是 5 尺测距快捷键，但右键点到墙体/门会**瞬间删除该墙体**（`BattleMapCanvas.tsx:2877, 2908`）。
  - **左键拖图误爆陷阱**：DM 左键点击地图上陷阱图标会**直接触发陷阱炸飞小队**（`BattleMapCanvas.tsx:2948`）。
  - **一键误清无确认**：退出房间（`LeftSidebar.tsx:125`，紧挨设置齿轮 4px）、清空全部先攻战斗（`InitiativeTracker.tsx:175`）、载入示例模组/导入快照覆写全房（`DmConsole.tsx:162`、`RoomSettingsModal.tsx:61`）、清屏画笔/全图迷雾/全部墙体/地形/光源/删除棋子/删除商店任务 NPC/删除玩家装备/清空 Buff 均无任何二次确认。
- **建议修复方案**：封装统一的轻量 `<ConfirmDialog />` 组件覆盖上述所有破坏性操作；墙体删除改为选中后按 `Delete` 或右键菜单选项；陷阱左键仅选中/弹出操作菜单而非直接触发。

#### P2-3. 日志满 300 条后自动滚动永久失效 + DM 编卡草稿被玩家操作静默清空 + 剧情树视角劫持
- **现象与影响**：
  1. **长团日志不滚底**：`logs` 上限 300 条，`LogFeed` 依赖 `[logs.length]` 触发滚动；满 300 条后长度恒为 300，新骰子结果不再自动滚动可见。
  2. **DM 改卡草稿丢失**：`DmPlayerSheetModal` 监听 `sheet?.updatedAt` 重置 `draft`，只要玩家在 DM 编辑期间点了一下扣血或耗法术位，DM 刚写好的大段修改瞬间清零；此外面板缺失邪术师 `pactSlots` 编辑项。
  3. **覆盖面板脏覆盖**：`DmOverrideModal` 打开期间若目标掉血，点保存会用旧草稿把刚发生的伤害覆盖回去。
  4. **剧情树视角劫持**：`StoryFlowGraph` 每次全局 Store 更新都会重算 `nodes` 导致画布自动弹回 `selectedSceneId`，DM 无法自由拖拽浏览其他分支。
- **代码定位**：`client/src/components/log/LogFeed.tsx:37-39`、`client/src/components/dm/DmPlayerSheetModal.tsx:99-106, 168`、`client/src/components/dm/DmOverrideModal.tsx:54-145`、`client/src/components/dm/StoryFlowGraph.tsx:231`。
- **建议修复方案**：`LogFeed` 改为依赖 `logs[logs.length - 1]?.id`；`DmPlayerSheetModal` 在 `dirty === true` 时暂停自动覆盖并提示“玩家状态已更新”；`DmOverrideModal` 改为仅提交实际改动的 diff 字段；`StoryFlowGraph` 将 `setCenter` 仅绑定到 `[focusTrigger]`。

#### P2-4. 地图缩放不以鼠标为中心 + 改网格大小全图层错位 + 拖出画布中断 + 阴影不遮光
- **现象与影响**：
  1. 滚轮缩放围绕左上角 `(0, 0)` 进行，鼠标所在位置剧烈偏移，且 React 合成 `onWheel` 无法稳定阻止页面滚动。
  2. 调整 `gridSize` 滑块时，迷雾与困难地形按格索引 `(gx, gy)` 缩放，而棋子/墙体/陷阱/画笔存的是世界像素坐标，导致**所有图层立刻错位**。
  3. 鼠标稍滑出画布边界即触发 `onMouseLeave` 中断拖拽；动态光源未对墙体做遮挡裁剪（火把光照穿墙）；右键设置阵营分组调用阻塞主线程的原生 `window.prompt()`。
- **代码定位**：`client/src/components/map/BattleMapCanvas.tsx:433-437, 565-572, 1933-1934, 2081, 2673-2748, 3169`。
- **建议修复方案**：实现光标锚定缩放与非被动 `wheel` 监听；拖拽时绑定 `window` 级 `mousemove/mouseup`；将像素坐标统一存储或随 `gridSize` 比例换算；用模态输入框替代 `window.prompt()`。

#### P2-5. 顶部提示弹窗重叠遮挡 + 1366×768 笔记本裁剪 + 右键菜单与线索卡溢出屏幕
- **现象与影响**：
  1. **弹窗互盖**：`concentrationPrompt` 与 `pendingCheckRequests` 同挂在 `fixed left-1/2 top-4 z-50`，AoE 受伤触发专注时两个必点弹窗完全重叠遮挡；`ReactionOverlayBanner`（`top-16`）与陷阱/挑衅提示（`top-14`）也互相压盖；右下角 Toast（`bottom-4 right-4`）遮挡聊天发送按钮。
  2. **1366×768 屏拥挤**：左右默认侧栏占去 630px，中间仅剩 736px，DM 顶部工具栏右侧按钮被横向裁切；DM 棋子右键菜单高达 ~460px 但仅按 `innerHeight - 280` 限位，底部选项掉出屏幕；长图文线索弹窗无 `overflow-y-auto` 导致关闭按钮不可见。
- **代码定位**：`client/src/components/handout/HandoutModal.tsx:283, 291, 480, 536, 622, 770`、`client/src/components/combat/ReactionOverlayBanner.tsx:87`、`client/src/components/map/BattleMapCanvas.tsx:3081`、`client/src/pages/TablePage.tsx:99-100, 155-315`。
- **建议修复方案**：建立单一垂直 Flex 容器（`fixed top-4 left-1/2 -translate-x-1/2 flex flex-col gap-2 z-50`）统一编排所有顶部交互横幅；右键菜单改用 `FloatingPortalMenu` 或加 `max-h-[70vh] overflow-y-auto` 并按实际高度贴边；线索弹窗加 `max-h-[85vh] overflow-y-auto`。

#### P2-6. 准备法术/仪式施法/短休长休与资源校验细节缺口 + 音效引擎首击爆音 + 局部 `ErrorBoundary` 缺失
- **现象与影响**：
  1. 准备法术不拦截超限；仪式施法不加时钟 10 分钟、不限职业、过滤法师未备仪式法术；奥术回想资源按钮与短休弹窗可双倍恢复；长休生命骰 `Math.ceil` 多回 1 枚且未接通 24h 冷却；秘法奥义未按邪术师法表过滤；龙裔龙息写死火焰/锥形。
  2. `sfxAudioEngine.ts:24-37` 在浏览器自动播放拦截期间把所有未播放的振荡器排进挂起的 `AudioContext`，用户首次点击页面时**所有积压音效同时炸响**！
  3. `ErrorBoundary` 仅包在 `main.tsx` 根节点，任意次级弹窗报错会直接整页崩溃；`AssetDropSlot.tsx:21` 压缩图片无 `try/catch` 和大小限制，上传大 PNG/坏文件会产生未处理 Promise 拒绝。
  4. 多处表单缺少错误回显/加载防连点（如 `BestiaryPickerModal` 双击重复刷怪、`DmConsole` 断线仍弹成功 Toast、导入导出图标颠倒、房间密码输入框为明文 `type="text"`）。
- **代码定位**：`client/src/utils/sfxAudioEngine.ts:24-37`、`client/src/main.tsx:9`、`client/src/components/dm/AssetDropSlot.tsx:21-25`、`client/src/components/dm/BestiaryPickerModal.tsx:194-224`、`client/src/components/dm/RoomSettingsModal.tsx:154, 166`、`client/src/components/character/CharacterSheet.tsx:533, 3177`、`client/src/stores/useVttStore.ts:2496`。
- **建议修复方案**：`sfxAudioEngine` 在 `ctx.state !== 'running'` 时直接返回 `null` 不排队；为 `BattleMapCanvas`、`CombatTurnDock` 与弹窗层补充局部 `<ErrorBoundary>`；补全图片上传校验/加载态与按钮防重；修复上述规则小缺口。

---

### P3（增强级：低频/可选 5e 规则与工程化优化）

#### P3-1. 战斗 Undo 完整快照化与服务端内存清理
- **现象与影响**：当前 `UndoSnapshot` 仅恢复 HP/状态/死亡豁免，不还原专注关联物、法术位、资源消耗、反伤与统计；且服务端 `recentHitDamageUndo` Map 从未在 `pruneStores()` 中清理，长期运行存在缓慢内存增长；`dm:scene-activate` 切图时丢失 V25–V28 新增地图字段默认值。
- **代码定位**：`server/src/utils/combatResolution.ts:56-71, 95-98, 1272-1350`、`server/src/sockets/moduleHandlers.ts:138-146`。
- **建议修复方案**：将 `recentHitDamageUndo` 纳入 `pruneStores()` 并随过期房间清理；将 `UndoSnapshot` 扩展为包含专注关联与消耗槽位的轻量事务补丁；切图时保留 `DEFAULT_MAP_FIELDS`。

#### P3-2. 低频 5e 规则与职业子职内容补全
- **现象与影响**：
  - 缺失内容：游侠宿敌/自然探索者、中甲大师专长、月华之光（Moonbeam）、契约之刃召唤武器、兼职多面数生命骰池、分职业法术准备与施法 DC、Lv.20 职业顶峰特性（野蛮人原初斗士/大德鲁伊/术士魔力复苏/游荡者神来之笔/法师招牌法术）、魅惑社交优势与耳聋听觉法术校验、灵体卫士单回合重复进入去重、5e 锥形角度统一（AoE 60° vs 测距尺 53.1°）。
  - 细碎代码瑕疵：`PartyHubModal.tsx:60` 存在无输入框的死状态 `newContDesc`；`HandoutModal.tsx:417` 体操对抗写死 `'normal'` 忽略自动劣势、L427 不屈重掷时机不合理；`TablePage.tsx:108` 卸载未重置 `body.style.cursor`；`LeftSidebar.tsx:67` 拷贝定时器卸载未清理；服务端 `combat:use-item` 少调 `broadcastMembers`。
- **建议修复方案**：纳入迭代 backlog 按需求逐步补齐，并顺手清理死代码与微泄漏。

#### P3-3. 巨型单文件模块化拆分与安全/规则回归测试扩充
- **现象与影响**：`CombatTurnDock.tsx`（339 KB）、`combatHandlers.ts`（202 KB）、`CharacterSheet.tsx`（161 KB）、`rules5e.ts`（159 KB）、`BattleMapCanvas.tsx`（150 KB）、`useVttStore.ts`（130 KB）单文件体量过大，迭代易引入回归；`tests/` 目前缺少权限越权、防剧透脱敏、异常 JSON 抗崩溃及核心规则边界测试。
- **建议修复方案**：按领域拆分子模块（如将 `CombatTurnDock` 拆为动作栏/施法器/怪物面板/队列条），并在 `tests/` 补充针对 P0/P1 修复的自动化回归用例。

---

## 四、分阶段修复路线图（Roadmap）

### Phase 1：低成本高收益 · 安全止血与崩溃/显示修复（建议 2–3 天，优先执行）
1. **安全与崩溃止血**：
   - 引入服务端不透明 `sessionToken` 彻底堵死 `clientId` DM 劫持（P0-1）；为所有 Socket 事件加 `safeOn` 异常保护与快照/模组/人物卡 Schema 校验（P0-3、P0-4）。
   - 修复防剧透缺口：中立 NPC 脱敏、暗门伪装墙体、增量 token 迷雾脱敏、隐藏 DC 剥离、Hide/护盾/招架日志脱敏（P0-6）。
   - 补齐所有遗漏的 `roomManager.markDirty()`、`disconnect` 清空 `socketId`、`SaveBatchState` 改用 `casterClientId`、`token:move` 撞墙检查前置、修复 `localStorage` 未捕获异常与 `leaveRoom()`（P0-5、P0-7）。
2. **立竿见影的视觉与体验修复**：
   - 修复 `tailwind.config.ts` 缺失色阶与 `z-[35]`/`z-[15]`/`backdrop-blur-sm`（P0-8）。
   - 修复 `LogFeed` 300 条滚底 Bug、`sfxAudioEngine` 挂起爆音、`combat:set-faction` 先攻错乱、`StoryFlowGraph` 视角劫持（P1-10、P2-3、P2-6）。
   - 为所有高危按钮（退房、清先攻、删墙、触陷阱、覆写模组/快照等）接入统一二次确认弹窗（P2-2）。

### Phase 2：核心 5e 规则自动化补齐与权限加固（建议 3–5 天）
1. **高频战斗与数值修复**：
   - 修复脱甲 AC 不回落、改属性联动 AC、服务端抗性覆盖同步（P1-1、P1-2）。
   - 修复优劣势抵消、幸运专长重掷加值、护卫风格重掷加值、巨像杀手回合限次（P1-4、P1-8）。
   - 修复专注全链路：统一 `startConcentration` 清理旧链接、补飞行术与召唤清理、改专注提示为队列、修复 DM 怪物专注检定（P1-5）。
   - 修复角色卡手动豁免状态联动与 `'目盲'` 拼写、力竭 L1/L3/L4/L6 全链路接通（P1-8）。
2. **施法、装备与兼职补全**：
   - 修复兼职主职升级按职业等级查表、Extra Attack 取各职业最高、补齐兼职熟练项（P1-3）。
   - 统一变体负重重量计算（复用 `inferItemWeightLb5e`）并将速度惩罚接入移动力（P1-6）。
   - 修复术士超魔法过滤与 `empowered`/`careful`/`twin` 效果、医疗术升环、法师护甲、丘陵矮人掷骰、变体人类半专长、奥术回想防双倍、长休生命骰向下取整与 24h 时钟联动（P1-7、P1-9、P2-6）。
3. **后端战斗事件归属鉴权**：
   - 为 PL 可调战斗事件补充 `assertCanActAsCombatant` 与防 AC 探测校验（P0-2），同步扩充 `tests/` 自动化安全与规则回归测试。

### Phase 3：性能架构优化与深度体验打磨（建议 4–7 天）
1. **前端渲染与网络性能优化**：
   - 全量迁移 30 处 `useVttStore` 为细粒度 selector；拆解 `BattleMapCanvas` 图层并改用离屏 `<canvas>` 渲染战争迷雾、拖拽去 `transition-all`（P2-1）。
   - 拆分地图/模组增量同步协议，彻底消灭高频多 MB base64 `imageUrl` 广播；模组本地缓存迁离 `localStorage` 至 IndexedDB（P0-4、P2-1）。
2. **桌面与地图深度打磨**：
   - 地图实现光标锚定缩放、`window` 级拖拽、改 `gridSize` 同步换算坐标、墙体裁剪光源（P2-4）。
   - 顶部弹窗统一队列编排防遮挡、修复 1366×768 顶栏与右键菜单/线索卡溢出、补局部 `<ErrorBoundary>`、`DmPlayerSheetModal` 脏草稿保护（P2-3、P2-5、P2-6）。
3. **增强规则与代码健康度**：
   - 扩展战斗 Undo 事务范围、清理 `recentHitDamageUndo` 内存泄漏、按需补齐低频 5e 特性并逐步拆分巨型单文件（P3-1 ~ P3-3）。
