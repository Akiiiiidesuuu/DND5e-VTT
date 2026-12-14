# AI 模组解析提示词指南（生成 VTT 标准模组 JSON）

本指南提供一套可直接复制给任意 AI Agent（如 ChatGPT、Claude、Gemini、DeepSeek 等）的提示词，帮助你把任意 **D&D 5e 模组（PDF / Word / TXT / Markdown / 自制团笔记）** 一键解析为符合「秘境桌台」协议的 `.json` 文件。

导入后即可直接解锁 **可视化剧情分支树、一键切图布怪（防剧透隐藏）、羊皮纸朗读卡、线索弹窗、怪物完整数据卡（六维/抗性/多重攻击/AoE 模板/集群战术）** 等全部场控能力。

---

## 一、可直接复制的提示词

将下方代码块完整复制，连同你的模组文件或章节文本一起发送给 AI：

````markdown
你是一位资深 D&D 5e 地下城主（DM）兼数据工程师。请深度解析我提供的跑团模组内容，将其转换为一份严格符合下方 JSON 协议的 `.json` 模组包，以便直接导入「秘境桌台 D&D 5e VTT」使用。

## 输出硬性要求
1. **仅输出合法、可直接保存为 `.json` 的纯 JSON 内容**（使用 UTF-8、无注释、无尾随逗号、无多余解释文本）。
2. 所有面向玩家与 DM 的文本统一使用**简体中文**；若原模组为英文，请翻译为符合 D&D 5e 官方习惯的中文。
3. **严格防剧透隔离**：
   - `readAloud`（朗读卡）：仅写玩家进入场景时看到的感官描写（第二人称），**禁止**包含 DC、陷阱位置、怪物血量或隐藏真相。
   - `dmSecrets`（DM 机密）：集中填写所有技能检定 DC、暗门/陷阱参数、怪物战术、NPC 真实动机、战利品与剧情触发条件。

---

## 标准 JSON 数据结构（严格遵守字段名与类型）

```json
{
  "meta": {
    "title": "模组名称（若是长模组，可标明章节名）",
    "summary": "100字以内的模组简介",
    "levelRange": "例如：1-3 级",
    "dmNotes": "整体带团备忘、核心节奏建议与关键线索汇总"
  },
  "scenes": [
    {
      "id": "scene-1-example",
      "chapter": "第一章 · 章节名",
      "title": "场景标题",
      "status": "active",
      "readAloud": "发给玩家的羊皮纸朗读文本（无剧透）",
      "dmSecrets": "仅 DM 可见的检定 DC、陷阱、战利品与战术说明",
      "linkedMapId": "map-1-example",
      "linkedEntityIds": ["mon-wolf-1", "mon-wolf-2", "npc-guide"],
      "handouts": [
        {
          "title": "可推送给玩家的线索标题（如信件/铭文/地图残片）",
          "content": "线索正文内容"
        }
      ],
      "branches": [
        {
          "label": "玩家选择或触发条件（如：深入洞窟 / 谈判失败进入战斗）",
          "targetSceneId": "scene-2-example"
        }
      ]
    }
  ],
  "maps": [
    {
      "id": "map-1-example",
      "name": "地图名称",
      "imageUrl": "",
      "gridSize": 64,
      "presetTokens": [
        {
          "entityId": "mon-wolf-1",
          "label": "恶狼1",
          "x": 12,
          "y": 6,
          "sizeInCells": 1,
          "isHidden": true
        }
      ]
    }
  ],
  "entities": [
    {
      "id": "mon-wolf-1",
      "name": "森林恶狼 A",
      "role": "Monster",
      "hp": 11,
      "ac": 13,
      "initBonus": 2,
      "actions": "啃咬：+4 命中，2d4+2 穿刺（力量豁免 DC 11 否则倒地）",
      "personality": "结群围攻落单目标，血量过半时尝试撤退。",
      "avatar": "",
      "statBlock": {
        "id": "mon-wolf-1",
        "name": "森林恶狼 A",
        "cr": "1/4",
        "sizeAndType": "中型野兽",
        "ac": 13,
        "hp": 11,
        "speed": 40,
        "initBonus": 2,
        "abilities": { "str": 12, "dex": 15, "con": 12, "int": 3, "wis": 12, "cha": 6 },
        "savingThrows": { "dex": 4 },
        "skills": [
          { "key": "perception", "label": "察觉", "bonus": 3 },
          { "key": "stealth", "label": "隐匿", "bonus": 4 }
        ],
        "resistances": [],
        "immunities": [],
        "vulnerabilities": [],
        "senses": "被动察觉 13",
        "traits": [
          { "name": "集群战术（Pack Tactics）", "description": "至少有一名未失能盟友在目标 5 尺内时，攻击检定具有优势。" }
        ],
        "actions": [
          {
            "id": "wolf-bite",
            "name": "啃咬",
            "actionCost": "action",
            "attackBonus": 4,
            "damageExpr": "2d4+2",
            "damageType": "穿刺",
            "range": "近战 5 尺",
            "description": "命中后目标需进行 DC 11 力量豁免，失败则陷入倒地。"
          }
        ]
      }
    }
  ]
}
```

