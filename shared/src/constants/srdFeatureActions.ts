import type { CharacterFeatureAction, ClassResource } from '../types/character.js';
import { getBarbarianRageMax, getBardInspirationDie, resolveClassIdByName } from './srdProgression.js';

export function getSuperiorityDie(level: number): number {
  if (level >= 18) return 12;
  if (level >= 10) return 10;
  return 8;
}

export function getSuperiorityMax(level: number): number {
  if (level >= 15) return 6;
  if (level >= 7) return 5;
  return 4;
}

export function getBattleMasterManeuverQuota(level: number): number {
  if (level === 3) return 3;
  if (level === 7 || level === 10 || level === 15) return 2;
  return 0;
}

export interface BattleMasterManeuverDef {
  id: string;
  name: string;
  shortDesc: string;
  build: (supDie: number) => CharacterFeatureAction;
}

export const BATTLE_MASTER_MANEUVERS: BattleMasterManeuverDef[] = [
  {
    id: 'bm-trip-attack',
    name: '摔绊攻击',
    shortDesc: '命中追加卓越骰伤害，目标过力量豁免否则倒地',
    build: (supDie) => ({
      id: 'bm-trip-attack',
      name: '战技：摔绊攻击',
      actionCost: 'free',
      triggerMode: 'on_hit',
      resourceNameMatch: '卓越骰',
      resourceCost: 1,
      rollExpr: `1d${supDie}`,
      rollLabel: '摔绊攻击 · 卓越骰附加伤害',
      damageType: '战技附加',
      saveAbility: 'str',
      saveDcBasis: 'maxStrDex',
      saveEffect: '失败则大型及以下目标陷入【倒地】！',
      summary: `武器命中时消耗 1 卓越骰附加 1d${supDie} 伤害，目标须过力量豁免否则倒地。`,
    }),
  },
  {
    id: 'bm-disarming-attack',
    name: '缴械攻击',
    shortDesc: '命中追加卓越骰伤害，目标过力量豁免否则武器脱手',
    build: (supDie) => ({
      id: 'bm-disarming-attack',
      name: '战技：缴械攻击',
      actionCost: 'free',
      triggerMode: 'on_hit',
      resourceNameMatch: '卓越骰',
      resourceCost: 1,
      rollExpr: `1d${supDie}`,
      rollLabel: '缴械攻击 · 卓越骰附加伤害',
      damageType: '战技附加',
      saveAbility: 'str',
      saveDcBasis: 'maxStrDex',
      saveEffect: '失败则目标手持武器/物品脱手掉落脚边！',
      summary: `武器命中时消耗 1 卓越骰附加 1d${supDie} 伤害，目标须过力量豁免否则脱手。`,
    }),
  },
  {
    id: 'bm-precision-attack',
    name: '精准攻击',
    shortDesc: '未命中时掷卓越骰补正命中点数尝试逆转',
    build: (supDie) => ({
      id: 'bm-precision-attack',
      name: '战技：精准攻击',
      actionCost: 'free',
      triggerMode: 'on_miss',
      resourceNameMatch: '卓越骰',
      resourceCost: 1,
      rollExpr: `1d${supDie}`,
      rollLabel: '精准攻击 · 命中加值补正',
      summary: `攻击未命中时消耗 1 卓越骰掷 1d${supDie} 补正命中以尝试逆转。`,
    }),
  },
  {
    id: 'bm-riposte',
    name: '反击 (Riposte)',
    shortDesc: '敌人近战失手时消耗反应立刻反击并追加卓越骰伤害',
    build: (supDie) => ({
      id: 'bm-riposte',
      name: '战技：反击',
      actionCost: 'reaction',
      triggerMode: 'strike_queue',
      strikeCount: 1,
      targetDisposition: 'enemy',
      resourceNameMatch: '卓越骰',
      resourceCost: 1,
      rollExpr: `1d${supDie}`,
      rollLabel: '反击战技 · 卓越骰附加伤害',
      damageType: '战技附加',
      triggerWeaponAttack: true,
      summary: `敌人近战未命中你时，消耗 1 反应 + 1 卓越骰发动反击（命中后追加 +1d${supDie} 伤害）。`,
    }),
  },
  {
    id: 'bm-menacing-attack',
    name: '威慑攻击',
    shortDesc: '命中追加卓越骰伤害，目标过感知豁免否则恐慌',
    build: (supDie) => ({
      id: 'bm-menacing-attack',
      name: '战技：威慑攻击',
      actionCost: 'free',
      triggerMode: 'on_hit',
      resourceNameMatch: '卓越骰',
      resourceCost: 1,
      rollExpr: `1d${supDie}`,
      rollLabel: '威慑攻击 · 卓越骰附加伤害',
      damageType: '战技附加',
      saveAbility: 'wis',
      saveDcBasis: 'maxStrDex',
      saveEffect: '失败则目标对你陷入【恐慌】直到你下回合结束！',
      summary: `武器命中时消耗 1 卓越骰附加 1d${supDie} 伤害，目标须过感知豁免否则恐慌。`,
    }),
  },
  {
    id: 'bm-pushing-attack',
    name: '推击攻击',
    shortDesc: '命中追加卓越骰伤害，目标过力量豁免否则被击退至多 15 尺',
    build: (supDie) => ({
      id: 'bm-pushing-attack',
      name: '战技：推击攻击',
      actionCost: 'free',
      triggerMode: 'on_hit',
      resourceNameMatch: '卓越骰',
      resourceCost: 1,
      rollExpr: `1d${supDie}`,
      rollLabel: '推击攻击 · 卓越骰附加伤害',
      damageType: '战技附加',
      saveAbility: 'str',
      saveDcBasis: 'maxStrDex',
      saveEffect: '失败则大型及以下目标被击退至多 15 尺！',
      summary: `武器命中时消耗 1 卓越骰附加 1d${supDie} 伤害，目标须过力量豁免否则被推离 15 尺。`,
    }),
  },
  {
    id: 'bm-feinting-attack',
    name: '佯攻',
    shortDesc: '附赠动作耗 1 卓越骰，下次对 5 尺内目标攻击优势并加伤',
    build: (supDie) => ({
      id: 'bm-feinting-attack',
      name: '战技：佯攻',
      actionCost: 'bonus',
      triggerMode: 'utility',
      targetDisposition: 'enemy',
      rangeFt: 5,
      resourceNameMatch: '卓越骰',
      resourceCost: 1,
      rollExpr: `1d${supDie}`,
      rollLabel: '佯攻 · 附加伤害骰',
      summary: `消耗 1 附赠 + 1 卓越骰：本回合对 5 尺内目标的下一次攻击获得优势并追加 1d${supDie} 伤害。`,
    }),
  },
  {
    id: 'bm-parry',
    name: '招架 (Parry)',
    shortDesc: '受近战伤害时消耗反应减少 卓越骰 + 敏捷调整值 点伤害',
    build: (supDie) => ({
      id: 'bm-parry',
      name: '战技：招架减伤',
      actionCost: 'reaction',
      triggerMode: 'utility',
      resourceNameMatch: '卓越骰',
      resourceCost: 1,
      rollExpr: `1d${supDie}+DEX`,
      rollLabel: '招架 · 近战伤害减免值',
      summary: `被近战攻击命中时，消耗 1 反应 + 1 卓越骰减少 1d${supDie} + 敏捷调整值点伤害。`,
    }),
  },
  {
    id: 'bm-rally',
    name: '鼓舞呐喊',
    shortDesc: '附赠动作令盟友获得 卓越骰 + 魅力调整值 点临时生命值',
    build: (supDie) => ({
      id: 'bm-rally',
      name: '战技：鼓舞呐喊',
      actionCost: 'bonus',
      triggerMode: 'utility',
      targetDisposition: 'ally_other',
      rangeFt: 60,
      resourceNameMatch: '卓越骰',
      resourceCost: 1,
      rollExpr: `1d${supDie}+CHA`,
      rollLabel: '鼓舞呐喊 · 临时生命值',
      summary: `消耗 1 附赠 + 1 卓越骰：令一名可见盟友获得 1d${supDie} + 魅力调整值点临时生命值。`,
    }),
  },
  {
    id: 'bm-commanders-strike',
    name: '司令官打击',
    shortDesc: '让渡一次攻击并消耗附赠，令盟友以反应发动带卓越骰加伤的攻击',
    build: (supDie) => ({
      id: 'bm-commanders-strike',
      name: '战技：司令官打击',
      actionCost: 'bonus',
      triggerMode: 'utility',
      targetDisposition: 'ally_other',
      rangeFt: 60,
      resourceNameMatch: '卓越骰',
      resourceCost: 1,
      rollExpr: `1d${supDie}`,
      rollLabel: '司令官打击 · 盟友附加伤害',
      summary: `让渡一次攻击并消耗 1 附赠 + 1 卓越骰：指定一名盟友用反应立刻发动一次武器攻击并追加 1d${supDie} 伤害。`,
    }),
  },
];

