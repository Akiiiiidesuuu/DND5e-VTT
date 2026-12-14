export type HealthTier = 'healthy' | 'injured' | 'bloodied' | 'critical' | 'dead';

export type ConditionTag =
  | '专注'
  | '倒地'
  | '中毒'
  | '隐形'
  | '眩晕'
  | '束缚'
  | '魅惑'
  | '恐慌'
  | '失明'
  | '麻痹'
  | '昏迷'
  | '力竭';

export interface Combatant {
  id: string;
  name: string;
  type: 'pc' | 'npc' | 'monster';
  ownerClientId?: string;
  entityId?: string;
  initiative: number | null;
  initBonus: number;
  hp?: number;
  maxHp?: number;
  tempHp?: number;
  ac?: number;
  healthTier: HealthTier;
  conditions: ConditionTag[];
  isHidden?: boolean;
}

export interface CombatState {
  round: number;
  activeTurnIndex: number;
  combatants: Combatant[];
}
