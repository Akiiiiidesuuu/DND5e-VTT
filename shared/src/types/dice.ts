import type { MemberRole } from './room.js';

export type AdvantageMode = 'normal' | 'advantage' | 'disadvantage';
export type LogKind = 'roll' | 'readAloud' | 'chat' | 'system' | 'handout' | 'concentration';

export interface DiceTermResult {
  sides: number;
  count: number;
  rolls: number[];
  kept: number[];
  dropped: number[];
  sign: 1 | -1;
}

export interface RollResult {
  expression: string;
  advantage: AdvantageMode;
  terms: DiceTermResult[];
  modifier: number;
  total: number;
  isCritSuccess: boolean;
  isCritFail: boolean;
}

export interface LogEntry {
  id: string;
  timestamp: number;
  kind: LogKind;
  visibility: 'public' | 'dm';
  senderName: string;
  senderRole: MemberRole;
  title?: string;
  content?: string;
  roll?: RollResult;
  meta?: {
    isAttack?: boolean;
    attackId?: string;
    isCritDamage?: boolean;
    concentrationDc?: number;
    targetClientId?: string;
    dcTarget?: number;
    dcSuccess?: boolean;
  };
}