export function buildBattleMasterManeuverAction(
  maneuverId: string,
  level: number
): CharacterFeatureAction | null {
  const def = BATTLE_MASTER_MANEUVERS.find((m) => m.id === maneuverId);
  if (!def) return null;
  return def.build(getSuperiorityDie(level));
}

/**
 * Returns ALL authentic D&D 5e PHB clickable Feature Actions & Class/Subclass Resources
 * that a character of `(className, level, subclass)` should possess up to `level`.
 */
export function buildClassFeatureKit(
  className: string,
  level: number,
  subclass?: string,
  abilities?: { wis?: number; cha?: number }
): {
  resources: Array<Omit<ClassResource, 'id'>>;
  featureActions: CharacterFeatureAction[];
} {
  const classId = resolveClassIdByName(className);
  const resources: Array<Omit<ClassResource, 'id'>> = [];
  const featureActions: CharacterFeatureAction[] = [];

  // ---- FIGHTER ----
  if (classId === 'fighter') {
    resources.push({
      name: '回气 (1d10+等级)',
      current: 1,
      max: 1,
      resetOn: 'short',
      actionCost: 'bonus',
      effectKind: 'secondWind',
      description: '附赠动作恢复 1d10 + 战士等级 HP（短休恢复）',
    });
    if (level >= 2) {
      const surgeMax = level >= 17 ? 2 : 1;
      resources.push({
        name: '动作如潮',
        current: surgeMax,
        max: surgeMax,
        resetOn: 'short',
        actionCost: 'free',
        effectKind: 'actionSurge',
        description: '本回合立刻获得 +1 额外标准动作',
      });
    }
    if (level >= 9) {
      const indMax = level >= 17 ? 3 : level >= 13 ? 2 : 1;
      resources.push({
        name: '不屈重掷',
        current: indMax,
        max: indMax,
        resetOn: 'long',
        actionCost: 'free',
        description: '重掷一次失败的豁免检定',
      });
    }

    // Subclass: Battle Master (Lv.3+)
    if (level >= 3 && subclass === '战斗大师') {
      const supDie = getSuperiorityDie(level);
      const supMax = getSuperiorityMax(level);
      resources.push({
        name: `卓越骰 (d${supDie})`,
        current: supMax,
        max: supMax,
        resetOn: 'short',
        actionCost: 'free',
        description: `战斗大师战技资源（短休全恢复，当前 d${supDie}）`,
      });
      featureActions.push(
        {
          id: 'bm-trip-attack',
          name: '战技：摔绊攻击',
          actionCost: 'free',
          triggerMode: 'on_hit',
          resourceNameMatch: '卓越骰',
          resourceCost: 1,
          rollExpr: `1d${supDie}`,
          rollLabel: '摔绊攻击 · 卓越骰附加伤害',
          damageType: '战技附加',
          saveAbility: 'str',
          saveDcBasis: 'maxStrDex',
          saveEffect: '失败则大型及以下目标陷入【倒地】！',
          summary: `武器命中时在上方确认条触发：消耗 1 卓越骰附加 1d${supDie} 伤害，目标须过力量豁免否则倒地。`,
        },
        {
          id: 'bm-disarming-attack',
          name: '战技：缴械攻击',
          actionCost: 'free',
          triggerMode: 'on_hit',
          resourceNameMatch: '卓越骰',
          resourceCost: 1,
          rollExpr: `1d${supDie}`,
          rollLabel: '缴械攻击 · 卓越骰附加伤害',
          damageType: '战技附加',
          saveAbility: 'str',
          saveDcBasis: 'maxStrDex',
          saveEffect: '失败则目标手持武器/物品脱手掉落脚边！',
          summary: `武器命中时在上方确认条触发：消耗 1 卓越骰附加 1d${supDie} 伤害，目标须过力量豁免否则脱手。`,
        },
        {
          id: 'bm-precision-attack',
          name: '战技：精准攻击',
          actionCost: 'free',
          triggerMode: 'on_miss',
          resourceNameMatch: '卓越骰',
          resourceCost: 1,
          rollExpr: `1d${supDie}`,
          rollLabel: '精准攻击 · 命中加值补正',
          summary: `攻击未命中时在上方确认条触发：消耗 1 卓越骰掷 1d${supDie} 补正命中以尝试逆转！`,
        },
        {
          id: 'bm-riposte',
          name: '战技：反击 (Riposte)',
          actionCost: 'reaction',
          triggerMode: 'strike_queue',
          strikeCount: 1,
          targetDisposition: 'enemy',
          resourceNameMatch: '卓越骰',
          resourceCost: 1,
          rollExpr: `1d${supDie}`,
          rollLabel: '反击战技 · 卓越骰附加伤害',
          damageType: '战技附加',
          triggerWeaponAttack: true,
          summary: `敌人近战未命中你时，消耗 1 反应 + 1 卓越骰发动反击（先掷命中，命中后伤害自动附带 +1d${supDie}）！`,
        },
        {
          id: 'bm-menacing-attack',
          name: '战技：威慑攻击',
          actionCost: 'free',
          triggerMode: 'on_hit',
          resourceNameMatch: '卓越骰',
          resourceCost: 1,
          rollExpr: `1d${supDie}`,
          rollLabel: '威慑攻击 · 卓越骰附加伤害',
          damageType: '战技附加',
          saveAbility: 'wis',
          saveDcBasis: 'maxStrDex',
          saveEffect: '失败则目标对你陷入【恐慌】直到你下回合结束！',
          summary: `武器命中时在上方确认条触发：消耗 1 卓越骰附加 1d${supDie} 伤害，目标须过感知豁免否则恐慌。`,
        }
      );
    }
  }

  // ---- BARBARIAN ----
  if (classId === 'barbarian') {
    const rageMax = getBarbarianRageMax(level);
    resources.push({
      name: '狂暴',
      current: rageMax,
      max: rageMax,
      resetOn: 'long',
      actionCost: 'bonus',
      effectKind: 'rage',
      description: '附赠动作进入狂暴：物理抗性，近战力量伤害加成',
    });
    if (level >= 2) {
      featureActions.push({
        id: 'barb-reckless',
        name: '鲁莽攻击（本回合近战优势）',
        actionCost: 'free',
        triggerMode: 'self_buff',
        summary: '本回合所有近战力量攻击自动获得优势（直到你下回合开始，敌人对你攻击优势）。',
      });
    }
    if (level >= 3 && subclass === '狂战士道途') {
      featureActions.push({
        id: 'barb-frenzy-atk',
        name: '狂热附赠攻击',
        actionCost: 'bonus',
        triggerMode: 'strike_queue',
        strikeCount: 1,
        triggerWeaponAttack: true,
        summary: '狂热狂暴期间以附赠动作激活 1 次近战武器攻击（先掷命中、命中再掷伤）！',
      });
    }
  }

  // ---- ROGUE ----
  if (classId === 'rogue') {
    const sneakDice = Math.ceil(level / 2);
    featureActions.push({
      id: 'rog-sneak-attack',
      name: `偷袭 (+${sneakDice}d6)`,
      actionCost: 'free',
      triggerMode: 'on_hit',
      rollExpr: `${sneakDice}d6`,
      rollLabel: '游荡者偷袭伤害',
      damageType: '偷袭附加',
      summary: `每回合一次：灵巧/远程武器命中时在上方确认条附加 +${sneakDice}d6 伤害！`,
    });
    if (level >= 2) {
      featureActions.push(
        {
          id: 'rogue-cunning-dash',
          name: '灵巧动作：疾走',
          actionCost: 'bonus',
          grantMovement: true,
          summary: '游荡者 2 级特性：使用附赠动作执行疾走，额外获得满额移动力！',
        },
        {
          id: 'rogue-cunning-disengage',
          name: '灵巧动作：撤离',
          actionCost: 'bonus',
          summary: '游荡者 2 级特性：使用附赠动作撤离，本回合移动不触发借机攻击！',
        },
        {
          id: 'rogue-cunning-hide',
          name: '灵巧动作：躲藏',
          actionCost: 'bonus',
          rollExpr: 'STEALTH',
          rollLabel: '灵巧动作 · 附赠隐匿检定',
          summary: '游荡者 2 级特性：使用附赠动作执行躲藏并自动投掷隐匿检定！',
        }
      );
    }
    if (level >= 5) {
      featureActions.push({
        id: 'rogue-uncanny-dodge',
        name: '直觉闪避（伤害减半）',
        actionCost: 'reaction',
        summary: '被可见攻击者命中时，消耗 1 反应令本次攻击对你的伤害直接减半！',
      });
    }
  }

  // ---- MONK ----
  if (classId === 'monk') {
    const maDie = level >= 17 ? 10 : level >= 11 ? 8 : level >= 5 ? 6 : 4;
    featureActions.push({
      id: 'monk-martial-strike',
      name: `武艺：附赠徒手打击 (1d${maDie})`,
      actionCost: 'bonus',
      triggerMode: 'strike_queue',
      strikeCount: 1,
      isUnarmedStrike: true,
      requiresAttackActionThisTurn: true,
      targetDisposition: 'enemy',
      rangeFt: 5,
      summary: `攻击动作后以 1 附赠动作发动 1 次徒手打击（5尺近战，先掷命中，命中造成 1d${maDie}+敏/力 钝击伤害）！`,
    });
    if (level >= 2) {
      resources.push({
        name: '气点 (Ki)',
        current: level,
        max: level,
        resetOn: 'short',
        actionCost: 'bonus',
        effectKind: 'ki',
        description: '短休全部恢复的武僧气点资源',
      });
      featureActions.push(
        {
          id: 'monk-flurry',
          name: `疾风连击（×2 徒手打击 · 1d${maDie}）`,
          actionCost: 'bonus',
          triggerMode: 'strike_queue',
          strikeCount: 2,
          isUnarmedStrike: true,
          requiresAttackActionThisTurn: true,
          targetDisposition: 'enemy',
          rangeFt: 5,
          resourceNameMatch: '气点',
          resourceCost: 1,
          triggerWeaponAttack: true,
          summary: `攻击动作后消耗 1 附赠 + 1 气点，激活 2 次独立徒手打击（每次先掷命中比对 AC，命中再掷 1d${maDie}+敏/力，支持中途换目标）！`,
        },
        {
          id: 'monk-patient-defense',
          name: '忍耐防御（附赠回避）',
          actionCost: 'bonus',
          triggerMode: 'self_buff',
          resourceNameMatch: '气点',
          resourceCost: 1,
          summary: '消耗 1 附赠 + 1 气点自动挂上【回避】状态（对你攻击劣势、敏捷豁免优势）。',
        },
        {
          id: 'monk-step-wind',
          name: '健步如风（附赠疾走/撤离）',
          actionCost: 'bonus',
          triggerMode: 'utility',
          resourceNameMatch: '气点',
          resourceCost: 1,
          grantMovement: true,
          summary: '消耗 1 附赠 + 1 气点执行疾走或撤离，获得满额额外移动力且跳跃距离翻倍！',
        }
      );
    }
    if (level >= 3) {
      featureActions.push({
        id: 'monk-deflect-missiles',
        name: '拨挡飞箭（远程减伤）',
        actionCost: 'reaction',
        triggerMode: 'utility',
        rollExpr: '1d10+DEX+LVL',
        rollLabel: '拨挡飞箭 · 远程伤害减免值',
        summary: '被远程武器击中时以反应减少 1d10 + 敏捷调整值 + 武僧等级点伤害！',
      });
    }
    if (level >= 5) {
      featureActions.push({
        id: 'monk-stunning-strike',
        name: '震慑拳（命中附带眩晕）',
        actionCost: 'free',
        triggerMode: 'on_hit',
        resourceNameMatch: '气点',
        resourceCost: 1,
        saveAbility: 'con',
        saveDcBasis: 'wis',
        saveEffect: '失败则目标陷入【眩晕】直到你下回合结束！',
        summary: '近战武器/徒手命中时在上方确认条触发：消耗 1 气点令目标过体质豁免否则【眩晕】！',
      });
    }
  }

  // ---- PALADIN ----
  if (classId === 'paladin') {
    resources.push({
      name: '圣疗池 (5×等级)',
      current: level * 5,
      max: level * 5,
      resetOn: 'long',
      actionCost: 'action',
      effectKind: 'layOnHands',
      description: '动作消耗点数治疗等额 HP',
    });
    if (level >= 2) {
      featureActions.push({
        id: 'pal-divine-smite',
        name: '至圣斩（1环 +2d8 光耀）',
        actionCost: 'free',
        triggerMode: 'on_hit',
        spellSlotLevel: 1,
        rollExpr: '2d8',
        rollLabel: '至圣斩 · 光耀伤害',
        damageType: '光耀',
        summary: '近战武器命中时在上方确认条触发：消耗 1 环法术位追加 2d8 光耀伤害！',
      });
    }
    if (level >= 3) {
      resources.push({
        name: '引导神力',
        current: 1,
        max: 1,
        resetOn: 'short',
        actionCost: 'action',
        effectKind: 'channelDivinity',
        description: '圣武士誓言引导神力（短休恢复）',
      });
      if (subclass === '复仇之誓') {
        featureActions.push({
          id: 'pal-vow-enmity',
          name: '仇敌誓言（对目标全攻击优势）',
          actionCost: 'bonus',
          triggerMode: 'target_debuff',
          targetDisposition: 'enemy',
          rangeFt: 10,
          resourceNameMatch: '引导神力',
          resourceCost: 1,
          summary: '消耗 1 附赠 + 1 引导神力：标记 10 尺内 1 名敌人，1 分钟内对其所有攻击自动获得优势！',
        });
      } else if (subclass === '奉献之誓') {
        featureActions.push({
          id: 'pal-sacred-weapon',
          name: '神圣武器（命中+魅力修正）',
          actionCost: 'action',
          triggerMode: 'self_buff',
          resourceNameMatch: '引导神力',
          resourceCost: 1,
          summary: '消耗 1 动作 + 1 引导神力：1 分钟内武器命中自动额外加魅力调整值！',
        });
      }
    }
  }

  // ---- RANGER ----
  if (classId === 'ranger') {
    if (level >= 3 && subclass === '猎人（巨像杀手）') {
      featureActions.push({
        id: 'rng-colossus-slayer',
        name: '巨像杀手 (+1d8 伤害)',
        actionCost: 'free',
        triggerMode: 'on_hit',
        rollExpr: '1d8',
        rollLabel: '巨像杀手 · 额外武器伤害',
        damageType: '额外伤害',
        summary: '每回合一次：武器命中已受伤敌人时，在上方确认条附加 +1d8 伤害！',
      });
    }
  }

  // ---- BARD ----
  if (classId === 'bard') {
    const die = getBardInspirationDie(level);
    const chaMod = abilities?.cha !== undefined ? Math.floor((abilities.cha - 10) / 2) : 3;
    const maxUses = Math.max(1, chaMod);
    resources.push({
      name: `诗人激励 (d${die})`,
      current: maxUses,
      max: maxUses,
      resetOn: level >= 5 ? 'short' : 'long',
      actionCost: 'bonus',
      effectKind: 'bardicInspiration',
      description: `附赠动作赋予盟友一枚 1d${die} 激励骰`,
    });
    if (level >= 3 && subclass === '逸闻学院') {
      featureActions.push({
        id: 'bard-cutting-words',
        name: '语出惊人（反应削弱敌人）',
        actionCost: 'reaction',
        targetDisposition: 'enemy',
        rangeFt: 60,
        resourceNameMatch: '诗人激励',
        resourceCost: 1,
        rollExpr: `1d${die}`,
        rollLabel: '语出惊人 · 扣减敌人检定/攻击值',
        summary: `60 尺内敌人攻击/属性检定/伤害掷骰时，消耗 1 反应 + 1 激励掷 1d${die} 从对方点数中扣除！`,
      });
    }
  }

  // ---- CLERIC ----
  if (classId === 'cleric') {
    if (subclass === '光明领域') {
      const wisMod = abilities?.wis !== undefined ? Math.floor((abilities.wis - 10) / 2) : 3;
      const flareMax = Math.max(1, wisMod);
      resources.push({
        name: '守卫闪光',
        current: flareMax,
        max: flareMax,
        resetOn: 'long',
        actionCost: 'reaction',
        description: '光明领域 1 级特性：长休恢复（感知调整值次）',
      });
      featureActions.push({
        id: 'clr-warding-flare',
        name: '守卫闪光（令敌攻击劣势）',
        actionCost: 'reaction',
        targetDisposition: 'enemy',
        rangeFt: 30,
        resourceNameMatch: '守卫闪光',
        resourceCost: 1,
        summary: '30 尺内敌人攻击你时，消耗 1 反应 + 1 次守卫闪光令对方本次攻击检定具有劣势！',
      });
    }
    if (level >= 2) {
      const cdMax = level >= 18 ? 3 : level >= 6 ? 2 : 1;
      resources.push({
        name: '引导神力',
        current: cdMax,
        max: cdMax,
        resetOn: 'short',
        actionCost: 'action',
        effectKind: 'channelDivinity',
        description: '牧师引导神力（短休恢复）',
      });
      featureActions.push({
        id: 'clr-turn-undead',
        name: '驱散不死生物（30尺范围）',
        actionCost: 'action',
        triggerMode: 'aoe_save',
        targetDisposition: 'enemy',
        aoeRadiusFt: 30,
        resourceNameMatch: '引导神力',
        resourceCost: 1,
        saveAbility: 'wis',
        saveDcBasis: 'spell',
        saveEffect: '失败的不死生物被驱散逃离 1 分钟！',
        summary: '消耗 1 动作 + 1 引导神力：自身 30 尺半径内不死生物须过感知豁免否则被驱散！',
      });
    }
  }

  // ---- DRUID ----
  if (classId === 'druid') {
    if (level >= 2) {
      resources.push({
        name: '荒野形态',
        current: 2,
        max: 2,
        resetOn: 'short',
        actionCost: subclass === '月亮结社' ? 'bonus' : 'action',
        effectKind: 'wildShape',
        description: '变身为野兽形态（短休恢复）',
      });
    }
  }

  // ---- SORCERER ----
  if (classId === 'sorcerer') {
    if (level >= 2) {
      resources.push({
        name: '术法点',
        current: level,
        max: level,
        resetOn: 'long',
        actionCost: 'free',
        effectKind: 'sorceryPoints',
        description: '魔力源泉术法点（等于术士等级，长休恢复）',
      });
    }
  }

  // ---- WIZARD ----
  if (classId === 'wizard') {
    resources.push({
      name: '奥术回想',
      current: 1,
      max: 1,
      resetOn: 'long',
      actionCost: 'free',
      effectKind: 'arcaneRecovery',
      description: '每日一次短休恢复法术位',
    });
  }

  return { resources, featureActions };
}

