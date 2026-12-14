export type AbilityKey = 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha';
export type ProficiencyLevel = 0 | 1 | 2; // 0: 未熟练, 1: 熟练(+PB), 2: 专精(+2*PB)
export type HitDieSize = 6 | 8 | 10 | 12;

export type SkillKey =
  | 'acrobatics'
  | 'animalHandling'
  | 'arcana'
  | 'athletics'
  | 'deception'
  | 'history'
  | 'insight'
  | 'intimidation'
  | 'investigation'
  | 'medicine'
  | 'nature'
  | 'perception'
  | 'performance'
  | 'persuasion'
  | 'religion'
  | 'sleightOfHand'
  | 'stealth'
  | 'survival';

export type SpellLevel = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

export interface SpellSlotState {
  max: number;
  used: number;
}

export interface ClassResource {
  id: string;
  name: string;
  current: number;
  max: number;
  resetOn: 'short' | 'long';
}

export interface CharacterAttack {
  id: string;
  name: string;
  attackType: 'melee' | 'ranged' | 'spell';
  ability: AbilityKey | 'spell';
  proficient: boolean;
  extraAtkBonus: number;
  damageExpr: string; // e.g. "1d8" or "2d6+1"
  addAbilityToDamage: boolean;
  damageType: string; // e.g. "挥砍", "火焰"
}

export interface DeathSavesState {
  successes: number;
  failures: number;
  stable: boolean;
}

export interface CharacterSheet {
  id: string;
  name: string;
  race: string;
  className: string;
  level: number;
  background: string;
  alignment: string;
  hitDie: HitDieSize;
  hitDice: {
    current: number;
    max: number;
  };
  hp: {
    current: number;
    max: number;
    temp: number;
  };
  ac: number;
  speed: number;
  initBonusOverride: number | null;
  proficiencyBonusOverride: number | null;
  spellcastingAbility: AbilityKey | null;
  abilities: Record<AbilityKey, number>;
  savingThrows: Record<AbilityKey, ProficiencyLevel>;
  skills: Record<SkillKey, ProficiencyLevel>;
  spellSlots: Record<SpellLevel, SpellSlotState>;
  pactSlots: {
    level: number;
    max: number;
    used: number;
  };
  resources: ClassResource[];
  attacks: CharacterAttack[];
  currency: {
    cp: number;
    sp: number;
    ep: number;
    gp: number;
    pp: number;
  };
  deathSaves: DeathSavesState;
  inspiration: boolean;
  concentrating: boolean;
  concentrationSpell: string;
  proficienciesText: string;
  equipment: string;
  featuresAndNotes: string;
  updatedAt: number;
}
