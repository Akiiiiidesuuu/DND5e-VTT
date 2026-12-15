import type { Combatant, HealthTier } from '../types/combat.js';

export type CreatureArchetype =
  | 'pc'
  | 'undead'
  | 'dragon'
  | 'construct'
  | 'ooze'
  | 'elemental'
  | 'fiend'
  | 'beast'
  | 'giant'
  | 'aberration'
  | 'humanoid';

export function classifyCreatureArchetype(c: Pick<Combatant, 'type' | 'name' | 'statBlock'>): CreatureArchetype {
  if (c.type === 'pc') return 'pc';
  const raw = `${c.statBlock?.sizeAndType || ''} ${c.statBlock?.category || ''} ${c.name}`.toLowerCase();
  if (/不死|亡灵|骷髅|僵尸|巫妖|吸血鬼|幽灵|尸妖|食尸鬼|木乃伊/.test(raw)) return 'undead';
  if (/龙类|红龙|白龙|黑龙|蓝龙|绿龙|幼龙|巨龙|双足飞龙/.test(raw)) return 'dragon';
  if (/构装|魔像|活化盔甲|石像鬼/.test(raw)) return 'construct';
  if (/泥怪|软泥|凝胶|黑布丁|赭冻/.test(raw)) return 'ooze';
  if (/元素|火元素|水元素|风元素|土元素/.test(raw)) return 'elemental';
  if (/邪魔|恶魔|魔鬼|炎魔|魅魔|小魔鬼|地狱犬/.test(raw)) return 'fiend';
  if (/巨人|巨魔|食人魔/.test(raw)) return 'giant';
  if (/异怪|眼魔|夺心魔|诺斯|底栖/.test(raw)) return 'aberration';
  if (/野兽|怪兽|狼|熊|蜘蛛|鹰|狮|鳄|蟒|枭熊|狮鹫|蜥蜴|紫虫|拟箱怪/.test(raw)) return 'beast';
  return 'humanoid';
}

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

/**
 * Generates a vivid, anti-spoiler 1-sentence combat narrative when a creature's
 * qualitative injury tier worsens (injured / bloodied / critical) or it falls (dead / 0 HP).
 * NEVER discloses exact numeric HP or AC!
 */
