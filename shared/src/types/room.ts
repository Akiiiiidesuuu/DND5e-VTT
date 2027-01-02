import type { BattleMapState } from './map.js';
import type { CharacterSheet, DeathSavesState, InventoryItem } from './character.js';
import type { CombatState, CoverLevel, CustomBuff, FactionType } from './combat.js';
import type { LogEntry } from './dice.js';
import type { ModulePackage } from './module.js';

export type MemberRole = 'DM' | 'PL';

export interface RoomHouseRules {
  /** Whether vivid creature-type combat narrative flavor lines appear in adventure log */
  narrativeLogEnabled: boolean;
  /** True = BG3 / 5e 2024 Bonus Action self-potion; False = 2014 PHB Standard Action */
  potionBonusAction: boolean;
  /** False = strict 5e PHB (3 death save successes stabilize at 0 HP); True = immediately heal 1 HP & wake */
  deathSaveThreeSuccessHeal: boolean;
  /** True = allow all PLs to freely DIY-edit core stats on their Character Sheet */
  allowAllPlDiy: boolean;
  /** Individual clientIds authorized by DM to freely DIY-edit core stats */
  plDiyAllowedClientIds: string[];
  /** False = strict 5e DMG p.200 (spell must be on class spell list); True = any class can read spell scrolls */
  anyClassCanUseScrolls?: boolean;
  /** False = strict 5e PHB (Medicine DC 10 / Kit stabilizes at 0 HP); True = BG3-style Help Up (1 Action wakes 0 HP ally at 1 HP) */
  bg3HelpUpEnabled?: boolean;
  /** V26 Tier-3: DMG p.251 optional Flanking rule (two opposite-side melee allies grant melee Advantage) */
  flankingAdvantage?: boolean;
  /** V28: PHB p.176 Variant Encumbrance (>5×STR -10ft speed, >10×STR -20ft & STR/DEX/CON disadv) */
  encumbranceSpeedPenalty?: boolean;
  /** V28: PHB p.198 Underwater Combat (non-piercing melee disadv unless swim speed, Fire resistance) */
  underwaterCombat?: boolean;
}

export const DEFAULT_ROOM_HOUSE_RULES: RoomHouseRules = {
  narrativeLogEnabled: true,
  potionBonusAction: true,
  deathSaveThreeSuccessHeal: false,
  allowAllPlDiy: false,
  plDiyAllowedClientIds: [],
  anyClassCanUseScrolls: false,
  bg3HelpUpEnabled: false,
  flankingAdvantage: false,
  encumbranceSpeedPenalty: false,
  underwaterCombat: false,
};

export interface CharacterSummary {
  name: string;
  race?: string;
  className: string;
  level: number;
  hp: number;
  maxHp: number;
  tempHp: number;
  ac: number;
  tempAcBonus?: number;
  speed?: number;
  /** Variant Encumbrance speed penalty in feet (synced to server turn movement when enabled) */
  encumbranceSpeedPenaltyFt?: number;
  initBonus: number;
  passivePerception?: number;
  /** V26 Tier-3: Passive Investigation (10 + Investigation bonus) */
  passiveInvestigation?: number;
  /** V26 Tier-3: Passive Insight (10 + Insight bonus) */
  passiveInsight?: number;
  exhaustion?: number;
  cover?: CoverLevel;
  relentlessEnduranceUsed?: boolean;
  concentrating?: boolean;
  concentrationSpell?: string;
  conditions?: string[];
  hasEvasion?: boolean;
  meleeReachFt?: number;
  resistances?: string[];
  immunities?: string[];
  vulnerabilities?: string[];
  deathSaves?: DeathSavesState;
  wildShapeName?: string;
  wildShapeHp?: number;
  wildShapeMaxHp?: number;
  customBuffs?: CustomBuff[];
}

export interface RoomMember {
  clientId: string;
  socketId: string;
  nickname: string;
  role: MemberRole;
  online: boolean;
  /** Number of level-ups granted by DM to this PL (default 0; PL consumes 1 per level-up) */
  levelUpQuota?: number;
  characterSummary?: CharacterSummary;
  /** Full CharacterSheet synced for DM inspection ONLY (strictly stripped from PL views!) */
  characterSheet?: CharacterSheet;
}

export interface PublishedHandout {
  id: string;
  title: string;
  content: string;
  imageUrl?: string;
  pushedAt: number;
}

export interface GameClockState {
  /** Total elapsed in-game minutes since Day 1 08:00 (default 480 = Day 1 08:00) */
  totalMinutes: number;
  /** In-game totalMinutes when party last took a Long Rest (5e 24h cooldown check) */
  lastLongRestMinute?: number;
}

export type AmbientAudioPresetId = 'none' | 'tavern' | 'dungeon' | 'rain' | 'battle' | 'forest';

export interface AmbientAudioState {
  presetId: AmbientAudioPresetId;
  playing: boolean;
  volume: number;
}

export interface GroupCheckState {
  id: string;
  title: string;
  checkKind: 'skill' | 'save' | 'ability';
  skillKey?: string;
  abilityKey?: string;
  dc: number;
  hideDc?: boolean;
  createdAt: number;
  createdBy: string;
  targetClientIds: string[];
  results: Record<
    string,
    {
      clientId: string;
      name: string;
      total: number;
      passed: boolean;
    }
  >;
  resolved?: boolean;
  groupPassed?: boolean;
}