export const LUCKY_FEAT_RESOURCE: Omit<ClassResource, 'id'> = {
  name: '幸运点 (Lucky)',
  current: 3,
  max: 3,
  resetOn: 'long',
  actionCost: 'free',
  description: '幸运专长：长休恢复 3 点，任意 d20 检定可追加重掷择优',
};

export const LUCKY_FEAT_ACTION: CharacterFeatureAction = {
  id: 'feat-lucky-reroll',
  name: '幸运重掷 (1d20)',
  actionCost: 'free',
  resourceNameMatch: '幸运点',
  resourceCost: 1,
  rollExpr: '1d20',
  rollLabel: '幸运专长 · 额外 d20 重掷',
  summary: '消耗 1 点幸运点：额外投掷一颗 d20 并自选使用哪一个结果！',
};

/**
 * Builds active Racial Resources & Feature Actions (e.g. Dragonborn Breath Weapon 1/short rest).
 */
export function buildRacialFeatureKit(
  race: string,
  level: number,
  dragonAncestry?: string
): {
  resources: Array<Omit<ClassResource, 'id'>>;
  featureActions: CharacterFeatureAction[];
} {
  const resources: Array<Omit<ClassResource, 'id'>> = [];
  const featureActions: CharacterFeatureAction[] = [];
  if (/龙裔|dragonborn/i.test(race || '')) {
    const dice = level >= 16 ? '5d6' : level >= 11 ? '4d6' : level >= 6 ? '3d6' : '2d6';
    const anc = (dragonAncestry || '').trim();
    const breathMeta: {
      dmgType: string;
      saveAbility: 'dex' | 'con';
      saveLabel: string;
      shapeDesc: string;
      rangeFt: number;
      aoeRadiusFt: number;
    } = /寒冷|冰|银|白/.test(anc)
      ? { dmgType: '寒冷', saveAbility: 'con', saveLabel: '体质', shapeDesc: '15尺锥形', rangeFt: 15, aoeRadiusFt: 15 }
      : /闪电|雷电|蓝|青铜/.test(anc)
        ? { dmgType: '闪电', saveAbility: 'dex', saveLabel: '敏捷', shapeDesc: '30×5尺线形', rangeFt: 30, aoeRadiusFt: 30 }
        : /强酸|酸|黑|赤铜/.test(anc)
          ? { dmgType: '强酸', saveAbility: 'dex', saveLabel: '敏捷', shapeDesc: '30×5尺线形', rangeFt: 30, aoeRadiusFt: 30 }
          : /毒素|毒|绿/.test(anc)
            ? { dmgType: '毒素', saveAbility: 'con', saveLabel: '体质', shapeDesc: '15尺锥形', rangeFt: 15, aoeRadiusFt: 15 }
            : { dmgType: '火焰', saveAbility: 'dex', saveLabel: '敏捷', shapeDesc: '15尺锥形', rangeFt: 15, aoeRadiusFt: 15 };

    resources.push({
      name: '龙息 (Breath Weapon)',
      current: 1,
      max: 1,
      resetOn: 'short',
      actionCost: 'action',
      effectKind: 'custom',
      description: `龙裔种族能力（短休恢复）：${breathMeta.shapeDesc}吐息，${breathMeta.saveLabel}豁免 DC = 8+熟练+体质调整值，失败受 ${dice} ${breathMeta.dmgType}伤害（成功减半）。`,
    });
    featureActions.push({
      id: 'race-dragonborn-breath',
      name: `龙息吐息 (${dice} ${breathMeta.dmgType})`,
      actionCost: 'action',
      triggerMode: 'aoe_save',
      targetDisposition: 'enemy',
      rangeFt: breathMeta.rangeFt,
      aoeRadiusFt: breathMeta.aoeRadiusFt,
      resourceNameMatch: '龙息',
      resourceCost: 1,
      rollExpr: dice,
      rollLabel: `龙裔 · ${breathMeta.dmgType}龙息吐息`,
      damageType: breathMeta.dmgType,
      saveAbility: breathMeta.saveAbility,
      saveDcBasis: 'con',
      saveEffect: `失败承受全额${breathMeta.dmgType}伤害，成功减半`,
      summary: `消耗 1 次龙息（短休恢复）：${breathMeta.shapeDesc}吐息，${breathMeta.saveLabel}豁免 DC = 8+PB+体质修正，失败受 ${dice} ${breathMeta.dmgType}伤害（成功减半）。`,
    });
  }
  return { resources, featureActions };
}