export function buildInjuryNarrative(
  target: Pick<Combatant, 'type' | 'name' | 'statBlock'>,
  prevTier: HealthTier,
  nextTier: HealthTier,
  damageType?: string
): string | null {
  if (prevTier === nextTier) return null;
  const arch = classifyCreatureArchetype(target);
  const name = target.name;
  const dmgFlavor = damageType ? getDamageImpactPhrase(damageType) : '';

  if (nextTier === 'dead') {
    const deathLines: Record<CreatureArchetype, string[]> = {
      pc: [
        `${name}眼前一黑，踉跄着单膝跪地，随即失去意识倒在血泊之中！`,
        `${dmgFlavor ? `${dmgFlavor}，` : ''}${name}闷哼一声重重倒下，陷入濒死昏迷！`,
      ],
      undead: [
        `${name}眼眶中的幽蓝魂火骤然熄灭，干枯的躯体哗啦散落成一地碎骨与灰烬！`,
        `伴随一声刺耳的哀嚎，维系${name}的死灵魔力彻底崩解，化作死寂尘埃。`,
      ],
      dragon: [
        `${name}发出震耳欲聋的临终龙吼，庞大的身躯轰然倾塌，焦灼的龙血染红了战场的碎石！`,
        `折翼的${name}无力地垂下头颅，灼热的吐息在喉间化作最后一缕黑烟散去。`,
      ],
      construct: [
        `${name}胸前的奥术核心猛然迸出电弧随即彻底黯淡，沉重的身躯僵直倒地！`,
        `齿轮与符文接连崩碎，${name}失去动力，化作一堆冰冷的残骸。`,
      ],
      ooze: [
        `${name}粘稠的胶状躯体剧烈抽搐后彻底溃散，化作一滩失去活性的浊液！`,
      ],
      elemental: [
        `${name}狂暴的元素形态分崩离析，在一阵能量余波中消散回位面尘埃！`,
      ],
      fiend: [
        `${name}在硫磺恶臭与暗红火花中发出不甘的诅咒，残躯逐渐汽化被驱逐回深渊！`,
      ],
      giant: [
        `${name}如山岳般沉重的身躯晃了晃，轰然砸落地面，激起漫天尘土！`,
      ],
      aberration: [
        `${name}扭曲的触须疯狂抽搐后无力垂落，古怪的灵能低语戛然而止！`,
      ],
      beast: [
        `${name}发出一声凄厉的悲鸣，四肢一软重重栽倒在地，不再动弹。`,
      ],
      humanoid: [
        `${name}手中的兵器脱手飞出，惨叫一声仰面栽倒，彻底失去了生息。`,
        `${dmgFlavor ? `${dmgFlavor}，` : ''}${name}双眼圆睁，踉跄两步后轰然倒地伏诛！`,
      ],
    };
    return pick(deathLines[arch]);
  }

  if (nextTier === 'critical') {
    const critLines: Record<CreatureArchetype, string[]> = {
      pc: [
        `${name}浑身浴血、呼吸急促，已然到了极限边缘！`,
      ],
      undead: [
        `${name}的骸骨裂纹密布、咯吱作响，眼中的魂火摇曳欲灭！`,
      ],
      dragon: [
        `${name}浑身鳞甲崩碎、鲜血淋漓，发出的咆哮已带上一丝虚弱的喘息！`,
      ],
      construct: [
        `${name}外壳严重变形、火星四溅，动作变得迟缓而刺耳，仿佛随时会解体！`,
      ],
      ooze: [
        `${name}的胶状身躯大块剥落，剧烈沸腾着缩成残破的一团！`,
      ],
      elemental: [
        `${name}周身翻涌的元素光辉黯淡飘忽，形体已开始涣散！`,
      ],
      fiend: [
        `${name}漆黑的魔血不断滴落，怒吼着却已摇摇欲坠，凶焰大减！`,
      ],
      giant: [
        `${name}捂着深可见骨的创口踉跄后退，庞大身躯摇摇欲坠、奄奄一息！`,
      ],
      aberration: [
        `${name}体表渗出诡异粘液，发出刺耳的尖啸，显然已是强弩之末！`,
      ],
      beast: [
        `${name}伤痕累累、步履蹒跚，喉间发出惊惶而虚弱的低呜！`,
      ],
      humanoid: [
        `${name}鲜血直流、摇摇欲坠，眼中闪过恐慌，已然奄奄一息！`,
        `${name}勉强拄着武器才没倒下，浑身颤抖，已是强弩之末！`,
      ],
    };
    return pick(critLines[arch]);
  }

  if (nextTier === 'bloodied') {
    const bloodiedLines: Record<CreatureArchetype, string[]> = {
      pc: [
        `${name}咬紧牙关稳住身形，身上已添了数道触目惊心的伤口。`,
      ],
      undead: [
        `${name}的躯壳碎裂了一大块，阴冷的死气正从缺口处丝丝外泄。`,
      ],
      dragon: [
        `${name}坚硬的龙鳞被掀翻数片，灼热的龙血顺着侧腹淌下，彻底激怒了它！`,
      ],
      construct: [
        `${name}装甲凹陷、零件错位，运转时发出沉闷的金属摩擦声。`,
      ],
      ooze: [
        `${name}的半透明躯体被斩开一道深痕，剧烈翻滚着重新聚拢。`,
      ],
      elemental: [
        `${name}炽烈的核心明灭不定，能量轮廓明显黯淡了一圈。`,
      ],
      fiend: [
        `${name}暴怒地舔去嘴角黑血，周身邪气因剧痛而剧烈翻腾。`,
      ],
      giant: [
        `${name}痛哼一声，粗壮的臂膀血迹斑斑，呼吸明显变得粗重。`,
      ],
      aberration: [
        `${name}发出一阵尖锐的精神杂音，几条触须无力地耷拉下来。`,
      ],
      beast: [
        `${name}皮毛染血，凶狠地龇起獠牙却下意识后退了半步。`,
      ],
      humanoid: [
        `${name}闷哼着捂住流血的伤口，神色骤变，气势大不如前。`,
      ],
    };
    return pick(bloodiedLines[arch]);
  }

  if (nextTier === 'injured' && prevTier === 'healthy') {
    const injuredLines: Record<CreatureArchetype, string[]> = {
      pc: [`${name}挂了彩，但仍保持着稳健的战斗姿态。`],
      undead: [`${name}枯朽的躯体上多了一道清晰裂痕，却毫无痛觉地继续逼近。`],
      dragon: [`${name}鳞片上擦出一道焦痕，它轻蔑地低吼一声，龙瞳锁定了攻击者。`],
      construct: [`${name}冰冷的外壳留下一道凹痕，机械般地继续执行指令。`],
      ooze: [`${name}表面泛起一圈涟漪，粘液微微飞溅。`],
      elemental: [`${name}外层元素激荡散开少许，随即重新汇聚。`],
      fiend: [`${name}身上划开一道血口，反而露出残忍的狞笑。`],
      giant: [`${name}被击痛了表皮，恼怒地挥舞着武器咆哮。`],
      aberration: [`${name}怪异的甲壳被划破了一角，发出令人不安的低鸣。`],
      beast: [`${name}吃痛低吼，毛发倒竖，变得更加焦躁凶猛。`],
      humanoid: [`${name}吃痛皱眉，身上添了一道轻伤。`],
    };
    return pick(injuredLines[arch]);
  }

  return null;
}

