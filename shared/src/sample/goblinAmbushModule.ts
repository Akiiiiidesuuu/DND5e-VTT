import type { ModulePackage } from '../types/module.js';

// Lightweight inline SVG tactical maps encoded as data URLs so the sample module works out-of-the-box offline
const FOREST_ROAD_SVG = `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="832" viewBox="0 0 1280 832">
  <rect width="1280" height="832" fill="#18241d"/>
  <path d="M0 320 Q 320 270 640 370 T 1280 340 L 1280 500 Q 920 530 620 470 T 0 480 Z" fill="#463a2c"/>
  <path d="M0 355 Q 320 305 640 405 T 1280 375 L 1280 465 Q 920 495 620 435 T 0 445 Z" fill="#594a38"/>
  <g fill="#1f3b28" stroke="#0f1f15" stroke-width="4">
    <circle cx="150" cy="150" r="78"/><circle cx="290" cy="110" r="64"/><circle cx="510" cy="140" r="85"/>
    <circle cx="820" cy="130" r="92"/><circle cx="1070" cy="160" r="76"/><circle cx="1180" cy="100" r="60"/>
    <circle cx="160" cy="690" r="84"/><circle cx="430" cy="700" r="90"/><circle cx="740" cy="680" r="82"/>
    <circle cx="990" cy="710" r="94"/><circle cx="1170" cy="640" r="70"/>
  </g>
  <rect x="520" y="395" width="95" height="46" rx="8" fill="#6b4423" stroke="#2d1a0d" stroke-width="3" transform="rotate(-12 567 418)"/>
  <circle cx="670" cy="445" r="22" fill="#3b2c20" opacity="0.85"/>
  <circle cx="715" cy="410" r="19" fill="#3b2c20" opacity="0.85"/>
  <text x="28" y="42" fill="#d4b483" font-family="serif" font-size="22" opacity="0.8">翡翠林道 · 伏击路段（1格 = 5尺）</text>
</svg>`)}`;

const CAVE_ENTRANCE_SVG = `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="832" viewBox="0 0 1280 832">
  <rect width="1280" height="832" fill="#171921"/>
  <path d="M0 540 C 260 520 420 620 620 510 C 780 420 960 440 1280 480 L 1280 832 L 0 832 Z" fill="#1c2c22"/>
  <path d="M560 0 L 560 832" stroke="#264b68" stroke-width="84" stroke-linecap="round" opacity="0.85"/>
  <path d="M560 0 L 560 832" stroke="#3c739e" stroke-width="46" stroke-linecap="round" opacity="0.55"/>
  <path d="M350 420 Q 560 220 790 420 L 840 120 L 310 120 Z" fill="#2c2d36" stroke="#101117" stroke-width="6"/>
  <ellipse cx="565" cy="215" rx="145" ry="95" fill="#0d0e13"/>
  <g fill="#253f2c" stroke="#111e15" stroke-width="3">
    <circle cx="220" cy="540" r="65"/><circle cx="960" cy="560" r="78"/><circle cx="1090" cy="670" r="64"/>
  </g>
  <text x="28" y="42" fill="#d4b483" font-family="serif" font-size="22" opacity="0.8">黑牙洞窟入口 · 溪流哨岗（1格 = 5尺）</text>
</svg>`)}`;