---

## 引擎联动关键规则（请务必逐条遵守）

1. **场景与分支图（`scenes`）**：
   - 第 1 个场景 `status` 必须为 `"active"`，其余所有场景均为 `"unvisited"`。
   - 每个 `branches[].targetSceneId` 必须精确匹配 `scenes` 中已存在的 `id`，避免断链。
   - 若某场景为纯叙事无需战棋地图，`linkedMapId` 可省略或设为空字符串。
2. **同场多只同名怪物必须拆分独立 ID**：
   - VTT 的「一键拉入先攻」和「地图布怪」均按 `entityId` 索引。若某遭遇战有 3 只哥布林，请创建 3 个实体（如 `mon-goblin-1`、`mon-goblin-2`、`mon-goblin-3`，名称带 A/B/C 或编号），并全部放入该场景的 `linkedEntityIds` 与对应地图的 `presetTokens`。
3. **地图坐标与防剧透预设（`maps`）**：
   - `imageUrl` 与 `entities[].avatar` 一律留空 `""`（DM 会在 VTT 界面直接拖入本地图片绑定）。
   - `gridSize` 固定填 `64`。
   - `presetTokens` 的 `x`、`y` 请使用**格子坐标**，范围严格控制在 **`x: 2~22`、`y: 2~14`**，且不同棋子错开坐标不要重叠（可将 `x: 2~5` 预留给玩家小队入口）。
   - `sizeInCells`：小型/中型填 `1`，大型填 `2`，巨型填 `3`，超巨型填 `4`。
   - `isHidden`：敌对怪物默认 `true`（切图防剧透），公开可见的 NPC 设为 `false`。
4. **完整怪物卡（`entities[].statBlock`）精确枚举**：
   - 所有 `role: "Monster"` 的实体都必须补全 `statBlock`（按 D&D 5e 官方规则补齐合理数值）。
   - **属性键（`AbilityKey`）** 仅限：`"str" | "dex" | "con" | "int" | "wis" | "cha"`。
   - **技能键（`SkillKey`）** 仅限：`"acrobatics" | "animalHandling" | "arcana" | "athletics" | "deception" | "history" | "insight" | "intimidation" | "investigation" | "medicine" | "nature" | "perception" | "performance" | "persuasion" | "religion" | "sleightOfHand" | "stealth" | "survival"`。
   - **伤害类型（`damageType` / `resistances` / `immunities` / `vulnerabilities`）** 请使用标准中文词：`钝击`、`穿刺`、`挥砍`、`火焰`、`寒冷`、`闪电`、`雷鸣`、`强酸`、`毒素`、`暗蚀`、`光耀`、`力场`、`心灵`。
   - **动作消耗（`actionCost`）** 仅限：`"action" | "bonus" | "reaction" | "free"`。
   - **射程/触及（`range`）** 请使用标准中文格式以便引擎自动测距与触发借机：
     - 近战：`"近战 5 尺"` 或 `"近战 10 尺"`
     - 远程：`"远程 80/320 尺"` 或 `"60 尺"`
     - 自身 AoE：`"自身（15 尺锥形）"`
   - **多重攻击**：若有 Multiattack，单独建一条 `action`，加上 `"multiattackCount": 2`（攻击几次填几）。
   - **豁免 / 范围攻击（如龙息、火球术、雷鸣波）**：请填写 `saveAbility`、`saveDc`、`damageExpr`、`damageType`，并附带 `targetSpec`，示例：
     - 球形 AoE：`"targetSpec": { "mode": "aoe", "targetDisposition": "enemy", "aoeShape": "sphere", "aoeSizeFt": 20, "aoeOrigin": "point" }`
     - 自身锥形吐息：`"targetSpec": { "mode": "aoe", "targetDisposition": "enemy", "aoeShape": "cone", "aoeSizeFt": 15, "aoeOrigin": "self" }`
     - 自身灵光/立方：`"aoeShape"` 可选 `"sphere" | "cone" | "cube" | "aura"`；`"targetDisposition"` 可选 `"enemy" | "ally" | "ally_other" | "self" | "any"`。
   - **集群战术**：若怪物拥有集群战术，请确保 `traits[].name` 中包含 `"集群战术"` 字样，VTT 将自动判定盟友站位并赋予攻击优势。

现在，请根据我接下来发送的模组资料，直接生成完整的模组 JSON：
````

---

## 二、实用备团建议

1. **长模组按章拆分**：面对几十页的大型官模（如《凡戴尔的失落矿坑》《施特拉德的诅咒》），建议在提示词末尾追加一句「请先仅转换第一章（第 X~Y 页），生成独立 JSON」，既能防止 AI 输出被截断，也更方便在剧情树中清晰场控。
2. **现场补图再导出**：导入 JSON 后，在 **DM 模组控制台** 直接将本地地图图片（PNG/JPG）或角色头像拖入快捷槽位，随后点击 **「导出 JSON」** 即可打包保存（含图片），下次开团一键复原。
3. **标准示例对照**：项目内置了一份完整的示例文件 [samples/goblin-ambush-module.json](../samples/goblin-ambush-module.json)，你也可以把它一并附给 AI 作为参考样例。