function getDamageImpactPhrase(damageType: string): string {
  if (/火焰/.test(damageType)) return '烈焰灼烧着躯体';
  if (/寒冷/.test(damageType)) return '刺骨寒霜瞬间蔓延';
  if (/闪电/.test(damageType)) return '狂暴电弧贯穿全身';
  if (/雷鸣/.test(damageType)) return '震耳冲击波将其震飞';
  if (/光耀/.test(damageType)) return '圣洁辉光如利刃般净化';
  if (/暗蚀/.test(damageType)) return '枯萎黑雾侵蚀生机';
  if (/强酸/.test(damageType)) return '腐蚀酸液嗤嗤作响';
  if (/毒素/.test(damageType)) return '剧毒迅速渗入血脉';
  if (/心灵/.test(damageType)) return '无形精神尖刺撕裂心智';
  if (/力场/.test(damageType)) return '纯粹奥术冲击轰然炸裂';
  if (/挥砍/.test(damageType)) return '利刃劈开血肉';
  if (/穿刺/.test(damageType)) return '锐锋狠狠贯穿要害';
  if (/钝击/.test(damageType)) return '沉重一击震碎护具';
  return '';
}

export function buildAttackFlavorNarrative(params: {
  attackerName: string;
  targetName: string;
  isCritSuccess: boolean;
  isCritFail: boolean;
  attackHit?: boolean;
}): string | null {
  const { attackerName, targetName, isCritSuccess, isCritFail, attackHit } = params;
  if (isCritSuccess) {
    return pick([
      `✨ 精准绝伦的一击！${attackerName}看穿了${targetName}防御的瞬间破绽，直击致命要害！`,
      `✨ 势不可挡！${attackerName}的攻势如雷霆贯落，狠狠撕开了${targetName}的防线！`,
    ]);
  }
  if (isCritFail) {
    return pick([
      `💨 糟糕的失手！${attackerName}脚下一滑，攻击险些脱手偏出老远！`,
      `💨 ${attackerName}的招式完全挥空，破绽大露地擦着空气掠过！`,
    ]);
  }
  if (attackHit === false) {
    return pick([
      `🛡️ 铛！${attackerName}的攻击被${targetName}的护甲弹开，迸出一串火星。`,
      `💨 ${targetName}灵巧侧身闪避，${attackerName}的攻势堪堪擦肩而过。`,
      `🛡️ ${targetName}架起防御化解了${attackerName}这一击，毫发无伤。`,
    ]);
  }
  return null;
}