export const SAMPLE_GOBLIN_MODULE: ModulePackage = {
  meta: {
    title: '翡翠林道伏击战（示例微型模组）',
    summary:
      '受雇护送补给马车前往灰石镇的冒险小队，在薄雾弥漫的翡翠林道上遭遇两匹倒毙的战马与隐藏在灌木丛中的哥布林伏兵。',
    levelRange: '1-2 级',
    dmNotes:
      '【带团提示】先在场景 1 朗读开场，给玩家 2 分钟调查或警戒；随后点击场景 2 的「一键切换场景与地图」与「一键拉入先攻」触发伏击战。伏击怪物默认隐藏，请待先攻开始后在地图上右键显形。',
  },
  scenes: [
    {
      id: 'scene-1-tavern-road',
      chapter: '第一章 · 启程',
      title: '薄雾林道与倒毙骏马',
      status: 'active',
      readAloud:
        '清晨的薄雾尚未散去，你们驾驶着装满矿工工具与麦酒的补给马车，沿着蜿蜒的翡翠林道向东前行。转过一处被橡树遮蔽的弯道后，拉车的骡子突然不安地嘶鸣停步——前方五十尺的泥土路中央，横躺着两匹身中黑羽箭的栗色骏马，马鞍旁散落着撕裂的地图袋。四周的灌木丛静得反常，连林鸟都停止了鸣叫。',
      dmSecrets:
        '【隐藏真相】这两匹马属于雇主矮人冈德伦及其护卫，半小时前被黑牙部落的哥布林伏击并拖往东北方的洞窟。\n• 察觉 DC 12：注意到北侧与南侧灌木丛中有折断的嫩枝和若隐若现的绿皮肤。\n• 医药/调查 DC 10：黑羽箭是典型的哥布林制式，马匹死亡不超过半小时，马鞍袋已被搜刮一空，但车辙旁留有一条通向北方的拖拽痕迹。',
      linkedMapId: 'map-forest-road',
      linkedEntityIds: ['npc-sildar-clue'],
      handouts: [
        {
          title: '撕裂的补给清单与血迹徽记',
          content:
            '一张沾着泥点与干涸血渍的羊皮纸单据，上面用矮人符文写着：“运往灰石镇·狮盾商行，货主：冈德伦·寻岩者”。单据背面被人用炭笔仓促画了一枚歪斜的弯月与獠牙记号——那是黑牙哥布林部落的标记。',
        },
      ],
      branches: [
        { label: '靠近检查马匹 / 触发林道伏击战', targetSceneId: 'scene-2-goblin-ambush' },
        { label: '识破埋伏后主动潜行绕至洞窟', targetSceneId: 'scene-3-cave-trail' },
      ],
    },
    {
      id: 'scene-2-goblin-ambush',
      chapter: '第一章 · 遭遇战',
      title: '哥布林林道伏击',
      status: 'unvisited',
      readAloud:
        '“咔嚓！”随着一声尖锐刺耳的哨响，道路两侧茂密的蕨类灌木猛然晃动！数支简陋的短箭破空而来，紧接着几道矮小佝偻、咧着尖牙的绿色身影挥舞着锈迹斑斑的弯刀跃出树影，用嘶哑的通用语尖叫道：“留下闪亮的东西，或者把命留下！”',
      dmSecrets:
        '【战术策略】\n• 两名哥布林弓手躲在北侧树后利用「敏捷逃脱（附赠躲藏）」射击；哥布林头目「尖耳」和一名近战斥候从南侧扑向最前排的 PC。\n• 当至少 2 名哥布林阵亡或「尖耳」HP 低于 5 时，最后一名存活的哥布林会试图向东北方的林间小径逃跑，若被俘虏并经威吓/游说 DC 10，会供出黑牙洞窟的位置和哨兵陷阱。',
      linkedMapId: 'map-forest-road',
      linkedEntityIds: ['mon-goblin-boss', 'mon-goblin-scout-1', 'mon-goblin-archer-1', 'mon-goblin-archer-2'],
      handouts: [
        {
          title: '哥布林头目腰间的铜哨与地图残片',
          content:
            '从头目「尖耳」身上搜出一枚粗糙的黄铜骨哨，以及半张炭笔画出的简易溪流路线图：标注着林道北侧五里外一处被藤蔓遮掩的岩洞入口，并画了两个小叉标记陷阱位置。',
        },
      ],
      branches: [
        { label: '追击逃兵 / 循血迹前往黑牙洞窟', targetSceneId: 'scene-3-cave-trail' },
        { label: '先押送马车直奔灰石镇求援', targetSceneId: 'scene-4-town-detour' },
      ],
    },
    {
      id: 'scene-3-cave-trail',
      chapter: '第二章 · 追踪',
      title: '黑牙洞窟入口与溪流哨岗',
      status: 'unvisited',
      readAloud:
        '顺着拖拽痕与被踩倒的灌木向北穿行约半小时，树林豁然开朗。一条清澈却湍急的浅溪从前方高耸的岩壁洞口汩汩流出。洞口被垂落的常春藤半遮半掩，在东侧的荆棘丛后，隐约传来两声低沉的咕哝与掷骨骰的清脆响声——似乎有两只值守的哥布林正躲在暗处偷懒。',
      dmSecrets:
        '【洞口布置】\n• 距洞口 30 尺的小径上设有一处套索陷阱（察觉 DC 12 发现，巧手 DC 10 拆除；触发则敏捷豁免 DC 11，失败被倒吊并惊动哨兵）。\n• 洞内关押着矮人护卫席尔达，若小队安静解决哨兵，可获得突袭洞内敌人的先机。',
      linkedMapId: 'map-cave-entrance',
      linkedEntityIds: ['mon-goblin-scout-1', 'mon-goblin-archer-1'],
      handouts: [
        {
          title: '溪边遗落的骑士佩章',
          content:
            '一枚沾满淤泥的银色狮鹫胸针，属于领主联盟特使席尔达·霍温特。背面刻着编号与一行细小铭文：“光耀不灭，誓守北境”。',
        },
      ],
      branches: [],
    },
    {
      id: 'scene-4-town-detour',
      chapter: '第二章 · 支线',
      title: '灰石镇狮盾商行（纯文本缺图槽位示例）',
      status: 'unvisited',
      readAloud:
        '你们决定先确保货物安全，加快脚步在黄昏前抵达了木栅栏环绕的灰石镇。镇口钟楼的晚钟正缓缓敲响，狮盾商行紧闭的橡木门前挂着一盏摇曳的油灯，女掌柜林琳听到矮人失踪的消息后脸色骤变。',
      dmSecrets:
        '【纯文本地图演示】本场景绑定的地图刻意留空了 imageUrl，DM 可在控制台右侧直接拖入一张本地酒馆/城镇地图，测试“缺失图片现场绑定”功能！\n• 林琳愿意支付 50 金币定金，请求冒险者明晨立刻返回林道寻找商队失物与矮人雇主。',
      linkedMapId: 'map-town-tavern',
      linkedEntityIds: ['npc-linene'],
      handouts: [],
      branches: [{ label: '整备补给后折返追踪黑牙洞窟', targetSceneId: 'scene-3-cave-trail' }],
    },
  ],
  maps: [
    {
      id: 'map-forest-road',
      name: '翡翠林道 · 伏击路段',
      imageUrl: FOREST_ROAD_SVG,
      gridSize: 64,
      presetTokens: [
        { entityId: 'mon-goblin-boss', label: '尖耳', x: 10, y: 9, sizeInCells: 1, isHidden: true },
        { entityId: 'mon-goblin-scout-1', label: '斥候', x: 7, y: 9, sizeInCells: 1, isHidden: true },
        { entityId: 'mon-goblin-archer-1', label: '弓1', x: 8, y: 3, sizeInCells: 1, isHidden: true },
        { entityId: 'mon-goblin-archer-2', label: '弓2', x: 13, y: 3, sizeInCells: 1, isHidden: true },
      ],
    },
    {
      id: 'map-cave-entrance',
      name: '黑牙洞窟入口',
      imageUrl: CAVE_ENTRANCE_SVG,
      gridSize: 64,
      presetTokens: [
        { entityId: 'mon-goblin-scout-1', label: '哨1', x: 14, y: 8, sizeInCells: 1, isHidden: true },
        { entityId: 'mon-goblin-archer-1', label: '哨2', x: 15, y: 9, sizeInCells: 1, isHidden: true },
      ],
    },
    {
      id: 'map-town-tavern',
      name: '灰石镇 · 狮盾商行（待绑定底图）',
      imageUrl: '',
      gridSize: 64,
      presetTokens: [{ entityId: 'npc-linene', label: '林琳', x: 6, y: 5, sizeInCells: 1, isHidden: false }],
    },
  ],
  entities: [
    {
      id: 'mon-goblin-boss',
      name: '哥布林头目「尖耳」',
      role: 'Monster',
      hp: 15,
      ac: 16,
      initBonus: 2,
      actions: '弯刀：+4 命中，1d6+2 挥砍；短弓：+4 命中，1d6+2 穿刺；反应「借刀挡箭」可令邻近哥布林承受一次攻击。',
      personality: '狡诈而贪生怕死，喜欢站在矮树后大喊大叫发号施令。',
      avatar: '',
    },
    {
      id: 'mon-goblin-scout-1',
      name: '哥布林伏击斥候',
      role: 'Monster',
      hp: 7,
      ac: 15,
      initBonus: 2,
      actions: '弯刀：+4 命中，1d6+2 挥砍；附赠动作「敏捷逃脱」（撤离或躲藏）。',
      personality: '狂躁好战，一旦陷入劣势立刻四散逃窜。',
      avatar: '',
    },
    {
      id: 'mon-goblin-archer-1',
      name: '哥布林灌木弓手 A',
      role: 'Monster',
      hp: 7,
      ac: 14,
      initBonus: 2,
      actions: '短弓（80/320尺）：+4 命中，1d6+2 穿刺；附赠动作躲藏。',
      personality: '死守灌木掩体，专挑看起来没有穿重甲的施法者射击。',
      avatar: '',
    },
    {
      id: 'mon-goblin-archer-2',
      name: '哥布林灌木弓手 B',
      role: 'Monster',
      hp: 7,
      ac: 14,
      initBonus: 2,
      actions: '短弓（80/320尺）：+4 命中，1d6+2 穿刺；附赠动作躲藏。',
      personality: '眼神不太好，但箭袋里装满涂了松脂的箭矢。',
      avatar: '',
    },
    {
      id: 'npc-sildar-clue',
      name: '失踪的商队护卫（线索）',
      role: 'NPC',
      hp: 27,
      ac: 16,
      initBonus: 1,
      actions: '长剑：+3 命中，1d8+1 挥砍（当前失踪，被囚于洞窟深处）。',
      personality: '正直沉稳的退役骑兵，若获救将提供丰厚情报与报酬。',
      avatar: '',
    },
    {
      id: 'npc-linene',
      name: '林琳·灰风（商行掌柜）',
      role: 'NPC',
      hp: 11,
      ac: 12,
      initBonus: 1,
      actions: '重弩：+2 命中，1d10 穿刺（防身用）。',
      personality: '言辞犀利、重视信誉的商行女掌柜，极度痛恨劫道的哥布林。',
      avatar: '',
    },
  ],
};