/** V27: Loot Chest / Merchant Shop item */
export interface RoomContainerItem {
  id: string;
  name: string;
  kind: InventoryItem['kind'];
  quantity: number;
  priceGp: number;
  weight?: number;
  description?: string;
  srdItemId?: string;
  acBonus?: number;
  damageExpr?: string;
  damageType?: string;
  spellId?: string;
  spellLevel?: number;
}

export interface RoomContainer {
  id: string;
  kind: 'shop' | 'chest';
  title: string;
  description?: string;
  openToPlayers: boolean;
  items: RoomContainerItem[];
  createdAt: number;
}

/** V27: Shared Party Quest Journal entry */
export interface QuestEntry {
  id: string;
  title: string;
  kind: 'main' | 'side';
  status: 'active' | 'completed' | 'failed';
  summary: string;
  updatedAt: number;
}

/** V27: Shared Known NPC Attitude Directory entry */
export interface KnownNpcEntry {
  id: string;
  name: string;
  roleTitle?: string;
  faction: FactionType;
  factionGroup?: string;
  notes?: string;
  avatarUrl?: string;
  /** Only revealed NPCs are visible to PLs */
  revealed: boolean;
}

/** V27: Live Session MVP & Combat Recap Statistics */
export interface ActorRecapStats {
  name: string;
  isPc: boolean;
  damageDealt: number;
  damageTaken: number;
  healingDone: number;
  kills: number;
  nat20s: number;
  nat1s: number;
}

export interface SessionRecapStats {
  startedAt: number;
  byActor: Record<string, ActorRecapStats>;
  highlights: Array<{ timestamp: number; text: string; dmOnly?: boolean }>;
}

export interface RoomSecurityView {
  dmLocked: boolean;
  hasRoomPasscode: boolean;
  hasDmPasscode: boolean;
  /** Visible to DM only; stripped from PL views */
  roomPasscode?: string;
  /** Visible to DM only; stripped from PL views */
  dmPasscode?: string;
}

export interface ServerRoomState {
  roomCode: string;
  createdAt: number;
  lastActiveAt?: number;
  /** Primary DM creator clientId; prevents unauthorized DM spoofing */
  dmClientId?: string;
  /** Server-only opaque session tokens keyed by clientId (NEVER sent in room broadcasts!) */
  memberTokens?: Record<string, string>;
  /** Optional passcode required for new members to join the room */
  roomPasscode?: string;
  /** Optional passcode allowing a second user to join as co-DM */
  dmPasscode?: string;
  members: Record<string, RoomMember>;
  battleMap: BattleMapState;
  combat: CombatState;
  logs: LogEntry[];
  publishedHandouts: PublishedHandout[];
  houseRules: RoomHouseRules;
  /** V26 Tier-3: Shared in-game clock & timed torch/buff tracker */
  gameClock?: GameClockState;
  /** V26 Tier-3: Shared ambient audio soundscape preset */
  ambientAudio?: AmbientAudioState;
  /** V26 Tier-3: Active party group check */
  activeGroupCheck?: GroupCheckState | null;
  /** V27: Merchant Shops & Loot Chests */
  containers?: RoomContainer[];
  /** V27: Shared Party Quest Journal */
  quests?: QuestEntry[];
  /** V27: Known NPC Directory & Attitude Tracker */
  knownNpcs?: KnownNpcEntry[];
  /** V27: Session Recap & MVP Statistics */
  sessionStats?: SessionRecapStats;
  // Protected DM-only data
  module: ModulePackage | null;
  activeSceneId: string | null;
  /** Per-map persisted tactical layers (Fog of War, walls, traps, terrain, drawings, lighting, non-PC tokens) */
  mapStatesById?: Record<string, BattleMapState>;
}

export interface ClientRoomState {
  roomCode: string;
  createdAt: number;
  security?: RoomSecurityView;
  members: RoomMember[];
  battleMap: BattleMapState;
  combat: CombatState;
  logs: LogEntry[];
  publishedHandouts: PublishedHandout[];
  houseRules: RoomHouseRules;
  gameClock?: GameClockState;
  ambientAudio?: AmbientAudioState;
  activeGroupCheck?: GroupCheckState | null;
  containers?: RoomContainer[];
  quests?: QuestEntry[];
  knownNpcs?: KnownNpcEntry[];
  sessionStats?: SessionRecapStats;
  // Present ONLY for DM clients; undefined for PL clients
  module?: ModulePackage | null;
  activeSceneId?: string | null;
}

export interface SavedMemberSnapshot {
  clientId: string;
  nickname: string;
  role: MemberRole;
  levelUpQuota?: number;
  characterSummary?: CharacterSummary;
  characterSheet?: CharacterSheet;
}

export interface RoomSnapshotExport {
  version: 1 | 2;
  exportedAt: number;
  battleMap: BattleMapState;
  combat: CombatState;
  logs: LogEntry[];
  publishedHandouts: PublishedHandout[];
  houseRules?: RoomHouseRules;
  gameClock?: GameClockState;
  ambientAudio?: AmbientAudioState;
  containers?: RoomContainer[];
  quests?: QuestEntry[];
  knownNpcs?: KnownNpcEntry[];
  sessionStats?: SessionRecapStats;
  module: ModulePackage | null;
  activeSceneId: string | null;
  mapStatesById?: Record<string, BattleMapState>;
  /** V2+: Full archived member character sheets & summaries for complete campaign disaster recovery */
  savedMembers?: SavedMemberSnapshot[];
}

export interface ConcentrationPromptPayload {
  targetClientId?: string;
  combatantId?: string;
  characterName: string;
  damage: number;
  dc: number;
}
