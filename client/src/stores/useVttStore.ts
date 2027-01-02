import { create } from 'zustand';
import {
  ABILITY_LIST,
  buildClassFeatureKit,
  buildRacialFeatureKit,
  calcAbilityMod,
  calcProficiencyBonus,
  computeEncumbrancePenalty5e,
  computeEquipmentDerivedStats5e,
  createDefaultCharacter,
  createDefaultTurnEconomy,
  createStarterInventory,
  DEFAULT_ROOM_HOUSE_RULES,
  evaluateActionRange5e,
  evaluateAttunementChange5e,
  formatSigned,
  getBarbarianRageDamageBonus,
  getBardInspirationDie,
  getCharacterFeatsAndInvocations5e,
  getCharacterInitBonus5e,
  getCharacterMeleeReachFt,
  getCharacterSkillBonus5e,
  getDragonbornBreathDice5e,
  getDragonbornElement5e,
  getExtraAttackCountForClassLevel,
  getMonkUnarmedDamageExpr,
  getMulticlassExtraAttackCount5e,
  getSuperiorityDie,
  hasEvasion5e,
  hasReliableTalent5e,
  INCAPACITATING_CONDITIONS,
  inferAttackRangeFt,
  inferCharacterDamageTraits,
  isCombatantDead,
  isCombatantHostileToParty,
  isCombatantIncapacitated,
  SAMPLE_GOBLIN_MODULE,
  sanitizeCharacterSheet5e,
  sanitizeModulePackage5e,
  validateAndApplyEquipHands5e,
  validateTargetDisposition5e,
  type AbilityKey,
  type ActionCostType,
  type AdvantageMode,
  type AmbientAudioState,
  type AoeShape5e,
  type AoeTemplateGeometry,
  type BattleMapState,
  type CharacterFeatureAction,
  type CharacterSheet,
  type CheckRequestPayload,
  type ClassResource,
  type ClientRoomState,
  type CombatState,
  type ConcentrationPromptPayload,
  type ConditionTag,
  type CustomBuff,
  type GameClockState,
  type GroupCheckState,
  type InventoryItem,
  type KnownNpcEntry,
  type LogEntry,
  type MapPingPayload,
  type MapToken,
  type MemberRole,
  type ModulePackage,
  type NeutralProvocationPrompt,
  type OpportunityAttackWindow,
  type ParsedRange,
  type PublishedHandout,
  type QuestEntry,
  type RoomSecurityView,
  type ReactionSpellWindow,
  type RoomContainer,
  type RoomContainerItem,
  type RoomHouseRules,
  type RoomMember,
  type SessionRecapStats,
  type SpellLevel,
  type TargetDisposition5e,
  type TrapTriggerPrompt,
  type TurnEconomy,
  type WildShapeFormState,
} from '@dnd-vtt/shared';
import { getSocket } from './socket';
import { sfxAudioEngine } from '../utils/sfxAudioEngine';

const LS_CLIENT_ID = 'dnd5e_vtt_client_id';
const LS_PROFILE = 'dnd5e_vtt_profile';
const LS_CHARACTER = 'dnd5e_vtt_character_v1';
const LS_CHARACTER_BUILT = 'dnd5e_vtt_character_built_v1';
const LS_DM_MODULE = 'dnd5e_vtt_dm_module_v1';
const LS_ROOM_TOKENS = 'dnd5e_vtt_room_tokens_v1';

interface StoredRoomAuth {
  sessionToken: string;
  role: MemberRole;
}

export function getStoredRoomAuth(roomCode: string): StoredRoomAuth | null {
  try {
    const raw = localStorage.getItem(LS_ROOM_TOKENS);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, StoredRoomAuth>;
    return map[roomCode.trim().toUpperCase()] || null;
  } catch {
    return null;
  }
}

function saveStoredRoomAuth(roomCode: string, token: string, role: MemberRole): void {
  try {
    const raw = localStorage.getItem(LS_ROOM_TOKENS);
    const map = raw ? (JSON.parse(raw) as Record<string, StoredRoomAuth>) : {};
    map[roomCode.trim().toUpperCase()] = { sessionToken: token, role };
    const entries = Object.entries(map).slice(-20);
    localStorage.setItem(LS_ROOM_TOKENS, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // ignore quota errors
  }
}

let lastQuotaWarnAt = 0;

function markLocalSaveStatus(status: 'saved' | 'saving' | 'error'): void {
  try {
    useVttStore.setState(
      status === 'saved'
        ? { saveStatus: 'saved', lastSavedAt: Date.now() }
        : { saveStatus: status }
    );
  } catch {
    // store not initialized yet
  }
}

function safeSaveLocalStorage(
  key: string,
  value: string,
  opts?: { critical?: boolean; label?: string }
): boolean {
  const warnQuota = () => {
    markLocalSaveStatus('error');
    const now = Date.now();
    if (now - lastQuotaWarnAt > 20_000) {
      lastQuotaWarnAt = now;
      try {
        useVttStore
          .getState()
          .pushToast(
            `⚠️ 浏览器本地存储空间（5MB）不足，${opts?.label || '本地存档'}未能写入，请及时点击「导出 JSON」备份！`,
            'error'
          );
      } catch {
        // store not initialized yet
      }
    }
  };
  try {
    localStorage.setItem(key, value);
    markLocalSaveStatus('saved');
    return true;
  } catch {
    // If saving critical data (e.g. Character Sheet), evict non-critical DM module cache and retry once!
    if (opts?.critical && key !== LS_DM_MODULE) {
      try {
        localStorage.removeItem(LS_DM_MODULE);
        localStorage.setItem(key, value);
        markLocalSaveStatus('saved');
        return true;
      } catch {
        warnQuota();
        return false;
      }
    }
    warnQuota();
    return false;
  }
}

let pendingCharSaveTimer: ReturnType<typeof setTimeout> | null = null;
let pendingCharToPersist: CharacterSheet | null = null;
let beforeUnloadBound = false;

export function flushPendingCharacterSave(): void {
  if (pendingCharSaveTimer) {
    clearTimeout(pendingCharSaveTimer);
    pendingCharSaveTimer = null;
  }
  if (pendingCharToPersist) {
    const toWrite = pendingCharToPersist;
    pendingCharToPersist = null;
    safeSaveLocalStorage(LS_CHARACTER, JSON.stringify(toWrite), {
      critical: true,
      label: '角色卡',
    });
  }
}

function scheduleDebouncedCharacterPersist(sheet: CharacterSheet): void {
  pendingCharToPersist = sheet;
  markLocalSaveStatus('saving');
  if (!beforeUnloadBound && typeof window !== 'undefined') {
    beforeUnloadBound = true;
    window.addEventListener('beforeunload', flushPendingCharacterSave);
  }
  if (pendingCharSaveTimer) clearTimeout(pendingCharSaveTimer);
  pendingCharSaveTimer = setTimeout(() => {
    pendingCharSaveTimer = null;
    const latest = pendingCharToPersist;
    pendingCharToPersist = null;
    if (latest) {
      safeSaveLocalStorage(LS_CHARACTER, JSON.stringify(latest), {
        critical: true,
        label: '角色卡',
      });
      try {
        useVttStore.getState().syncCharacterSummary();
      } catch {
        // ignore
      }
    }
  }, 300);
}

let hasNotifiedModuleStrip = false;

/** Strips large base64 data:image strings (maps, avatars, AND handouts) before caching DM module into 5MB localStorage */
function serializeLightweightModule(mod: ModulePackage): { json: string; strippedCount: number } {
  let strippedCount = 0;
  const light: ModulePackage = {
    ...mod,
    maps: (mod.maps || []).map((m) => {
      if (m.imageUrl && m.imageUrl.length > 50_000) {
        strippedCount += 1;
        return { ...m, imageUrl: '' };
      }
      return m;
    }),
    entities: (mod.entities || []).map((e) => {
      if (e.avatar && e.avatar.length > 20_000) {
        strippedCount += 1;
        return { ...e, avatar: '' };
      }
      return e;
    }),
    scenes: (mod.scenes || []).map((sc) => ({
      ...sc,
      handouts: (sc.handouts || []).map((ho) => {
        if (ho.imageUrl && ho.imageUrl.length > 30_000) {
          strippedCount += 1;
          return { ...ho, imageUrl: undefined };
        }
        return ho;
      }),
    })),
  };
  return { json: JSON.stringify(light), strippedCount };
}

function loadCharacterBuiltFlag(): boolean {
  try {
    if (localStorage.getItem(LS_CHARACTER_BUILT) === '1') return true;
    // Backwards-compatibility: returning players who already saved a character stay unlocked
    if (localStorage.getItem(LS_CHARACTER)) return true;
  } catch {
    // ignore
  }
  return false;
}

function getOrCreateClientId(): string {
  try {
    const existing = localStorage.getItem(LS_CLIENT_ID);
    if (existing) return existing;
    const id = `cli-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    localStorage.setItem(LS_CLIENT_ID, id);
    return id;
  } catch {
    return `cli-${Math.random().toString(36).slice(2, 10)}`;
  }
}

function loadSavedProfile(): { nickname: string; role: MemberRole } {
  try {
    const raw = localStorage.getItem(LS_PROFILE);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        nickname: typeof parsed.nickname === 'string' ? parsed.nickname : '',
        role: parsed.role === 'DM' ? 'DM' : 'PL',
      };
    }
  } catch {
    // ignore
  }
  return { nickname: '', role: 'PL' };
}

function loadSavedCharacter(): CharacterSheet {
  const base = createDefaultCharacter();
  try {
    const raw = localStorage.getItem(LS_CHARACTER);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CharacterSheet>;
      if (parsed && typeof parsed === 'object' && (parsed.abilities || parsed.hp || parsed.name)) {
        const clean = sanitizeCharacterSheet5e(parsed, parsed.name || base.name);
        if (!Array.isArray(parsed.inventory)) {
          clean.inventory = createStarterInventory();
        }
        return clean;
      }
    }
  } catch {
    // ignore
  }
  return {
    ...base,
    exhaustion: 0,
    inventory: createStarterInventory(),
  };
}

export function loadSavedDmModule(): ModulePackage | null {
  try {
    const raw = localStorage.getItem(LS_DM_MODULE);
    if (raw) {
      return sanitizeModulePackage5e(JSON.parse(raw));
    }
  } catch {
    // ignore
  }
  return null;
}

export interface ToastItem {
  id: string;
  message: string;
  tone: 'info' | 'warn' | 'error' | 'gold';
}

export type CenterTab = 'map' | 'character' | 'dm';

export interface SaveBatchTargetClient {
  combatantId: string;
  name: string;
  type: 'pc' | 'npc' | 'monster';
  status: 'pending' | 'passed' | 'failed';
  rollTotal?: number;
  autoFailReason?: string;
  legendaryUsed?: boolean;
  magicResistanceAdv?: boolean;
}

export interface ActiveSaveBatch {
  id: string;
  sourceName: string;
  effectName: string;
  saveAbility: AbilityKey;
  saveDc: number;
  damageExpr?: string;
  damageType?: string;
  saveHalfOnSuccess: boolean;
  applyConditionOnFail?: ConditionTag;
  contestedKind?: 'grapple' | 'shove';
  resolved: boolean;
  targets: SaveBatchTargetClient[];
}

export interface PendingHitAttack {
  id: string;
  actorKind: 'pc' | 'monster';
  actorId?: string;
  actorName: string;
  attackId: string;
  attackName: string;
  targetId?: string;
  targetName?: string;
  /** 'hit' | 'miss' | 'untargeted' */
  outcome: 'hit' | 'miss' | 'untargeted';
  rollTotal: number;
  /** Real attack roll bonus (used for accurate Lucky feat rerolls!) */
  attackBonus?: number;
  isCrit: boolean;
  isAutoCrit?: boolean;
  damageExpr: string;
  damageType: string;
  /** Secondary elemental/poison damage rolled alongside primary attack with independent resistance check */
  bonusDamageExpr?: string;
  bonusDamageType?: string;
  lifesteal?: 'all' | 'bonus';
  reduceMaxHpOnFail?: boolean;
  forcedMoveFt?: number;
  isWeaponAttack?: boolean;
  isMelee?: boolean;
  saveAbility?: AbilityKey;
  saveDc?: number;
  saveHalfOnSuccess?: boolean;
  applyConditionOnFail?: ConditionTag;
  /** Condition automatically applied on hit without a saving throw (e.g. Mimic adhesive, Giant Constrictor) */
  autoApplyConditionOnHit?: ConditionTag;
  /** Secondary on-hit save extra damage (e.g. Giant Spider / Assassin CON save for poison) */
  extraSaveDamageExpr?: string;
  extraSaveDamageType?: string;
  /** Extra dice added by hit riders matching weapon damage type (Sneak Attack / Hunter's Mark / Maneuver) */
  riderLabel?: string;
  riderExtraDice?: string;
  /** Extra damage riders with their OWN independent 5e damage type (e.g. Divine Smite 光耀, Hex 暗蚀) */
  typedRiders?: Array<{ label: string; diceExpr: string; damageType: string }>;
  riderSaveAbility?: AbilityKey;
  riderSaveDc?: number;
  riderFailCondition?: ConditionTag;
  /** 5e PHB p.73: Only ONE Battle Master maneuver may be used per attack (including Precision Attack!) */
  maneuverUsed?: boolean;
  maneuverName?: string;
  /** 5e PHB p.72: Great Weapon Fighting — reroll 1 or 2 once on two-handed melee damage dice */
  gwfEligible?: boolean;
}

export interface ActiveStrikeQueue {
  id: string;
  kind:
    | 'monk_flurry'
    | 'monk_martial'
    | 'frenzy'
    | 'riposte'
    | 'eldritch_blast'
    | 'scorching_ray'
    | 'spell_beam'
    | 'magic_missile';
  label: string;
  remaining: number;
  total: number;
  isAutoHit?: boolean;
  attackBonus: number;
  damageExpr: string;
  damageType: string;
  range: ParsedRange;
  isMelee: boolean;
  isWeaponAttack: boolean;
  isUnarmed?: boolean;
  autoAttachRider?: { label: string; extraDice: string };
}

export interface ActiveCombatBuffs {
  recklessAttackTurn: boolean;
  sacredWeaponActive: boolean;
  vowOfEnmityTargetId: string | null;
  markedTarget: {
    targetId: string;
    targetName: string;
    kind: 'hex' | 'hunters_mark';
    extraDice: string;
    damageType: string;
  } | null;
}

export interface DmBuffTarget {
  combatantId?: string;
  targetClientId?: string;
  name: string;
}

export interface PendingTeleportDraft {
  sourceSpellName: string;
  maxDistanceFt: number;
  tokenId: string;
  combatantId?: string;
  refundSlotLevel?: number;
  refundIsPact?: boolean;
  refundScrollItemId?: string;
  refundActionCost?: 'bonus' | 'action';
}

export interface PendingShieldAlert {
  targetCombatantId: string;
  targetName: string;
  attackRollTotal: number;
  targetAcBefore: number;
  willDeflect: boolean;
  createdAt: number;
}

export interface AoePlacementDraft {
  id: string;
  label: string;
  shape: AoeShape5e;
  sizeFt: number;
  widthFt?: number;
  castRangeFt: number;
  originMode: 'self' | 'point';
  actorCombatantId?: string;
  actorName: string;
  excludeCaster?: boolean;
  dispositionFilter?: TargetDisposition5e;
  maxTargets?: number;
  onConfirm: (targetCombatantIds: string[], aoeGeometry?: AoeTemplateGeometry) => void;
}

interface VttStore {
  clientId: string;
  connected: boolean;
  reconnectingAttempt: number;
  reconnectFailed: boolean;
  nickname: string;
  role: MemberRole;
  roomCode: string | null;
  members: RoomMember[];
  battleMap: BattleMapState | null;
  combat: CombatState;
  logs: LogEntry[];
  publishedHandouts: PublishedHandout[];
  houseRules: RoomHouseRules;
  gameClock: GameClockState;
  ambientAudio: AmbientAudioState;
  activeGroupCheck: GroupCheckState | null;
  containers: RoomContainer[];
  quests: QuestEntry[];
  knownNpcs: KnownNpcEntry[];
  sessionStats: SessionRecapStats;
  neutralProvocations: NeutralProvocationPrompt[];
  trapPrompts: TrapTriggerPrompt[];
  dmToolboxOpen: boolean;
  partyHubOpen: boolean;
  localAudioMuted: boolean;
  localSfxMuted: boolean;
  module: ModulePackage | null;
  activeSceneId: string | null;

  // UI state
  activeTab: CenterTab;
  characterDrawerOpen: boolean;
  handoutHistoryOpen: boolean;
  activeHandout: PublishedHandout | null;
  concentrationPrompt: ConcentrationPromptPayload | null;
  concentrationPrompts: ConcentrationPromptPayload[];
  confirmDialog: {
    mode: 'confirm' | 'prompt';
    title: string;
    message: string;
    confirmLabel?: string;
    cancelLabel?: string;
    tone?: 'danger' | 'gold';
    defaultValue?: string;
    placeholder?: string;
    onResolve: (confirmed: boolean, value?: string) => void;
  } | null;
  pendingCheckRequests: CheckRequestPayload[];
  requestCheckModalOpen: boolean;
  bestiaryModalOpen: boolean;
  dmOverrideTargetId: string | null;
  dmBuffTarget: DmBuffTarget | null;
  pendingTeleport: PendingTeleportDraft | null;
  pendingShieldAlert: PendingShieldAlert | null;
  roomSettingsOpen: boolean;
  reactionWindow: ReactionSpellWindow | null;
  absorbElementsCharge: { damageType: string; extraDice: string } | null;
  deathSaveRolledThisTurn: boolean;
  sneakAttackUsedThisTurn: boolean;
  colossusSlayerUsedThisTurn: boolean;
  /** V23: True after attacking with a Light melee weapon this turn -> unlocks Two-Weapon Fighting off-hand Bonus Action */
  usedLightMainhandAttackThisTurn: boolean;
  wildShapeModalOpen: boolean;
  inspectedMonsterId: string | null;
  inspectedPlayerClientId: string | null;
  selectedTargetId: string | null;
  selectedTargetIds: string[];
  activeSaveBatch: ActiveSaveBatch | null;
  pendingHitAttack: PendingHitAttack | null;
  activeStrikeQueue: ActiveStrikeQueue | null;
  activeCombatBuffs: ActiveCombatBuffs;
  aoePlacement: AoePlacementDraft | null;
  oaWindow: OpportunityAttackWindow | null;
  dmMoveMode: 'rules' | 'free';
  attackedThisTurn: boolean;
  bardicInspirationDie: number | null;
  bardicInspirationArmed: boolean;
  turnBannerText: string | null;
  mapPings: MapPingPayload[];
  defaultAdvantage: AdvantageMode;
  inspirationArmed: boolean;
  critAttackIds: Record<string, boolean>;
  extraAttacksRemaining: number;
  characterBuilt: boolean;
  setCharacterBuilt: (built: boolean) => void;
  saveStatus: 'saved' | 'saving' | 'error';
  lastSavedAt: number | null;
  toasts: ToastItem[];

  // Local 5e Character Sheet
  character: CharacterSheet;

  // Actions
  initSocketListeners: () => void;
  setActiveTab: (tab: CenterTab) => void;
  setCharacterDrawerOpen: (open: boolean) => void;
  setHandoutHistoryOpen: (open: boolean) => void;
  setActiveHandout: (h: PublishedHandout | null) => void;
  setConcentrationPrompt: (p: ConcentrationPromptPayload | null) => void;
  setColossusSlayerUsedThisTurn: (used: boolean) => void;
  requestConfirm: (opts: {
    title: string;
    message: string;
    confirmLabel?: string;
    cancelLabel?: string;
    tone?: 'danger' | 'gold';
  }) => Promise<boolean>;
  requestPrompt: (opts: {
    title: string;
    message: string;
    defaultValue?: string;
    placeholder?: string;
    confirmLabel?: string;
  }) => Promise<string | null>;
  closeConfirmDialog: (confirmed: boolean, value?: string) => void;
  dismissCheckRequest: (id: string) => void;
  setRequestCheckModalOpen: (open: boolean) => void;
  setBestiaryModalOpen: (open: boolean) => void;
  setDmOverrideTargetId: (id: string | null) => void;
  setDmBuffTarget: (target: DmBuffTarget | null) => void;
  setPendingTeleport: (tp: PendingTeleportDraft | null) => void;
  cancelPendingTeleport: () => void;
  setPendingShieldAlert: (alert: PendingShieldAlert | null) => void;
  setRoomSettingsOpen: (open: boolean) => void;
  setDmToolboxOpen: (open: boolean) => void;
  setPartyHubOpen: (open: boolean) => void;
  setLocalAudioMuted: (muted: boolean) => void;
  setLocalSfxMuted: (muted: boolean) => void;
  dismissNeutralProvocation: (id: string) => void;
  dismissTrapPrompt: (id: string) => void;
  setReactionWindow: (win: ReactionSpellWindow | null) => void;
  setAbsorbElementsCharge: (c: { damageType: string; extraDice: string } | null) => void;
  setDeathSaveRolledThisTurn: (rolled: boolean) => void;
  setSneakAttackUsedThisTurn: (used: boolean) => void;
  setUsedLightMainhandAttackThisTurn: (used: boolean) => void;
  toggleWeaponGrip: (attackIdOrItemId: string) => void;
  toggleFinesseAbility: (attackIdOrItemId: string) => void;
  setWildShapeModalOpen: (open: boolean) => void;
  revertWildShape: () => void;
  canPlFreeEdit: () => boolean;
  updateHouseRules: (patch: Partial<RoomHouseRules>) => void;
  addInventoryItem: (item: Omit<InventoryItem, 'id'>) => void;
  removeInventoryItem: (itemId: string) => void;
  toggleEquipItem: (itemId: string) => void;
  toggleAttuneItem: (itemId: string) => void;
  consumeInventoryItem: (itemId: string) => void;
  setCharacterExhaustion: (level: number) => void;
  setInspectedMonsterId: (id: string | null) => void;
  setInspectedPlayerClientId: (clientId: string | null) => void;
  setSelectedTargetId: (id: string | null) => void;
  toggleSelectedTarget: (id: string, multi?: boolean) => void;
  clearSelectedTargets: () => void;
  setActiveSaveBatch: (batch: ActiveSaveBatch | null) => void;
  setPendingHitAttack: (pending: PendingHitAttack | null) => void;
  setActiveStrikeQueue: (q: ActiveStrikeQueue | null) => void;
  setActiveCombatBuffs: (patch: Partial<ActiveCombatBuffs>) => void;
  setAoePlacement: (draft: AoePlacementDraft | null) => void;
  setOaWindow: (win: OpportunityAttackWindow | null) => void;
  setDmMoveMode: (mode: 'rules' | 'free') => void;
  setBardicInspirationArmed: (armed: boolean) => void;
  standUpFromProne: () => void;
  setTurnBannerText: (text: string | null) => void;
  setDefaultAdvantage: (mode: AdvantageMode) => void;
  spendTurnEconomy: (
    combatantId: string | undefined,
    kind: 'action' | 'bonus' | 'reaction' | 'movement' | 'reset',
    delta?: number,
    opts?: { isDash?: boolean }
  ) => void;
  findMyPcCombatantId: () => string | undefined;
  isMyPcActiveTurn: () => boolean;
  canAffordMyAction: (cost?: ActionCostType, opts?: { isWeaponAttack?: boolean }) => boolean;
  tryConsumeMyAction: (cost?: ActionCostType, opts?: { isWeaponAttack?: boolean }) => boolean;
  triggerClassResource: (
    res: ClassResource,
    opts?: { amount?: number; curePoison?: boolean }
  ) => Promise<void>;
  canAffordFeatureAction: (act: CharacterFeatureAction) => { ok: boolean; reason?: string };
  triggerFeatureAction: (act: CharacterFeatureAction) => Promise<void>;
  syncClassFeatureKit: () => void;
  setInspirationArmed: (armed: boolean) => void;
  setCritAttack: (attackId: string, isCrit: boolean) => void;
  pushToast: (message: string, tone?: ToastItem['tone']) => void;
  dismissToast: (id: string) => void;

  createRoom: (
    nickname: string,
    role: MemberRole,
    opts?: { roomPasscode?: string; dmPasscode?: string }
  ) => Promise<{ ok: boolean; error?: string }>;
  joinRoom: (
    roomCode: string,
    nickname: string,
    role: MemberRole,
    opts?: { roomPasscode?: string; dmPasscode?: string }
  ) => Promise<{ ok: boolean; error?: string; needRoomPasscode?: boolean; needDmPasscode?: boolean }>;
  startDemoSession: () => Promise<{ ok: boolean; error?: string }>;
  roomSecurity: RoomSecurityView | null;
  lastPasscodes: { roomPasscode?: string; dmPasscode?: string };
  updateRoomSecurity: (patch: { dmLocked?: boolean; roomPasscode?: string; dmPasscode?: string }) => Promise<boolean>;
  leaveRoom: (opts?: { silent?: boolean }) => void;
  retryConnection: () => void;
  optimisticMoveToken: (tokenId: string, x: number, y: number) => void;

  updateCharacter: (updater: (prev: CharacterSheet) => CharacterSheet) => void;
  replaceCharacter: (next: CharacterSheet) => void;
  syncCharacterSummary: () => void;
  lastPreLevelUpSnapshot: CharacterSheet | null;
  savePreLevelUpSnapshot: (sheet: CharacterSheet) => void;
  undoLastLevelUp: () => Promise<void>;
  rollDice: (opts: {
    expression: string;
    label?: string;
    advantage?: AdvantageMode;
    isSecret?: boolean;
    isPrivate?: boolean;
    senderOverride?: string;
    meta?: LogEntry['meta'];
    consumeInspiration?: boolean;
  }) => Promise<LogEntry | null>;
}

let listenersBound = false;
const initialProfile = loadSavedProfile();

export const useVttStore = create<VttStore>((set, get) => ({
  clientId: getOrCreateClientId(),
  connected: false,
  reconnectingAttempt: 0,
  reconnectFailed: false,
  nickname: initialProfile.nickname,
  role: initialProfile.role,
  roomCode: null,
  roomSecurity: null,
  lastPasscodes: {},
  members: [],
  battleMap: null,
  combat: { round: 1, activeTurnIndex: -1, combatants: [] },
  logs: [],
  publishedHandouts: [],
  houseRules: { ...DEFAULT_ROOM_HOUSE_RULES },
  gameClock: { totalMinutes: 480 },
  ambientAudio: { presetId: 'none', playing: false, volume: 0.35 },
  activeGroupCheck: null,
  containers: [],
  quests: [],
  knownNpcs: [],
  sessionStats: { startedAt: Date.now(), byActor: {}, highlights: [] },
  neutralProvocations: [],
  trapPrompts: [],
  dmToolboxOpen: false,
  partyHubOpen: false,
  localAudioMuted: false,
  localSfxMuted: (() => {
    try {
      const m = localStorage.getItem('dnd5e_vtt_sfx_muted') === '1';
      sfxAudioEngine.setMuted(m);
      return m;
    } catch {
      return false;
    }
  })(),
  module: null,
  activeSceneId: null,

  activeTab: 'map',
  characterDrawerOpen: false,
  handoutHistoryOpen: false,
  activeHandout: null,
  lastPreLevelUpSnapshot: null,
  concentrationPrompt: null,
  concentrationPrompts: [],
  confirmDialog: null,
  pendingCheckRequests: [],
  requestCheckModalOpen: false,
  bestiaryModalOpen: false,
  dmOverrideTargetId: null,
  dmBuffTarget: null,
  pendingTeleport: null,
  pendingShieldAlert: null,
  roomSettingsOpen: false,
  reactionWindow: null,
  absorbElementsCharge: null,
  deathSaveRolledThisTurn: false,
  sneakAttackUsedThisTurn: false,
  colossusSlayerUsedThisTurn: false,
  usedLightMainhandAttackThisTurn: false,
  wildShapeModalOpen: false,
  inspectedMonsterId: null,
  inspectedPlayerClientId: null,
  selectedTargetId: null,
  selectedTargetIds: [],
  activeSaveBatch: null,
  pendingHitAttack: null,
  activeStrikeQueue: null,
  activeCombatBuffs: {
    recklessAttackTurn: false,
    sacredWeaponActive: false,
    vowOfEnmityTargetId: null,
    markedTarget: null,
  },
  aoePlacement: null,
  oaWindow: null,
  dmMoveMode: 'rules',
  attackedThisTurn: false,
  bardicInspirationDie: null,
  bardicInspirationArmed: false,
  turnBannerText: null,
  mapPings: [],
  defaultAdvantage: 'normal',
  inspirationArmed: false,
  critAttackIds: {},
  extraAttacksRemaining: 0,
  saveStatus: 'saved',
  lastSavedAt: null,
  toasts: [],

  character: loadSavedCharacter(),
  characterBuilt: loadCharacterBuiltFlag(),
  setCharacterBuilt: (built) => {
    try {
      if (built) localStorage.setItem(LS_CHARACTER_BUILT, '1');
      else localStorage.removeItem(LS_CHARACTER_BUILT);
    } catch {
      // ignore
    }
    set({ characterBuilt: built });
  },

  initSocketListeners: () => {
    if (listenersBound) return;
    listenersBound = true;
    const socket = getSocket();

    socket.on('connect', () => {
      set({ connected: true, reconnectingAttempt: 0, reconnectFailed: false });
      // Auto-rejoin room if reconnecting after brief drop
      const { roomCode, nickname, role, clientId, lastPasscodes } = get();
      if (roomCode && nickname) {
        const storedAuth = getStoredRoomAuth(roomCode);
        socket.emit(
          'room:join',
          {
            roomCode,
            nickname,
            role,
            clientId,
            sessionToken: storedAuth?.sessionToken,
            roomPasscode: lastPasscodes.roomPasscode,
            dmPasscode: lastPasscodes.dmPasscode,
          },
          (res: { ok: boolean; error?: string; state?: ClientRoomState; sessionToken?: string }) => {
            if (res?.ok && res.state) {
              if (res.sessionToken) {
                saveStoredRoomAuth(res.state.roomCode, res.sessionToken, role);
              }
              applyRoomSnapshot(res.state, set);
              reconcileCharacterFromRoomState(res.state, role, clientId, set);
              get().syncCharacterSummary();
              get().pushToast('🔌 已重新连接并同步最新房间状态', 'gold');
            } else {
              get().leaveRoom({ silent: true });
              get().pushToast(
                `⚠️ 重连房间失败：${res?.error || '房间已失效或需要重新验证'}`,
                'error'
              );
            }
          }
        );
      }
    });

    socket.on('disconnect', () => {
      set({ connected: false });
    });

    socket.io.on('reconnect_attempt', (attempt: number) => {
      set({ reconnectingAttempt: attempt, reconnectFailed: false });
    });

    socket.io.on('reconnect_failed', () => {
      set({ reconnectFailed: true });
      get().pushToast('⚠️ 自动重连已达到最大次数，请检查网络后点击「立即重连」', 'error');
    });

    socket.on('room:security-updated', ({ security }: { security: RoomSecurityView }) => {
      set({ roomSecurity: security });
    });

    socket.on('room:state', (state: ClientRoomState) => {
      applyRoomSnapshot(state, set);
    });

    socket.on('room:members-updated', ({ members }: { members: RoomMember[] }) => {
      set({ members });
    });

    socket.on('room:house-rules-updated', ({ houseRules }: { houseRules: RoomHouseRules }) => {
      set({ houseRules });
    });

    socket.on('room:clock-updated', ({ gameClock }: { gameClock: GameClockState }) => {
      set({ gameClock });
    });

    socket.on('room:audio-updated', ({ ambientAudio }: { ambientAudio: AmbientAudioState }) => {
      set({ ambientAudio });
    });

    socket.on(
      'room:group-check-updated',
      ({ groupCheck }: { groupCheck: GroupCheckState | null }) => {
        set({ activeGroupCheck: groupCheck });
      }
    );

    socket.on(
      'character:loot-received',
      (payload: { xp?: number; gp?: number; sp?: number; cp?: number; note?: string }) => {
        const gp = payload.gp || 0;
        const sp = payload.sp || 0;
        const cp = payload.cp || 0;
        const xp = payload.xp || 0;
        if (gp > 0 || sp > 0 || cp > 0) {
          get().updateCharacter((prev) => ({
            ...prev,
            currency: {
              ...prev.currency,
              gp: (prev.currency.gp || 0) + gp,
              sp: (prev.currency.sp || 0) + sp,
              cp: (prev.currency.cp || 0) + cp,
            },
          }));
        }
        const parts = [
          xp > 0 ? `+${xp} XP` : '',
          gp > 0 ? `+${gp} GP` : '',
          sp > 0 ? `+${sp} SP` : '',
          cp > 0 ? `+${cp} CP` : '',
        ].filter(Boolean);
        get().pushToast(
          `💰 获得战利品奖励（${payload.note || '遭遇结算'}）：${parts.join(' · ') || '荣誉嘉奖'}！`,
          'gold'
        );
      }
    );

    socket.on('log:append', ({ entry }: { entry: LogEntry }) => {
      set((s) => ({ logs: [...s.logs.slice(-299), entry] }));
      // V27: Subtle offline Web Audio SFX feedback
      if (entry.kind === 'roll' && entry.roll) {
        if (entry.roll.isCritSuccess) sfxAudioEngine.play('nat20');
        else if (entry.roll.isCritFail) sfxAudioEngine.play('nat1');
        else sfxAudioEngine.play('dice');
      } else if (entry.kind === 'system') {
        if (/恢复了 \d+ 点生命值|治疗/.test(entry.content || '')) {
          sfxAudioEngine.play('heal');
        } else if (/受到 \d+ 点/.test(entry.content || '')) {
          sfxAudioEngine.play('hit');
        }
      }
    });

    // V27: Shops/Chests, Quests, Known NPCs, Session Recap Stats & DM Prompts
    socket.on('room:containers-updated', ({ containers }: { containers: RoomContainer[] }) => {
      set({ containers: containers || [] });
    });

    socket.on('room:quests-updated', ({ quests }: { quests: QuestEntry[] }) => {
      set({ quests: quests || [] });
    });

    socket.on('room:known-npcs-updated', ({ knownNpcs }: { knownNpcs: KnownNpcEntry[] }) => {
      set({ knownNpcs: knownNpcs || [] });
    });

    socket.on('room:stats-updated', ({ sessionStats }: { sessionStats: SessionRecapStats }) => {
      if (sessionStats) set({ sessionStats });
    });

    socket.on('dm:neutral-provoked', ({ prompt }: { prompt: NeutralProvocationPrompt }) => {
      if (get().role !== 'DM' || !prompt) return;
      sfxAudioEngine.play('alert');
      set((s) => ({
        neutralProvocations: [
          ...s.neutralProvocations.filter((p) => p.targetCombatantId !== prompt.targetCombatantId),
          prompt,
        ].slice(-4),
      }));
    });

    socket.on('dm:trap-triggered', ({ prompt }: { prompt: TrapTriggerPrompt }) => {
      if (get().role !== 'DM' || !prompt) return;
      sfxAudioEngine.play('alert');
      set((s) => ({
        trapPrompts: [
          ...s.trapPrompts.filter(
            (p) => !(p.trapId === prompt.trapId && p.victimTokenId === prompt.victimTokenId)
          ),
          prompt,
        ].slice(-4),
      }));
    });

    socket.on(
      'character:container-item-received',
      (payload: {
        containerTitle: string;
        containerKind: 'shop' | 'chest';
        item: RoomContainerItem;
        gpCost: number;
      }) => {
        sfxAudioEngine.play('coin');
        const it = payload.item;
        get().updateCharacter((prev) => {
          const nextGp = Math.max(0, (prev.currency.gp || 0) - (payload.gpCost || 0));
          const curInv = prev.inventory || [];
          const existing = curInv.find(
            (x) => x.name === it.name && x.kind === it.kind && !x.equipped
          );
          const nextInv: InventoryItem[] = existing
            ? curInv.map((x) =>
                x.id === existing.id ? { ...x, quantity: x.quantity + (it.quantity || 1) } : x
              )
            : [
                ...curInv,
                {
                  id: `cont-inv-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                  name: it.name,
                  kind: it.kind || 'gear',
                  quantity: it.quantity || 1,
                  weightLb: it.weight ?? 1,
                  equipped: false,
                  summary: it.description || it.name,
                  acBonus: it.acBonus,
                  ...(it.damageExpr
                    ? {
                        linkedAttack: {
                          name: it.name,
                          attackType: 'melee' as const,
                          actionCost: 'action' as const,
                          ability: 'str' as const,
                          proficient: true,
                          extraAtkBonus: /\+1/.test(it.name) ? 1 : /\+2/.test(it.name) ? 2 : 0,
                          damageExpr: it.damageExpr,
                          addAbilityToDamage: true,
                          damageType: it.damageType || '挥砍',
                          rangeFt: 5,
                        },
                      }
                    : {}),
                  ...(it.spellId
                    ? (() => {
                        const lvl = (it.spellLevel ?? 1) as 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
                        const dc = lvl <= 2 ? 13 : lvl <= 4 ? 15 : lvl <= 6 ? 17 : 18;
                        const atk = lvl <= 2 ? 5 : lvl <= 4 ? 7 : lvl <= 6 ? 9 : 10;
                        return {
                          spellScroll: {
                            spellId: it.spellId,
                            spellName: it.name.replace(/魔法卷轴[：:]\s*/, ''),
                            level: lvl,
                            saveDc: dc,
                            attackBonus: atk,
                            classes: ['wizard', 'sorcerer', 'cleric', 'bard', 'druid', 'warlock', 'paladin', 'ranger'],
                          },
                        };
                      })()
                    : {}),
                },
              ];
          return {
            ...prev,
            currency: { ...prev.currency, gp: nextGp },
            inventory: nextInv,
          };
        });
        get().pushToast(
          payload.containerKind === 'shop'
            ? `🪙 已购买【${it.name}】×${it.quantity}（-${payload.gpCost} GP），已自动存入背包！`
            : `🎁 已拾取【${it.name}】×${it.quantity}，已自动存入背包！`,
          'gold'
        );
      }
    );

    socket.on('map:updated', ({ map }: { map: BattleMapState }) => {
      set((s) => {
        const switchedMap = Boolean(s.battleMap && s.battleMap.id !== map.id);
        return switchedMap
          ? {
              battleMap: map,
              mapPings: [],
              aoePlacement: null,
              pendingTeleport: null,
            }
          : { battleMap: map };
      });
    });

    socket.on('map:patched', ({ patch }: { patch: Partial<BattleMapState> }) => {
      set((s) => {
        if (!s.battleMap || !patch) return s;
        return { battleMap: { ...s.battleMap, ...patch } };
      });
    });

    socket.on('token:upserted', ({ token }: { token: MapToken }) => {
      set((s) => {
        if (!s.battleMap) return s;
        const idx = s.battleMap.tokens.findIndex((t) => t.id === token.id);
        const tokens = [...s.battleMap.tokens];
        if (idx >= 0) tokens[idx] = token;
        else tokens.push(token);
        return { battleMap: { ...s.battleMap, tokens } };
      });
    });

    socket.on('token:moved', ({ tokenId, x, y }: { tokenId: string; x: number; y: number }) => {
      set((s) => {
        if (!s.battleMap) return s;
        return {
          battleMap: {
            ...s.battleMap,
            tokens: s.battleMap.tokens.map((t) => (t.id === tokenId ? { ...t, x, y } : t)),
          },
        };
      });
    });

    socket.on('token:removed', ({ tokenId }: { tokenId: string }) => {
      set((s) => {
        if (!s.battleMap) return s;
        return {
          battleMap: {
            ...s.battleMap,
            tokens: s.battleMap.tokens.filter((t) => t.id !== tokenId),
          },
        };
      });
    });

    socket.on('combat:updated', ({ combat }: { combat: CombatState }) => {
      const state = get();
      const prev = state.combat;
      const turnChanged =
        prev.activeTurnIndex !== combat.activeTurnIndex || prev.round !== combat.round;
      // Prune selected targets removed from combat OR monsters that dropped to 0 HP (dead)
      const validIds = state.selectedTargetIds.filter((tid) => {
        const found = combat.combatants.find((c) => c.id === tid);
        if (!found) return false;
        if (isCombatantHostileToParty(found) && isCombatantDead(found)) return false;
        return true;
      });
      const nextPrimary = validIds[0] ?? null;

      // Sync teammate-granted Bardic Inspiration die from combatant state (allows server-side clearing!)
      const myPcId = state.findMyPcCombatantId();
      const myPc = myPcId ? combat.combatants.find((c) => c.id === myPcId) : undefined;
      const syncedBardDie = myPc ? (myPc.bardicInspirationDie ?? null) : state.bardicInspirationDie;

      let nextBanner = state.turnBannerText;
      if (turnChanged && combat.activeTurnIndex >= 0) {
        const active = combat.combatants[combat.activeTurnIndex];
        if (active) {
          const isMyTurn =
            (state.role === 'PL' && active.type === 'pc' && active.ownerClientId === state.clientId) ||
            (state.role === 'DM' && active.type !== 'pc');
          if (isMyTurn) {
            if (state.role === 'PL') {
              sfxAudioEngine.play('yourTurn');
            }
            nextBanner =
              state.role === 'PL'
                ? `⚔️ 第 ${combat.round} 轮 · 轮到你的回合【${active.name}】！`
                : `💀 第 ${combat.round} 轮 · 敌方/NPC 回合【${active.name}】`;
            setTimeout(() => {
              if (get().turnBannerText === nextBanner) {
                set({ turnBannerText: null });
              }
            }, 3400);
          }
        }
      }

      set(
        turnChanged
          ? {
              combat,
              inspectedMonsterId: null,
              extraAttacksRemaining: 0,
              attackedThisTurn: false,
              pendingHitAttack: null,
              activeStrikeQueue: null,
              aoePlacement: null,
              oaWindow: null,
              reactionWindow: null,
              deathSaveRolledThisTurn: false,
              sneakAttackUsedThisTurn: false,
              colossusSlayerUsedThisTurn: false,
              usedLightMainhandAttackThisTurn: false,
              bardicInspirationDie: syncedBardDie ?? null,
              activeCombatBuffs: {
                ...state.activeCombatBuffs,
                recklessAttackTurn: false,
              },
              selectedTargetIds: validIds,
              selectedTargetId: nextPrimary,
              turnBannerText: nextBanner,
            }
          : {
              combat,
              bardicInspirationDie: syncedBardDie ?? null,
              selectedTargetIds: validIds,
              selectedTargetId: nextPrimary,
            }
      );
    });

    socket.on('handout:received', ({ handout }: { handout: PublishedHandout }) => {
      set((s) => ({
        publishedHandouts: [...s.publishedHandouts, handout],
        activeHandout: handout,
      }));
    });

    socket.on(
      'dm:module-updated',
      ({ module, activeSceneId }: { module: ModulePackage | null; activeSceneId: string | null }) => {
        if (get().role !== 'DM') return;
        set({ module, activeSceneId });
        if (module) {
          const { json, strippedCount } = serializeLightweightModule(module);
          const saved = safeSaveLocalStorage(LS_DM_MODULE, json, { label: 'DM 模组本地草稿' });
          if (saved && strippedCount > 0 && !hasNotifiedModuleStrip) {
            hasNotifiedModuleStrip = true;
            get().pushToast(
              `💾 模组已缓存（为防超出浏览器 5MB 配额，本地草稿已略过 ${strippedCount} 张大图；服务端仍保留完整图，离线备份请点「导出模组 JSON」）`,
              'info'
            );
          }
        }
      }
    );

    socket.on('concentration:prompt', (payload: ConcentrationPromptPayload) => {
      const { clientId, role } = get();
      // Item 9 Fix: PC concentration prompts ONLY show for the owning PL; Monster concentration prompts ONLY show for DM!
      const shouldShow = payload.targetClientId
        ? role === 'PL' && payload.targetClientId === clientId
        : role === 'DM';
      if (shouldShow) {
        set((s) => {
          const nextQueue = [...s.concentrationPrompts, payload].slice(-8);
          return {
            concentrationPrompts: nextQueue,
            concentrationPrompt: nextQueue[0] || null,
          };
        });
      }
    });

    socket.on(
      'combat:reaction-window',
      ({ window: rxWin }: { window: ReactionSpellWindow | null }) => {
        if (!rxWin) {
          set({ reactionWindow: null });
          return;
        }
        const st = get();
        // V21+V28: Support DM-side Monster Reaction Shield & Parry (Bandit Captain / Knight)
        if (rxWin.targetRole === 'DM') {
          if (st.role === 'DM') {
            set({ reactionWindow: rxWin });
            const rxNames = rxWin.eligibleSpells
              .map((k) => (k === 'monster_parry' ? '格挡/招架' : '护盾术'))
              .join(' / ');
            st.pushToast(`⚡ 【${rxWin.targetName || '怪物'}】触发反应时机（${rxNames}）！`, 'gold');
          }
          return;
        }
        if (st.role !== 'PL') return;
        const known = st.character.knownSpells || [];
        const acts = st.character.featureActions || [];
        const inv = st.character.inventory || [];
        const hasShieldScroll = inv.some(
          (i) =>
            i.quantity > 0 &&
            (i.spellScroll?.spellId === 'sp-shield' || i.spellScroll?.spellName?.includes('护盾术'))
        );
        const hasSupDice = (st.character.resources || []).some(
          (r) => r.name.includes('卓越骰') && r.current > 0
        );
        const hasEligibleReaction = rxWin.eligibleSpells.some((kind) => {
          if (kind === 'shield') {
            return (
              known.some((s) => s.id === 'sp-shield' || s.name.includes('护盾术')) ||
              hasShieldScroll
            );
          }
          if (kind === 'absorb_elements') return known.some((s) => s.id === 'sp-absorb-elements' || s.name.includes('吸收元素'));
          if (kind === 'hellish_rebuke') return known.some((s) => s.id === 'sp-hellish-rebuke' || s.name.includes('叱喝'));
          if (kind === 'counterspell') return known.some((s) => s.id === 'sp-counterspell' || s.name.includes('法术反制'));
          if (kind === 'uncanny_dodge') {
            return (
              (st.character.className.includes('游荡者') && st.character.level >= 5) ||
              acts.some((a) => a.id === 'rogue-uncanny-dodge')
            );
          }
          if (kind === 'deflect_missiles') {
            return (
              (st.character.className.includes('武僧') && st.character.level >= 3) ||
              acts.some((a) => a.id === 'monk-deflect-missiles' || a.id === 'monk-deflect')
            );
          }
          if (kind === 'bm_parry') {
            return hasSupDice && acts.some((a) => a.id === 'bm-parry');
          }
          if (kind === 'bm_riposte') {
            return hasSupDice && acts.some((a) => a.id === 'bm-riposte');
          }
          if (kind === 'shield_master_evade' || kind === 'protection' || kind === 'sentinel_strike') {
            return true;
          }
          if (kind === 'feather_fall') {
            return known.some((s) => s.id === 'sp-feather-fall' || s.name.includes('羽落术'));
          }
          return false;
        });
        if (hasEligibleReaction) {
          set({ reactionWindow: rxWin });
          st.pushToast('⚡ 触发反应时机！请在屏幕上方悬浮卡片一键响应！', 'gold');
        }
      }
    );

    socket.on(
      'combat:target-may-shield',
      (payload: PendingShieldAlert) => {
        const st = get();
        if (st.role === 'DM') {
          set({ pendingShieldAlert: payload });
          st.pushToast(
            `🛡️ 提示：【${payload.targetName}】持有【护盾术】反应${payload.willDeflect ? '（+5 AC 可挡下本次命中）' : ''}，可稍候或直接结算（对方开护盾后将自动回滚伤害）`,
            'info'
          );
        }
      }
    );

    socket.on(
      'combat:shield-deflected',
      (payload: { casterName: string; casterCombatantId?: string; newAc: number; attackRollTotal?: number; rolledBackDmg?: number }) => {
        const st = get();
        set((s) => ({
          pendingShieldAlert: null,
          pendingHitAttack:
            s.pendingHitAttack &&
            (!payload.casterCombatantId || s.pendingHitAttack.targetId === payload.casterCombatantId)
              ? null
              : s.pendingHitAttack,
        }));
        st.pushToast(
          `🛡️ 【${payload.casterName}】施放护盾术（AC → ${payload.newAc}），已挡下本次攻击${
            payload.rolledBackDmg ? `并退回 ${payload.rolledBackDmg} 点伤害` : ''
          }！`,
          'gold'
        );
      }
    );

    socket.on('dm:sheet-updated', (payload: { sheet: CharacterSheet; note?: string }) => {
      if (!payload?.sheet) return;
      safeSaveLocalStorage(LS_CHARACTER, JSON.stringify(payload.sheet), {
        critical: true,
        label: '角色卡',
      });
      set({ character: payload.sheet });
      get().pushToast(
        `👑 DM 更新了你的角色卡：${payload.note || '属性或物品已同步'}`,
        'gold'
      );
    });

    socket.on('character:relentless-endurance', (payload?: { reason?: string }) => {
      set((s) => {
        const nextChar: CharacterSheet = {
          ...s.character,
          hp: { ...s.character.hp, current: 1 },
          relentlessEnduranceUsed: true,
          conditions: (s.character.conditions || []).filter((c) => c !== '昏迷'),
          updatedAt: Date.now(),
        };
        safeSaveLocalStorage(LS_CHARACTER, JSON.stringify(nextChar), {
          critical: true,
          label: '角色卡',
        });
        return { character: nextChar };
      });
      get().pushToast(
        `💪 ${payload?.reason || '半兽人【坚韧不屈】触发，保留 1 HP 未倒下！'}`,
        'gold'
      );
    });

    socket.on('check:requested', (payload: CheckRequestPayload) => {
      const { clientId, role } = get();
      const isTargeted =
        role === 'PL' &&
        (payload.targetClientIds === 'all' || payload.targetClientIds.includes(clientId));
      if (isTargeted) {
        set((s) => ({
          pendingCheckRequests: [
            ...s.pendingCheckRequests.filter((x) => x.id !== payload.id),
            payload,
          ],
        }));
      }
    });

    socket.on(
      'character:condition-delta',
      (payload: { add?: string[]; remove?: string[]; conditions?: string[] | null }) => {
        set((s) => {
          const nextSet = new Set<string>(
            Array.isArray(payload.conditions) ? payload.conditions : s.character.conditions || []
          );
          if (!Array.isArray(payload.conditions)) {
            if (s.character.concentrating) nextSet.add('专注');
            (payload.add || []).forEach((c) => nextSet.add(c));
            (payload.remove || []).forEach((c) => nextSet.delete(c));
          }
          if (INCAPACITATING_CONDITIONS.some((inc) => nextSet.has(inc))) {
            nextSet.delete('专注');
          }
          const nextConditions = Array.from(nextSet);
          const nextConcentrating = nextSet.has('专注');
          const nextChar: CharacterSheet = {
            ...s.character,
            conditions: nextConditions,
            concentrating: nextConcentrating,
            concentrationSpell: nextConcentrating ? s.character.concentrationSpell : '',
            updatedAt: Date.now(),
          };
          safeSaveLocalStorage(LS_CHARACTER, JSON.stringify(nextChar), {
            critical: true,
            label: '角色卡',
          });
          return {
            character: nextChar,
            ...(nextChar.concentrating
              ? {}
              : {
                  activeCombatBuffs: {
                    ...s.activeCombatBuffs,
                    markedTarget: null,
                  },
                }),
          };
        });

        if (payload.remove?.includes('专注')) {
          get().pushToast('💔 专注检定失败！已自动取消【专注】状态', 'error');
        } else if (payload.remove && payload.remove.length > 0) {
          get().pushToast(`✅ 摆脱成功！已自动解除【${payload.remove.join('、')}】`, 'gold');
        } else if (payload.add && payload.add.length > 0) {
          get().pushToast(`⚠️ 检定失败，已陷入【${payload.add.join('、')}】状态`, 'warn');
        }
      }
    );

    socket.on(
      'character:hp-synced',
      (payload: {
        hp: number;
        maxHp?: number;
        tempHp: number;
        conditions: string[];
        delta: number;
        reason?: string;
      }) => {
        set((s) => {
          const nextChar: CharacterSheet = {
            ...s.character,
            hp: {
              ...s.character.hp,
              current: payload.hp,
              max: payload.maxHp !== undefined ? payload.maxHp : s.character.hp.max,
              temp: payload.tempHp,
            },
            conditions: payload.conditions,
            concentrating: payload.conditions.includes('专注'),
            deathSaves:
              payload.hp > 0
                ? { successes: 0, failures: 0, stable: false }
                : s.character.deathSaves,
            updatedAt: Date.now(),
          };
          safeSaveLocalStorage(LS_CHARACTER, JSON.stringify(nextChar), {
            critical: true,
            label: '角色卡',
          });
          return {
            character: nextChar,
            ...(nextChar.concentrating
              ? {}
              : {
                  activeCombatBuffs: {
                    ...s.activeCombatBuffs,
                    markedTarget: null,
                  },
                }),
          };
        });
        if (payload.delta < 0) {
          get().pushToast(
            `⚔️ 受到 ${Math.abs(payload.delta)} 点${payload.reason || '伤害'}，当前 HP ${payload.hp}`,
            'error'
          );
        } else if (payload.delta > 0) {
          get().pushToast(
            `💚 恢复了 ${payload.delta} 点 HP（${payload.reason || '治疗'}），当前 HP ${payload.hp}`,
            'gold'
          );
        }
      }
    );

    socket.on('combat:save-batch-updated', (batch: ActiveSaveBatch) => {
      set({ activeSaveBatch: batch });
    });

    socket.on(
      'combat:oa-window',
      ({ window: oaWin }: { window: OpportunityAttackWindow | null }) => {
        set({ oaWindow: oaWin });
        if (!oaWin) return;
        const st = get();
        if (st.role === 'PL') {
          const myId = st.findMyPcCombatantId();
          if (myId && oaWin.eligibleCombatantIds.includes(myId)) {
            st.pushToast(
              `⚡ 借机攻击触发！【${oaWin.moverName}】正离开你的近战触及，可在底部栏立即反应反击！`,
              'gold'
            );
          }
        } else if (st.role === 'DM') {
          const mons = st.combat.combatants.filter(
            (c) => c.type === 'monster' && oaWin.eligibleCombatantIds.includes(c.id)
          );
          if (mons.length > 0) {
            st.pushToast(
              `⚡ 怪物借机窗口！【${oaWin.moverName}】离开 ${mons.map((m) => m.name).join('、')} 的触及，可在底部栏一键借机反击！`,
              'gold'
            );
          }
        }
      }
    );

    socket.on(
      'character:bardic-inspiration',
      ({ die, fromName }: { die: number; fromName: string }) => {
        set({ bardicInspirationDie: die });
        get().pushToast(
          `🎵 收到【${fromName}】赋予的诗人激励骰（1d${die}），下次 d20 检定可勾选叠加！`,
          'gold'
        );
      }
    );

    socket.on(
      'character:death-save-damage',
      (payload: { failuresToAdd: number; reason?: string }) => {
        set((s) => {
          const nextFails = Math.min(3, (s.character.deathSaves?.failures || 0) + (payload.failuresToAdd || 1));
          const nextChar: CharacterSheet = {
            ...s.character,
            deathSaves: {
              ...s.character.deathSaves,
              failures: nextFails,
              stable: false,
            },
            updatedAt: Date.now(),
          };
          safeSaveLocalStorage(LS_CHARACTER, JSON.stringify(nextChar), {
            critical: true,
            label: '角色卡',
          });
          return {
            character: nextChar,
            ...(nextChar.concentrating
              ? {}
              : {
                  activeCombatBuffs: {
                    ...s.activeCombatBuffs,
                    markedTarget: null,
                  },
                }),
          };
        });
        get().pushToast(
          `💀 0 HP 昏迷时受到伤害（${payload.reason || '攻击'}），死亡豁免自动记入 +${payload.failuresToAdd} 次失败！`,
          'error'
        );
      }
    );

    socket.on('character:temp-ac-cleared', (payload?: { reason?: string }) => {
      set((s) => {
        if (!s.character.tempAcBonus) return s;
        const nextChar: CharacterSheet = {
          ...s.character,
          tempAcBonus: 0,
          updatedAt: Date.now(),
        };
        safeSaveLocalStorage(LS_CHARACTER, JSON.stringify(nextChar), {
          critical: true,
          label: '角色卡',
        });
        return { character: nextChar };
      });
      if (payload?.reason) {
        get().pushToast(`🛡️ ${payload.reason}`, 'info');
      }
    });

    socket.on('character:stabilized', (payload?: { byName?: string; viaKit?: boolean }) => {
      set((s) => {
        const nextChar: CharacterSheet = {
          ...s.character,
          deathSaves: {
            ...s.character.deathSaves,
            stable: true,
          },
          updatedAt: Date.now(),
        };
        safeSaveLocalStorage(LS_CHARACTER, JSON.stringify(nextChar), {
          critical: true,
          label: '角色卡',
        });
        return { character: nextChar };
      });
      get().pushToast(
        `🩹 【${payload?.byName || '队友'}】${payload?.viaKit ? '使用治疗包' : ''}成功稳定了你的伤势，脱离死亡豁免！`,
        'gold'
      );
    });

    socket.on('character:instant-death', (payload?: { reason?: string }) => {
      set((s) => {
        const nextChar: CharacterSheet = {
          ...s.character,
          hp: { ...s.character.hp, current: 0 },
          deathSaves: { successes: 0, failures: 3, stable: false },
          updatedAt: Date.now(),
        };
        safeSaveLocalStorage(LS_CHARACTER, JSON.stringify(nextChar), {
          critical: true,
          label: '角色卡',
        });
        return { character: nextChar };
      });
      get().pushToast(`☠️ ${payload?.reason || '巨额伤害导致角色当场陨落！'}`, 'error');
    });

    socket.on(
      'character:dm-override',
      (payload: {
        hp?: number;
        maxHp?: number;
        tempHp?: number;
        ac?: number;
        speed?: number;
        exhaustion?: number;
        conditions?: string[];
        inspiration?: boolean;
        giveItem?: InventoryItem;
        note?: string;
      }) => {
        set((s) => {
          const prev = s.character;
          let nextInv = prev.inventory || [];
          if (payload.giveItem) {
            const existing = nextInv.find(
              (i) => i.name === payload.giveItem!.name && i.kind === 'consumable'
            );
            if (existing) {
              nextInv = nextInv.map((i) =>
                i.id === existing.id
                  ? { ...i, quantity: i.quantity + (payload.giveItem!.quantity || 1) }
                  : i
              );
            } else {
              nextInv = [
                ...nextInv,
                {
                  ...payload.giveItem,
                  id:
                    payload.giveItem.id ||
                    `gift-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                },
              ];
            }
          }
          const nextHp = payload.hp !== undefined ? payload.hp : prev.hp.current;
          const nextMaxHp = payload.maxHp !== undefined ? payload.maxHp : prev.hp.max;
          const nextTemp = payload.tempHp !== undefined ? payload.tempHp : prev.hp.temp;
          const nextChar: CharacterSheet = {
            ...prev,
            hp: { current: nextHp, max: nextMaxHp, temp: nextTemp },
            ac: payload.ac !== undefined ? payload.ac : prev.ac,
            speed: payload.speed !== undefined ? payload.speed : prev.speed,
            exhaustion: payload.exhaustion !== undefined ? payload.exhaustion : prev.exhaustion,
            conditions: payload.conditions !== undefined ? payload.conditions : prev.conditions,
            concentrating:
              payload.conditions !== undefined
                ? payload.conditions.includes('专注')
                : prev.concentrating,
            inspiration:
              payload.inspiration !== undefined ? payload.inspiration : prev.inspiration,
            inventory: nextInv,
            deathSaves:
              nextHp > 0
                ? { successes: 0, failures: 0, stable: false }
                : prev.deathSaves,
            updatedAt: Date.now(),
          };
          safeSaveLocalStorage(LS_CHARACTER, JSON.stringify(nextChar), {
            critical: true,
            label: '角色卡',
          });
          return { character: nextChar };
        });
        const msgs: string[] = [];
        if (payload.inspiration) msgs.push('获得 DM 授予的【激励点】');
        if (payload.giveItem)
          msgs.push(`收到道具【${payload.giveItem.name} ×${payload.giveItem.quantity}】`);
        if (payload.note) msgs.push(payload.note);
        get().pushToast(
          msgs.length > 0 ? `🎛️ DM 裁决：${msgs.join(' · ')}` : '🎛️ DM 调整了你的角色状态数值',
          'gold'
        );
      }
    );

    socket.on('log:undone', ({ logId }: { logId: string }) => {
      set((s) => ({
        logs: s.logs.map((entry) =>
          entry.id === logId ? { ...entry, meta: { ...entry.meta, undone: true } } : entry
        ),
      }));
    });

    socket.on('map:pinged', (ping: MapPingPayload) => {
      set((s) => ({ mapPings: [...s.mapPings, ping] }));
      setTimeout(() => {
        set((s) => ({ mapPings: s.mapPings.filter((p) => p.id !== ping.id) }));
      }, 2600);
    });

    socket.on('error:toast', ({ message }: { message: string }) => {
      get().pushToast(message, 'error');
    });

    socket.on('room:kicked', ({ reason }: { reason?: string }) => {
      get().leaveRoom({ silent: true });
      get().pushToast(`🚫 ${reason || '你已被 DM 请出房间'}`, 'error');
    });

    socket.on('room:replaced', ({ reason }: { reason?: string }) => {
      get().leaveRoom({ silent: true });
      get().pushToast(
        `🔄 ${reason || '你已在另一标签页重新进入该房间，当前标签页已安全断开同步'}`,
        'warn'
      );
    });

    socket.on(
      'character:level-up-quota',
      ({ quota, delta }: { quota: number; delta?: number }) => {
        get().pushToast(
          `⬆️ DM 授予了你 ${delta ? `+${delta} 次` : ''}升级机会！当前可升级 ${quota} 次`,
          'gold'
        );
      }
    );

    socket.on(
      'character:buffs-synced',
      ({ customBuffs }: { customBuffs: CustomBuff[] }) => {
        set((s) => {
          const nextChar: CharacterSheet = {
            ...s.character,
            customBuffs: customBuffs || [],
            updatedAt: Date.now(),
          };
          safeSaveLocalStorage(LS_CHARACTER, JSON.stringify(nextChar), {
            critical: true,
            label: '角色卡',
          });
          return { character: nextChar };
        });
      }
    );

    socket.on(
      'character:wild-shape-updated',
      ({ form }: { form: WildShapeFormState | null }) => {
        set((s) => {
          const nextChar: CharacterSheet = {
            ...s.character,
            wildShapeForm: form,
            updatedAt: Date.now(),
          };
          safeSaveLocalStorage(LS_CHARACTER, JSON.stringify(nextChar), {
            critical: true,
            label: '角色卡',
          });
          return { character: nextChar };
        });
        if (!form) {
          get().pushToast('💥 野兽形态生命值耗尽，已自动解除变身恢复本体！', 'warn');
        }
      }
    );
  },

  setActiveTab: (activeTab) => set({ activeTab }),
  setCharacterDrawerOpen: (characterDrawerOpen) => set({ characterDrawerOpen }),
  setHandoutHistoryOpen: (handoutHistoryOpen) => set({ handoutHistoryOpen }),
  setActiveHandout: (activeHandout) => set({ activeHandout }),
  setConcentrationPrompt: (p) =>
    set((s) => {
      if (p === null) {
        const rest = s.concentrationPrompts.slice(1);
        return {
          concentrationPrompts: rest,
          concentrationPrompt: rest[0] || null,
        };
      }
      const nextQueue = [p, ...s.concentrationPrompts.filter((x) => x !== p)];
      return { concentrationPrompts: nextQueue, concentrationPrompt: p };
    }),
  setColossusSlayerUsedThisTurn: (colossusSlayerUsedThisTurn) => set({ colossusSlayerUsedThisTurn }),
  requestConfirm: (opts) =>
    new Promise<boolean>((resolve) => {
      set({
        confirmDialog: {
          mode: 'confirm',
          ...opts,
          onResolve: (confirmed) => resolve(confirmed),
        },
      });
    }),
  requestPrompt: (opts) =>
    new Promise<string | null>((resolve) => {
      set({
        confirmDialog: {
          mode: 'prompt',
          ...opts,
          onResolve: (confirmed, value) => resolve(confirmed ? value ?? '' : null),
        },
      });
    }),
  closeConfirmDialog: (confirmed, value) => {
    const dlg = get().confirmDialog;
    set({ confirmDialog: null });
    dlg?.onResolve(confirmed, value);
  },
  dismissCheckRequest: (id) =>
    set((s) => ({
      pendingCheckRequests: s.pendingCheckRequests.filter((r) => r.id !== id),
    })),
  setRequestCheckModalOpen: (requestCheckModalOpen) => set({ requestCheckModalOpen }),
  setBestiaryModalOpen: (bestiaryModalOpen) => set({ bestiaryModalOpen }),
  setDmOverrideTargetId: (dmOverrideTargetId) => set({ dmOverrideTargetId }),
  setDmBuffTarget: (dmBuffTarget) => set({ dmBuffTarget }),
  setPendingTeleport: (pendingTeleport) => set({ pendingTeleport }),
  cancelPendingTeleport: () => {
    const st = get();
    const tp = st.pendingTeleport;
    if (!tp) return;
    // Refund spell slot or scroll & action economy if player cancels before teleporting!
    if (tp.refundScrollItemId) {
      st.updateCharacter((prev) => ({
        ...prev,
        inventory: (prev.inventory || []).map((item) =>
          item.id === tp.refundScrollItemId ? { ...item, quantity: item.quantity + 1 } : item
        ),
      }));
    } else if (tp.refundIsPact) {
      st.updateCharacter((prev) => ({
        ...prev,
        pactSlots: { ...prev.pactSlots, used: Math.max(0, prev.pactSlots.used - 1) },
      }));
    } else if (tp.refundSlotLevel && tp.refundSlotLevel >= 1 && tp.refundSlotLevel <= 9) {
      const lvl = tp.refundSlotLevel as SpellLevel;
      st.updateCharacter((prev) => ({
        ...prev,
        spellSlots: {
          ...prev.spellSlots,
          [lvl]: {
            ...prev.spellSlots[lvl],
            used: Math.max(0, (prev.spellSlots[lvl]?.used || 0) - 1),
          },
        },
      }));
    }
    if (tp.combatantId && tp.refundActionCost) {
      st.spendTurnEconomy(tp.combatantId, tp.refundActionCost, 1);
    }
    set({ pendingTeleport: null });
    st.pushToast(`↩️ 已取消【${tp.sourceSpellName}】瞬移，对应消耗已自动退回！`, 'info');
  },
  setPendingShieldAlert: (pendingShieldAlert) => set({ pendingShieldAlert }),
  setRoomSettingsOpen: (roomSettingsOpen) => set({ roomSettingsOpen }),
  setDmToolboxOpen: (dmToolboxOpen) => set({ dmToolboxOpen }),
  setPartyHubOpen: (partyHubOpen) => set({ partyHubOpen }),
  setLocalAudioMuted: (localAudioMuted) => set({ localAudioMuted }),
  setLocalSfxMuted: (localSfxMuted) => {
    sfxAudioEngine.setMuted(localSfxMuted);
    try {
      localStorage.setItem('dnd5e_vtt_sfx_muted', localSfxMuted ? '1' : '0');
    } catch {
      // ignore
    }
    set({ localSfxMuted });
  },
  dismissNeutralProvocation: (id) =>
    set((s) => ({ neutralProvocations: s.neutralProvocations.filter((p) => p.id !== id) })),
  dismissTrapPrompt: (id) =>
    set((s) => ({ trapPrompts: s.trapPrompts.filter((p) => p.id !== id) })),
  setReactionWindow: (reactionWindow) => set({ reactionWindow }),
  setAbsorbElementsCharge: (absorbElementsCharge) => set({ absorbElementsCharge }),
  setDeathSaveRolledThisTurn: (deathSaveRolledThisTurn) => set({ deathSaveRolledThisTurn }),
  setSneakAttackUsedThisTurn: (sneakAttackUsedThisTurn) => set({ sneakAttackUsedThisTurn }),
  setUsedLightMainhandAttackThisTurn: (usedLightMainhandAttackThisTurn) =>
    set({ usedLightMainhandAttackThisTurn }),
  toggleWeaponGrip: (attackIdOrItemId) => {
    const state = get();
    const inv = state.character.inventory || [];
    const hasShield = inv.some((i) => i.equipped && i.kind === 'shield');
    const equippedWeapons = inv.filter((i) => i.equipped && i.kind === 'weapon');
    if (hasShield) {
      state.pushToast('🛡️ 副手正持盾牌，无法切换双手持握（请先卸下盾牌）', 'warn');
      return;
    }
    if (equippedWeapons.length > 1) {
      state.pushToast('🗡️ 当前正处于双持状态，无法切换双手持握（请先卸下副手武器）', 'warn');
      return;
    }
    const rawItemId = attackIdOrItemId.startsWith('eq-')
      ? attackIdOrItemId.slice(3)
      : attackIdOrItemId;
    let nextGrip: 'one-handed' | 'two-handed' = 'two-handed';
    state.updateCharacter((prev) => {
      const nextInv = (prev.inventory || []).map((item) => {
        if (item.id === rawItemId && item.linkedAttack) {
          nextGrip = item.linkedAttack.gripMode === 'two-handed' ? 'one-handed' : 'two-handed';
          return {
            ...item,
            linkedAttack: { ...item.linkedAttack, gripMode: nextGrip },
          };
        }
        return item;
      });
      const nextAttacks = (prev.attacks || []).map((atk) => {
        if (atk.id === attackIdOrItemId || atk.sourceItemId === rawItemId) {
          nextGrip = atk.gripMode === 'two-handed' ? 'one-handed' : 'two-handed';
          return { ...atk, gripMode: nextGrip };
        }
        return atk;
      });
      const nextChar: CharacterSheet = { ...prev, inventory: nextInv, attacks: nextAttacks };
      const derived = computeEquipmentDerivedStats5e(nextChar);
      const manualAttacks = nextAttacks.filter((a) => !a.id.startsWith('eq-'));
      nextChar.attacks = [...manualAttacks, ...derived.equippedWeaponAttacks];
      return nextChar;
    });
    state.pushToast(
      nextGrip === 'two-handed' ? '✊ 已切换为【双手持握】（多用高骰面生效）' : '✋ 已切换为【单手持握】',
      'info'
    );
  },
  toggleFinesseAbility: (attackIdOrItemId) => {
    const state = get();
    const strMod = calcAbilityMod(state.character.abilities.str);
    const dexMod = calcAbilityMod(state.character.abilities.dex);
    const rawItemId = attackIdOrItemId.startsWith('eq-')
      ? attackIdOrItemId.slice(3)
      : attackIdOrItemId;
    let nextAb: 'str' | 'dex' = dexMod >= strMod ? 'str' : 'dex';
    state.updateCharacter((prev) => {
      const resolveNext = (cur?: 'str' | 'dex'): 'str' | 'dex' => {
        const active = cur || (dexMod >= strMod ? 'dex' : 'str');
        return active === 'dex' ? 'str' : 'dex';
      };
      const nextInv = (prev.inventory || []).map((item) => {
        if (item.id === rawItemId && item.linkedAttack) {
          nextAb = resolveNext(item.linkedAttack.finesseAbilityOverride);
          return {
            ...item,
            linkedAttack: { ...item.linkedAttack, finesseAbilityOverride: nextAb },
          };
        }
        return item;
      });
      const nextAttacks = (prev.attacks || []).map((atk) => {
        if (atk.id === attackIdOrItemId || atk.sourceItemId === rawItemId) {
          nextAb = resolveNext(atk.finesseAbilityOverride);
          return { ...atk, finesseAbilityOverride: nextAb };
        }
        return atk;
      });
      const nextChar: CharacterSheet = { ...prev, inventory: nextInv, attacks: nextAttacks };
      const derived = computeEquipmentDerivedStats5e(nextChar);
      const manualAttacks = nextAttacks.filter((a) => !a.id.startsWith('eq-'));
      nextChar.attacks = [...manualAttacks, ...derived.equippedWeaponAttacks];
      return nextChar;
    });
    state.pushToast(
      `⚖️ 灵巧武器已切换使用【${nextAb === 'dex' ? '敏捷 DEX' : '力量 STR'}】结算命中与伤害`,
      'info'
    );
  },
  setWildShapeModalOpen: (wildShapeModalOpen) => set({ wildShapeModalOpen }),
  revertWildShape: () => {
    const state = get();
    if (!state.character.wildShapeForm) return;
    const inActiveCombat = state.combat.activeTurnIndex >= 0;
    // In combat, reverting Wild Shape costs a Bonus Action (PHB p.67); out of combat it's free!
    if (inActiveCombat) {
      if (!state.tryConsumeMyAction('bonus')) return;
    }
    const prevName = state.character.wildShapeForm.name;
    state.updateCharacter((prev) => ({
      ...prev,
      wildShapeForm: null,
    }));
    const myId = state.findMyPcCombatantId();
    getSocket().emit('combat:wild-shape', { action: 'revert', combatantId: myId });
    state.pushToast(
      inActiveCombat
        ? `🌿 已消耗附赠动作解除【${prevName}】形态，恢复本体！`
        : `🌿 已在场外解除【${prevName}】荒野形态，恢复本体！`,
      'gold'
    );
  },
  setInspectedPlayerClientId: (inspectedPlayerClientId) => set({ inspectedPlayerClientId }),
  canPlFreeEdit: () => {
    const s = get();
    if (s.role === 'DM') return true;
    return Boolean(
      s.houseRules.allowAllPlDiy ||
        (s.houseRules.plDiyAllowedClientIds || []).includes(s.clientId)
    );
  },
  updateHouseRules: (patch) => {
    getSocket().emit(
      'room:update-house-rules',
      { patch },
      (res: { ok: boolean; houseRules?: RoomHouseRules; error?: string }) => {
        if (res?.ok && res.houseRules) {
          set({ houseRules: res.houseRules });
        } else if (res?.error) {
          get().pushToast(res.error, 'error');
        }
      }
    );
  },
  addInventoryItem: (item) => {
    get().updateCharacter((prev) => {
      const inv = prev.inventory || [];
      if (item.kind === 'consumable' && !item.spellScroll) {
        const existing = inv.find(
          (i) => i.name === item.name && i.kind === 'consumable' && !i.spellScroll
        );
        if (existing) {
          return {
            ...prev,
            inventory: inv.map((i) =>
              i.id === existing.id ? { ...i, quantity: i.quantity + (item.quantity || 1) } : i
            ),
          };
        }
      }
      return {
        ...prev,
        inventory: [
          ...inv,
          {
            ...item,
            id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          },
        ],
      };
    });
  },
  removeInventoryItem: (itemId) => {
    get().updateCharacter((prev) => {
      const prevDerived = computeEquipmentDerivedStats5e(prev);
      const nextInv = (prev.inventory || []).filter((i) => i.id !== itemId);
      const nextChar: CharacterSheet = {
        ...prev,
        inventory: nextInv,
        attacks: (prev.attacks || []).filter((a) => a.id !== `eq-${itemId}`),
      };
      const derived = computeEquipmentDerivedStats5e(nextChar);
      if (derived.computedAc !== null) nextChar.ac = derived.computedAc;
      const speedDelta = derived.speedBonus - prevDerived.speedBonus;
      if (speedDelta !== 0) {
        nextChar.speed = Math.max(5, (prev.speed || 30) + speedDelta);
      }
      return nextChar;
    });
  },
  toggleEquipItem: (itemId) => {
    const state = get();
    const target = (state.character.inventory || []).find((i) => i.id === itemId);
    if (!target || target.kind === 'consumable') return;
    const equipping = !target.equipped;
    const freeEdit =
      state.role === 'DM' ||
      Boolean(state.houseRules.allowAllPlDiy) ||
      (state.houseRules.plDiyAllowedClientIds || []).includes(state.clientId);

    // 5e PHB p.146 Combat Armor/Shield don/doff timing:
    // - Armor takes 1-10 minutes (blocked during combat unless free DIY)
    // - Shield takes 1 Standard Action to don/doff during combat!
    if (state.combat.activeTurnIndex >= 0 && !freeEdit && state.role === 'PL') {
      if (target.kind === 'armor') {
        state.pushToast('🛡️ 5e 规则：战斗中无法穿脱护甲（穿脱护甲需耗时 1~10 分钟）！', 'error');
        return;
      }
      if (target.kind === 'shield') {
        if (!state.tryConsumeMyAction('action')) {
          return;
        }
      }
    }

    let handNotice: string | undefined;
    const hasDualWielder = getCharacterFeatsAndInvocations5e(state.character).dualWielder;

    state.updateCharacter((prev) => {
      const prevDerived = computeEquipmentDerivedStats5e(prev);
      const handRes = validateAndApplyEquipHands5e(prev.inventory || [], itemId, {
        dualWielder: hasDualWielder,
      });
      handNotice = handRes.notice;

      const nextInv = handRes.nextInventory.map((i) => {
        if (i.id === itemId && equipping) {
          return {
            ...i,
            attuned: i.requiresAttunement && prevDerived.attunedCount < 3 ? true : i.attuned,
          };
        }
        return i;
      });

      const nextChar: CharacterSheet = { ...prev, inventory: nextInv };
      const nextDerived = computeEquipmentDerivedStats5e(nextChar);

      if (nextDerived.computedAc !== null) {
        nextChar.ac = nextDerived.computedAc;
      }

      const speedDelta = nextDerived.speedBonus - prevDerived.speedBonus;
      if (speedDelta !== 0) {
        nextChar.speed = Math.max(5, (prev.speed || 30) + speedDelta);
      }

      const manualAttacks = (prev.attacks || []).filter((a) => !a.id.startsWith('eq-'));
      nextChar.attacks = [...manualAttacks, ...nextDerived.equippedWeaponAttacks];

      return nextChar;
    });
    state.pushToast(
      handNotice ||
        (equipping ? `🛡️ 已装备【${target.name}】，属性与动作栏已自动联动！` : `已卸下【${target.name}】`),
      equipping ? 'gold' : 'info'
    );
  },
  toggleAttuneItem: (itemId) => {
    const state = get();
    const target = (state.character.inventory || []).find((i) => i.id === itemId);
    if (!target || !target.requiresAttunement) return;
    const res = evaluateAttunementChange5e(state.character, itemId);
    if (!res.ok || !res.nextCharacter) {
      state.pushToast(`🚫 ${res.error || '无法切换同调状态'}`, 'error');
      return;
    }
    const nextChar = res.nextCharacter;
    state.updateCharacter(() => nextChar);
    state.pushToast(
      res.attuned
        ? `✨ 已同调【${target.name}】（${res.attunedCount}/3）`
        : `已解除【${target.name}】同调`,
      'gold'
    );
  },
  consumeInventoryItem: (itemId) => {
    get().updateCharacter((prev) => ({
      ...prev,
      inventory: (prev.inventory || [])
        .map((i) => (i.id === itemId ? { ...i, quantity: i.quantity - 1 } : i))
        .filter((i) => i.quantity > 0),
    }));
  },
  setCharacterExhaustion: (level) => {
    const clamped = Math.max(0, Math.min(6, Math.floor(level)));
    get().updateCharacter((prev) => {
      const conds = new Set(prev.conditions || []);
      if (clamped > 0) conds.add('力竭');
      else conds.delete('力竭');
      return {
        ...prev,
        exhaustion: clamped,
        conditions: Array.from(conds),
      };
    });
  },
  setInspectedMonsterId: (inspectedMonsterId) => set({ inspectedMonsterId }),
  setSelectedTargetId: (selectedTargetId) =>
    set({
      selectedTargetId,
      selectedTargetIds: selectedTargetId ? [selectedTargetId] : [],
    }),
  toggleSelectedTarget: (id, multi = false) =>
    set((s) => {
      if (multi) {
        const exists = s.selectedTargetIds.includes(id);
        const next = exists
          ? s.selectedTargetIds.filter((x) => x !== id)
          : [...s.selectedTargetIds, id];
        return { selectedTargetIds: next, selectedTargetId: next[0] ?? null };
      }
      if (s.selectedTargetIds.length === 1 && s.selectedTargetIds[0] === id) {
        return { selectedTargetIds: [], selectedTargetId: null };
      }
      return { selectedTargetIds: [id], selectedTargetId: id };
    }),
  clearSelectedTargets: () => set({ selectedTargetIds: [], selectedTargetId: null }),
  setActiveSaveBatch: (activeSaveBatch) => set({ activeSaveBatch }),
  setPendingHitAttack: (pendingHitAttack) => set({ pendingHitAttack }),
  setActiveStrikeQueue: (activeStrikeQueue) => set({ activeStrikeQueue }),
  setActiveCombatBuffs: (patch) =>
    set((s) => ({ activeCombatBuffs: { ...s.activeCombatBuffs, ...patch } })),
  setAoePlacement: (aoePlacement) => set({ aoePlacement }),
  setOaWindow: (oaWindow) => set({ oaWindow }),
  setDmMoveMode: (dmMoveMode) => set({ dmMoveMode }),
  setBardicInspirationArmed: (bardicInspirationArmed) => set({ bardicInspirationArmed }),
  standUpFromProne: () => {
    const state = get();
    const myId = state.findMyPcCombatantId();
    if (myId) {
      getSocket().emit(
        'combat:stand-up',
        { combatantId: myId },
        (res: { ok: boolean; costFt?: number; remainingFt?: number; error?: string }) => {
          if (res?.ok) {
            state.pushToast(
              `🧍 已起身（消耗 ${res.costFt ?? 15} 尺移动力，剩余 ${res.remainingFt ?? 0} 尺）`,
              'gold'
            );
          } else if (res?.error) {
            state.pushToast(`🚫 ${res.error}`, 'error');
          }
        }
      );
    } else {
      state.updateCharacter((prev) => ({
        ...prev,
        conditions: (prev.conditions || []).filter((c) => c !== '倒地'),
      }));
      state.pushToast('🧍 已从【倒地】状态起身', 'gold');
    }
  },
  setTurnBannerText: (turnBannerText) => set({ turnBannerText }),
  setDefaultAdvantage: (defaultAdvantage) => set({ defaultAdvantage }),

  findMyPcCombatantId: () => {
    const { combat, clientId, character, nickname } = get();
    const byOwner = combat.combatants.find(
      (c) => c.type === 'pc' && c.ownerClientId === clientId
    );
    if (byOwner) return byOwner.id;
    const byName = combat.combatants.find(
      (c) => c.type === 'pc' && (c.name === character.name || c.name === nickname)
    );
    return byName?.id;
  },

  isMyPcActiveTurn: () => {
    const state = get();
    if (state.role !== 'PL') return true;
    if (state.combat.combatants.length === 0 || state.combat.activeTurnIndex < 0) return true;
    const active = state.combat.combatants[state.combat.activeTurnIndex];
    const myId = state.findMyPcCombatantId();
    return Boolean(active && myId && active.id === myId);
  },

  spendTurnEconomy: (combatantId, kind, delta = -1, opts) => {
    if (!combatantId) return;
    // Instant optimistic update on client so 1/1 -> 0/1 reflects immediately
    set((s) => ({
      combat: {
        ...s.combat,
        combatants: s.combat.combatants.map((c) => {
          if (c.id !== combatantId) return c;
          const prev: TurnEconomy = c.turnEconomy
            ? { ...c.turnEconomy }
            : createDefaultTurnEconomy(c.statBlock?.speed || s.character.speed || 30);
          if (kind === 'reset') {
            return { ...c, turnEconomy: createDefaultTurnEconomy(prev.maxMovement) };
          }
          if (kind === 'action') {
            prev.actions = Math.max(0, Math.min(5, prev.actions + delta));
            if (delta < 0 && c.slowedActive) {
              prev.bonusActions = 0;
            }
          } else if (kind === 'bonus') {
            prev.bonusActions = Math.max(0, Math.min(5, prev.bonusActions + delta));
            if (delta < 0 && c.slowedActive) {
              prev.actions = 0;
            }
          } else if (kind === 'reaction') {
            prev.reactions = Math.max(0, Math.min(3, prev.reactions + delta));
          } else if (kind === 'movement') {
            prev.movementRemaining = Math.max(
              0,
              Math.min(prev.maxMovement * 3, prev.movementRemaining + delta)
            );
          }
          return { ...c, turnEconomy: prev };
        }),
      },
    }));
    getSocket().emit('combat:spend-economy', {
      combatantId,
      kind,
      delta,
      isDash: opts?.isDash,
    });
  },

  canAffordMyAction: (cost = 'action', opts) => {
    const state = get();
    if (state.role !== 'PL') return true;
    const incap = isCombatantIncapacitated(
      state.character.conditions || [],
      state.character.hp.current
    );
    if (incap.incapacitated) return false;
    if (state.combat.combatants.length === 0 || state.combat.activeTurnIndex < 0) return true; // Not in active combat
    const myId = state.findMyPcCombatantId();
    const isMyTurn = state.isMyPcActiveTurn();

    // Outside own turn during active combat: ONLY Reaction or triggered Free actions (e.g. Ready attack) are permitted!
    if (!isMyTurn) {
      if (cost === 'free') return true;
      if (cost !== 'reaction') return false;
      if (!myId) return true;
      const me = state.combat.combatants.find((c) => c.id === myId);
      if (me?.surprised || me?.conditions?.includes('受惊') || me?.slowedActive) return false;
      const eco = me?.turnEconomy || createDefaultTurnEconomy(state.character.speed || 30);
      return eco.reactions > 0;
    }

    if (!myId) return true;
    const me = state.combat.combatants.find((c) => c.id === myId);
    const eco = me?.turnEconomy || createDefaultTurnEconomy(state.character.speed || 30);

    if (cost === 'free') return true;
    if (cost === 'bonus') return eco.bonusActions > 0;
    if (cost === 'reaction') {
      if (me?.surprised || me?.conditions?.includes('受惊') || me?.slowedActive) return false;
      return eco.reactions > 0;
    }
    if (opts?.isWeaponAttack && state.extraAttacksRemaining > 0) return true;
    return eco.actions > 0;
  },

  tryConsumeMyAction: (cost = 'action', opts) => {
    const state = get();
    if (state.role !== 'PL') return true;
    const incap = isCombatantIncapacitated(
      state.character.conditions || [],
      state.character.hp.current
    );
    if (incap.incapacitated) {
      state.pushToast(`🚫 ${incap.reason}，无法执行此行动！`, 'error');
      return false;
    }
    if (state.combat.combatants.length === 0 || state.combat.activeTurnIndex < 0) {
      if (opts?.isWeaponAttack && cost === 'action') {
        set({ attackedThisTurn: true });
      }
      return true;
    }
    const myId = state.findMyPcCombatantId();
    const isMyTurn = state.isMyPcActiveTurn();

    if (!isMyTurn && cost !== 'reaction' && cost !== 'free') {
      const active = state.combat.combatants[state.combat.activeTurnIndex];
      state.pushToast(
        `⏳ 当前是【${active?.name || '他人'}】的回合，非己方回合仅可使用反应动作！`,
        'warn'
      );
      return false;
    }

    if (!myId) {
      if (opts?.isWeaponAttack && cost === 'action') {
        set({ attackedThisTurn: true });
      }
      return true;
    }
    const me = state.combat.combatants.find((c) => c.id === myId);
    const eco = me?.turnEconomy || createDefaultTurnEconomy(state.character.speed || 30);

    if (cost === 'free') return true;
    if (cost === 'bonus') {
      if (eco.bonusActions <= 0) {
        state.pushToast('🚫 本回合附赠动作已用尽，无法执行此行动！', 'error');
        return false;
      }
      state.spendTurnEconomy(myId, 'bonus', -1);
      return true;
    }
    if (cost === 'reaction') {
      if (me?.surprised || me?.conditions?.includes('受惊')) {
        state.pushToast('⚡ 你处于【受惊】状态，首轮结束前无法使用反应！', 'error');
        return false;
      }
      if (me?.slowedActive) {
        state.pushToast('🐢 你处于【缓慢术】影响下，无法使用反应！', 'error');
        return false;
      }
      if (eco.reactions <= 0) {
        state.pushToast('🚫 本轮反应已用尽，无法执行此行动！', 'error');
        return false;
      }
      state.spendTurnEconomy(myId, 'reaction', -1);
      return true;
    }

    // Standard action (with Extra Attack support for Lv.5+ martials)
    if (opts?.isWeaponAttack && state.extraAttacksRemaining > 0) {
      set({ extraAttacksRemaining: state.extraAttacksRemaining - 1, attackedThisTurn: true });
      return true;
    }
    if (eco.actions <= 0) {
      state.pushToast('🚫 本回合标准动作已用尽，无法执行此行动！', 'error');
      return false;
    }
    state.spendTurnEconomy(myId, 'action', -1);
    if (opts?.isWeaponAttack) {
      const totalAttacks = getMulticlassExtraAttackCount5e(state.character);
      set({
        attackedThisTurn: true,
        ...(totalAttacks > 1 ? { extraAttacksRemaining: totalAttacks - 1 } : {}),
      });
    }
    return true;
  },

  triggerClassResource: async (res, opts) => {
    const state = get();
    const { character, combat, battleMap } = state;
    if (res.current <= 0) {
      state.pushToast(`【${res.name}】次数已用尽，请先短休或长休恢复`, 'warn');
      return;
    }

    // Infer effectKind & actionCost gracefully for legacy saved characters too
    const inferredKind =
      res.effectKind ||
      (res.name.includes('回气')
        ? 'secondWind'
        : res.name.includes('动作如潮')
          ? 'actionSurge'
          : res.name.includes('狂暴')
            ? 'rage'
            : res.name.includes('诗人激励')
              ? 'bardicInspiration'
              : res.name.includes('圣疗')
                ? 'layOnHands'
                : res.name.includes('引导神力')
                  ? 'channelDivinity'
                  : res.name.includes('荒野形态')
                    ? 'wildShape'
                    : res.name.includes('气点')
                      ? 'ki'
                      : res.name.includes('术法点')
                        ? 'sorceryPoints'
                        : res.name.includes('奥术回想')
                          ? 'arcaneRecovery'
                          : 'custom');

    const inferredCost: ActionCostType =
      res.actionCost ||
      (inferredKind === 'actionSurge' || inferredKind === 'arcaneRecovery'
        ? 'free'
        : inferredKind === 'layOnHands' ||
            inferredKind === 'channelDivinity' ||
            inferredKind === 'wildShape'
          ? 'action'
          : 'bonus');

    const myId = state.findMyPcCombatantId();
    const myCombatant = myId ? combat.combatants.find((c) => c.id === myId) : undefined;
    const lockedTarget = state.selectedTargetId
      ? combat.combatants.find((c) => c.id === state.selectedTargetId)
      : undefined;

    // Pre-validate Bardic Inspiration (must target 1 ally OTHER than self within 60ft) BEFORE spending action/resource!
    if (inferredKind === 'bardicInspiration') {
      if (!lockedTarget) {
        state.pushToast('🎵 请先在目标栏锁定 1 名 60 尺内的盟友（除自身外），再赋予诗人激励！', 'warn');
        return;
      }
      if (myCombatant) {
        const disp = validateTargetDisposition5e({
          actionName: '诗人激励',
          actor: myCombatant,
          target: lockedTarget,
          disposition: 'ally_other',
          allowDeadTarget: false,
        });
        if (!disp.ok) {
          state.pushToast(`🚫 ${disp.reason}`, 'error');
          return;
        }
        const rangeRes = evaluateActionRange5e({
          attacker: myCombatant,
          target: lockedTarget,
          battleMap,
          combatants: combat.combatants,
          range: { kind: 'ranged', normalFt: 60 },
          isAttackRoll: false,
        });
        if (rangeRes.status === 'out_of_range') {
          state.pushToast(`🚫 超出范围：${rangeRes.reason}`, 'error');
          return;
        }
      } else if (lockedTarget.type === 'monster') {
        state.pushToast(`🚫 诗人激励仅可赋予盟友，不能对敌对单位【${lockedTarget.name}】使用`, 'error');
        return;
      }
    }

    // Pre-validate Lay on Hands (ally-only, 5ft touch, custom amount or 5pt cure poison) BEFORE spending action/resource!
    let spendAmount = 1;
    if (inferredKind === 'layOnHands') {
      if (opts?.curePoison) {
        if (res.current < 5) {
          state.pushToast('🚫 解除中毒/疾病需要消耗 5 点圣疗池，当前点数不足！', 'error');
          return;
        }
        spendAmount = 5;
      } else {
        const reqAmt = opts?.amount !== undefined ? Math.max(1, Math.floor(opts.amount)) : Math.min(5, res.current);
        if (reqAmt > res.current) {
          state.pushToast(`🚫 圣疗池剩余仅 ${res.current} 点，无法消耗 ${reqAmt} 点！`, 'error');
          return;
        }
        spendAmount = reqAmt;
      }

      if (lockedTarget && lockedTarget.id !== myId) {
        if (myCombatant) {
          const disp = validateTargetDisposition5e({
            actionName: '圣疗术',
            actor: myCombatant,
            target: lockedTarget,
            disposition: 'ally',
            allowDeadTarget: true,
          });
          if (!disp.ok) {
            state.pushToast(`🚫 ${disp.reason}`, 'error');
            return;
          }
          const rangeRes = evaluateActionRange5e({
            attacker: myCombatant,
            target: lockedTarget,
            battleMap,
            combatants: combat.combatants,
            range: { kind: 'melee', normalFt: 5 },
            isAttackRoll: false,
          });
          if (rangeRes.status === 'out_of_range') {
            state.pushToast(`🚫 圣疗术须触及目标（5 尺内）：${rangeRes.reason}`, 'error');
            return;
          }
        } else if (lockedTarget.type === 'monster') {
          state.pushToast(`🚫 圣疗术仅可治疗盟友或自身，不能对敌对单位【${lockedTarget.name}】使用`, 'error');
          return;
        }
      }
    }

    // Pre-validate Arcane Recovery (Wizard): ensure at least 1 expended slot <= 5th level exists!
    if (inferredKind === 'arcaneRecovery') {
      const budget = Math.ceil(character.level / 2);
      const hasExpendedEligible = ([5, 4, 3, 2, 1] as SpellLevel[]).some(
        (lvl) => lvl <= budget && character.spellSlots[lvl] && character.spellSlots[lvl].used > 0
      );
      if (!hasExpendedEligible) {
        state.pushToast(
          `✨ 当前没有可恢复的已消耗法术位（上限 ${budget} 环总和且单环 ≤ 5 环），无需消耗奥术回想`,
          'warn'
        );
        return;
      }
    }

    // Druid Wild Shape: open Beast Form Picker Modal BEFORE spending action/resource!
    if (inferredKind === 'wildShape') {
      set({ wildShapeModalOpen: true });
      return;
    }

    // Strictly enforce action economy lock in combat!
    if (!state.tryConsumeMyAction(inferredCost)) {
      return;
    }

    state.updateCharacter((prev) => ({
      ...prev,
      resources: prev.resources.map((r) =>
        r.id === res.id ? { ...r, current: Math.max(0, r.current - spendAmount) } : r
      ),
    }));

    const socket = getSocket();

    if (inferredKind === 'secondWind') {
      const expr = `1d10+${character.level}`;
      const entry = await state.rollDice({
        expression: expr,
        label: '战士回气（附赠动作回血）',
        advantage: 'normal',
        senderOverride: character.name,
        consumeInspiration: false,
      });
      if (entry?.roll) {
        const heal = entry.roll.total;
        const beforeHp = get().character.hp.current;
        const maxHp = get().character.hp.max;
        const afterHp = Math.min(maxHp, beforeHp + heal);
        state.updateCharacter((prev) => ({
          ...prev,
          hp: { ...prev.hp, current: afterHp },
        }));
        state.pushToast(
          afterHp > beforeHp
            ? `✨ 回气投出 ${heal}！HP 自动回复：${beforeHp} → ${afterHp}/${maxHp}`
            : `✨ 回气投出 ${heal}（当前生命值已满 ${maxHp}/${maxHp}）`,
          'gold'
        );
      }
      return;
    }

    if (inferredKind === 'actionSurge') {
      if (myId) state.spendTurnEconomy(myId, 'action', 1);
      socket.emit('log:system-note', {
        title: '动作如潮！',
        content: `${character.name} 发动【动作如潮】，本回合立刻获得 +1 额外标准动作！`,
      });
      state.pushToast('⚡ 动作如潮发动！本回合标准动作 +1！', 'gold');
      return;
    }

    if (inferredKind === 'bardicInspiration' && lockedTarget) {
      const die = getBardInspirationDie(character.level);
      socket.emit(
        'combat:grant-bardic-inspiration',
        { targetCombatantId: lockedTarget.id, die, fromName: character.name },
        (ack: { ok: boolean; error?: string }) => {
          if (ack?.ok) {
            state.pushToast(`🎵 已向【${lockedTarget.name}】赋予 1d${die} 诗人激励骰！`, 'gold');
          } else if (ack?.error) {
            state.pushToast(`🚫 ${ack.error}`, 'error');
          }
        }
      );
      return;
    }

    if (inferredKind === 'layOnHands') {
      if (opts?.curePoison) {
        if (lockedTarget && lockedTarget.id !== myId) {
          socket.emit('combat:apply-target-effect', {
            targetCombatantId: lockedTarget.id,
            kind: 'remove_condition',
            condition: '中毒',
            effectName: '圣疗术（解毒）',
            sourceName: character.name,
          });
          state.pushToast(`✨ 已消耗 5 点圣疗池解除【${lockedTarget.name}】的中毒状态！`, 'gold');
        } else {
          state.updateCharacter((prev) => ({
            ...prev,
            conditions: (prev.conditions || []).filter((c) => c !== '中毒'),
          }));
          socket.emit('log:system-note', {
            title: '圣疗术（解毒）',
            content: `${character.name} 消耗 5 点圣疗池解除了自身的【中毒】状态！`,
          });
          state.pushToast('✨ 已消耗 5 点圣疗池解除自身【中毒】状态！', 'gold');
        }
        return;
      }

      if (lockedTarget && lockedTarget.id !== myId) {
        socket.emit('combat:apply-target-effect', {
          targetCombatantId: lockedTarget.id,
          kind: 'heal',
          amount: spendAmount,
          effectName: '圣武士圣疗术',
          sourceName: character.name,
        });
        state.pushToast(`✨ 圣疗术：已为【${lockedTarget.name}】恢复 ${spendAmount} 点生命值！`, 'gold');
      } else {
        const before = get().character.hp.current;
        const after = Math.min(get().character.hp.max, before + spendAmount);
        state.updateCharacter((prev) => ({
          ...prev,
          hp: { ...prev.hp, current: after },
        }));
        socket.emit('log:system-note', {
          title: '圣疗术',
          content: `${character.name} 消耗 ${spendAmount} 点圣疗池恢复了 ${spendAmount} 点生命值（HP ${before} → ${after}）！`,
        });
        state.pushToast(`✨ 圣疗术生效：HP ${before} → ${after}！`, 'gold');
      }
      return;
    }

    if (inferredKind === 'rage') {
      state.updateCharacter((prev) => {
        const setCond = new Set<string>(prev.conditions || []);
        setCond.add('狂暴');
        setCond.delete('专注');
        return {
          ...prev,
          concentrating: false,
          concentrationSpell: '',
          conditions: Array.from(setCond),
        };
      });
      socket.emit('log:system-note', {
        title: '野蛮人狂暴！',
        content: `${character.name} 消耗附赠动作进入【狂暴】：钝击/穿刺/挥砍伤害抗性（自动半伤），力量近战伤害自动 +${character.level >= 16 ? 4 : character.level >= 9 ? 3 : 2}，力量检定与豁免优势！（已自动中断专注）`,
      });
      state.pushToast('🔥 已进入【狂暴】状态（物理抗性 + 近战力量加伤自动生效）！', 'gold');
      return;
    }

    if (inferredKind === 'channelDivinity') {
      const pb = character.proficiencyBonusOverride ?? calcProficiencyBonus(character.level);
      const wisMod = calcAbilityMod(character.abilities.wis);
      const dc = 8 + pb + wisMod;
      socket.emit('log:system-note', {
        title: '引导神力',
        content: `${character.name} 发动【引导神力】（驱散不死生物 / 领域神力 · 感知豁免 DC ${dc}）！`,
      });
      state.pushToast(`✨ 引导神力发动（豁免 DC ${dc}）`, 'gold');
      return;
    }

    if (inferredKind === 'arcaneRecovery') {
      if (character.arcaneRecoveryUsed) {
        state.pushToast('⚠️ 本次长休内已使用过【奥术回想/自然复苏】，须长休后恢复！', 'warn');
        // Refund the resource decrement that occurred above
        state.updateCharacter((prev) => ({
          ...prev,
          resources: prev.resources.map((r) =>
            r.id === res.id ? { ...r, current: Math.min(r.max, r.current + 1) } : r
          ),
        }));
        return;
      }
      let remainingBudget = Math.ceil(character.level / 2);
      const recoveredDesc: string[] = [];
      state.updateCharacter((prev) => {
        const nextSlots = { ...prev.spellSlots };
        ([5, 4, 3, 2, 1] as SpellLevel[]).forEach((lvl) => {
          let used = nextSlots[lvl]?.used || 0;
          let count = 0;
          while (used > 0 && remainingBudget >= lvl) {
            used -= 1;
            remainingBudget -= lvl;
            count += 1;
          }
          if (count > 0) {
            nextSlots[lvl] = { ...nextSlots[lvl], used };
            recoveredDesc.push(`${lvl}环×${count}`);
          }
        });
        return { ...prev, spellSlots: nextSlots, arcaneRecoveryUsed: true };
      });
      socket.emit('log:system-note', {
        title: '奥术回想',
        content: `${character.name} 发动【奥术回想】，自动恢复了法术位：${recoveredDesc.join('、') || '无'}！`,
      });
      state.pushToast(`✨ 奥术回想生效：已恢复 ${recoveredDesc.join('、')}！`, 'gold');
      return;
    }

    if (res.name.includes('不屈')) {
      await state.rollDice({
        expression: '1d20',
        label: '战士不屈 · 豁免重掷（须使用新结果）',
        advantage: 'normal',
        senderOverride: character.name,
        consumeInspiration: false,
      });
      state.pushToast('🔥 已发动【不屈】重掷豁免！', 'gold');
      return;
    }

    // Custom resource: auto-detect any dice expression in name/description (e.g. "1d8+2" or "2d6")
    const combinedText = `${res.name} ${res.description || ''}`;
    const diceMatch = /(\d+d\d+(?:[+-](?:\d+|等级))?)/i.exec(combinedText);
    if (diceMatch) {
      const expr = diceMatch[1].replace(/等级/g, String(character.level));
      await state.rollDice({
        expression: expr,
        label: `发动【${res.name}】`,
        advantage: 'normal',
        senderOverride: character.name,
        consumeInspiration: false,
      });
      return;
    }

    socket.emit('log:system-note', {
      title: `发动职业特性 · ${res.name}`,
      content: `${character.name} 消耗 1 次【${res.name}】${res.description ? `：${res.description}` : ''}`,
    });
  },

  canAffordFeatureAction: (act) => {
    const state = get();
    const { character } = state;

    const incap = isCombatantIncapacitated(character.conditions || [], character.hp.current);
    if (incap.incapacitated) {
      return { ok: false, reason: incap.reason };
    }

    const needsAtk = Boolean(
      act.requiresAttackActionThisTurn ||
        act.id === 'monk-flurry' ||
        act.id === 'monk-martial-strike'
    );
    if (
      needsAtk &&
      state.role === 'PL' &&
      state.combat.activeTurnIndex >= 0 &&
      !state.attackedThisTurn
    ) {
      return { ok: false, reason: '须先执行攻击动作后方可触发' };
    }

    if (!state.canAffordMyAction(act.actionCost)) {
      const lbl =
        act.actionCost === 'bonus'
          ? '附赠动作'
          : act.actionCost === 'reaction'
            ? '反应'
            : '标准动作';
      return { ok: false, reason: `本回合${lbl}不足` };
    }

    if (act.resourceNameMatch) {
      const need = act.resourceCost ?? 1;
      const found = character.resources.find((r) => r.name.includes(act.resourceNameMatch!));
      if (!found || found.current < need) {
        return { ok: false, reason: `${act.resourceNameMatch}不足` };
      }
    }

    if (act.spellSlotLevel) {
      const lvl = act.spellSlotLevel;
      const reg = character.spellSlots[lvl];
      const hasReg = Boolean(reg && reg.used < reg.max);
      const hasPact =
        character.pactSlots.max > 0 &&
        character.pactSlots.used < character.pactSlots.max &&
        character.pactSlots.level >= lvl;
      if (!hasReg && !hasPact) {
        return { ok: false, reason: `${lvl}环法术位不足` };
      }
    }

    return { ok: true };
  },

  triggerFeatureAction: async (act) => {
    const state = get();
    const { character, combat, battleMap } = state;

    // Infer triggerMode even for legacy saved characters!
    const inferredMode =
      act.triggerMode ||
      (['bm-trip-attack', 'bm-disarming-attack', 'bm-menacing-attack', 'pal-divine-smite', 'monk-stunning-strike', 'rng-colossus-slayer', 'rog-sneak-attack'].includes(act.id)
        ? 'on_hit'
        : act.id === 'bm-precision-attack'
          ? 'on_miss'
          : ['monk-flurry', 'monk-martial-strike', 'barb-frenzy-atk', 'bm-riposte'].includes(act.id)
            ? 'strike_queue'
            : ['monk-patient-defense', 'barb-reckless', 'pal-sacred-weapon'].includes(act.id)
              ? 'self_buff'
              : act.id === 'pal-vow-enmity'
                ? 'target_debuff'
                : act.id === 'clr-turn-undead' || act.id === 'race-dragonborn-breath'
                  ? 'aoe_save'
                  : 'utility');

    // Strict 5e trigger timing: On-Hit / On-Miss riders MUST fire from the Hit/Miss Confirmation Strip!
    if (inferredMode === 'on_hit') {
      state.pushToast(
        `⚔️ 【${act.name}】需在武器/徒手命中后触发：请先掷命中检定，命中后在上方绿色确认条一键附加！`,
        'warn'
      );
      return;
    }
    if (inferredMode === 'on_miss') {
      state.pushToast(
        `🎯 【${act.name}】需在攻击未命中时触发：失手后在上方确认条点击「精准攻击」补救命中！`,
        'warn'
      );
      return;
    }

    const incap = isCombatantIncapacitated(character.conditions || [], character.hp.current);
    if (incap.incapacitated) {
      state.pushToast(`🚫 ${incap.reason}，无法发动职业特技！`, 'error');
      return;
    }

    const check = state.canAffordFeatureAction(act);
    if (!check.ok) {
      state.pushToast(`🚫 无法发动【${act.name}】：${check.reason}`, 'error');
      return;
    }

    const myId = state.findMyPcCombatantId();
    const myCombatant = myId ? combat.combatants.find((c) => c.id === myId) : undefined;
    const pb = character.proficiencyBonusOverride ?? calcProficiencyBonus(character.level);
    const socket = getSocket();

    // Infer disposition & range even for legacy saved feature actions!
    const inferredDisp =
      act.targetDisposition ||
      (act.id === 'bm-rally' || act.id === 'bm-commanders-strike'
        ? 'ally_other'
        : [
              'pal-vow-enmity',
              'bard-cutting-words',
              'clr-warding-flare',
              'bm-riposte',
              'bm-feinting-attack',
            ].includes(act.id)
          ? 'enemy'
          : undefined);

    const inferredRangeFt =
      act.rangeFt ??
      (act.id === 'bm-rally' || act.id === 'bm-commanders-strike' || act.id === 'bard-cutting-words'
        ? 60
        : act.id === 'clr-warding-flare'
          ? 30
          : act.id === 'pal-vow-enmity'
            ? 10
            : act.id === 'bm-feinting-attack'
              ? 5
              : act.id === 'bm-riposte'
                ? getCharacterMeleeReachFt(character)
                : undefined);

    // Pre-validate single-target disposition & range BEFORE spending resources!
    const requiresLockedTarget = Boolean(
      inferredMode === 'target_debuff' ||
        inferredDisp === 'ally_other' ||
        act.id === 'bard-cutting-words' ||
        act.id === 'clr-warding-flare' ||
        act.id === 'bm-riposte' ||
        act.id === 'bm-feinting-attack'
    );
    const lockedSingleTarget = state.selectedTargetIds[0]
      ? combat.combatants.find((c) => c.id === state.selectedTargetIds[0])
      : undefined;

    if (requiresLockedTarget) {
      if (state.selectedTargetIds.length !== 1 || !lockedSingleTarget) {
        const who = inferredDisp === 'ally_other' ? '除自身外的盟友' : '敌对目标';
        state.pushToast(`🚫 【${act.name}】须先锁定且仅锁定 1 名${who}！`, 'error');
        return;
      }
      if (inferredDisp && myCombatant) {
        const dispRes = validateTargetDisposition5e({
          actionName: act.name,
          actor: myCombatant,
          target: lockedSingleTarget,
          disposition: inferredDisp,
          allowDeadTarget: false,
        });
        if (!dispRes.ok) {
          state.pushToast(`🚫 ${dispRes.reason}`, 'error');
          return;
        }
      }
      if (inferredRangeFt && myCombatant) {
        const rangeRes = evaluateActionRange5e({
          attacker: myCombatant,
          target: lockedSingleTarget,
          battleMap,
          combatants: combat.combatants,
          range: {
            kind: inferredRangeFt <= 10 ? 'melee' : 'ranged',
            normalFt: inferredRangeFt,
          },
          isAttackRoll: false,
        });
        if (rangeRes.status === 'out_of_range') {
          state.pushToast(`🚫 超出范围：${rangeRes.reason}`, 'error');
          return;
        }
      }
    }

    // Cleric Turn Undead 30ft AoE Aura: launch interactive map AoE overlay if map tokens exist!
    if (inferredMode === 'aoe_save' && act.id === 'clr-turn-undead') {
      const dcMod = character.spellcastingAbility
        ? calcAbilityMod(character.abilities[character.spellcastingAbility])
        : calcAbilityMod(character.abilities.wis);
      const saveDc = 8 + pb + dcMod;
      const executeTurnUndead = (targetIds: string[]) => {
        if (!get().tryConsumeMyAction(act.actionCost)) return;
        if (act.resourceNameMatch) {
          const need = act.resourceCost ?? 1;
          get().updateCharacter((prev) => ({
            ...prev,
            resources: prev.resources.map((r) =>
              r.name.includes(act.resourceNameMatch!)
                ? { ...r, current: Math.max(0, r.current - need) }
                : r
            ),
          }));
        }
        if (targetIds.length > 0) {
          socket.emit(
            'combat:turn-undead',
            {
              casterName: character.name,
              clericLevel: character.level,
              saveDc,
              targetCombatantIds: targetIds,
            },
            (res: { ok: boolean; turned?: string[]; destroyed?: string[]; ignored?: string[] }) => {
              if (res?.ok) {
                const msgParts = [];
                if (res.destroyed?.length) msgParts.push(`摧毁 ${res.destroyed.length} 只`);
                if (res.turned?.length) msgParts.push(`驱散 ${res.turned.length} 只`);
                if (res.ignored?.length) msgParts.push(`跳过 ${res.ignored.length} 只非不死`);
                get().pushToast(
                  `☀️ 驱散不死生物（DC ${saveDc}）：${msgParts.join('，') || '无不死生物豁免失败'}`,
                  'gold'
                );
              }
            }
          );
        } else {
          socket.emit('log:system-note', {
            title: '驱散不死生物',
            content: `${character.name} 发动【驱散不死生物】（自身 30 尺半径，仅对不死生物生效，感知豁免 DC ${saveDc}）。`,
          });
        }
      };

      const hasMapTok = Boolean(battleMap && battleMap.tokens.length > 0);
      if (hasMapTok) {
        set({
          activeTab: 'map',
          aoePlacement: {
            id: `aoe-turn-${Date.now()}`,
            label: '驱散不死生物 (自身 30尺半径)',
            shape: 'aura',
            sizeFt: act.aoeRadiusFt || 30,
            castRangeFt: 0,
            originMode: 'self',
            actorCombatantId: myId,
            actorName: character.name,
            excludeCaster: true,
            dispositionFilter: 'enemy',
            onConfirm: executeTurnUndead,
          },
        });
        state.pushToast('🗺️ 请在战棋地图确认 30 尺驱散光环范围（左键确认 / Esc 取消）', 'gold');
        return;
      }
      executeTurnUndead(state.selectedTargetIds);
      return;
    }

    // Dragonborn Breath Weapon (15ft Cone AoE · DEX Save · scaling 2d6 -> 5d6)
    if (inferredMode === 'aoe_save' && act.id === 'race-dragonborn-breath') {
      const conMod = calcAbilityMod(character.abilities.con);
      const saveDc = 8 + pb + conMod;
      const dmgExpr = getDragonbornBreathDice5e(character.level);
      const breathElement = getDragonbornElement5e(character.featuresAndNotes);
      const breathSaveAbility = breathElement === '寒冷' || breathElement === '毒素' ? 'con' : 'dex';
      const executeBreath = (targetIds: string[]) => {
        if (!get().tryConsumeMyAction(act.actionCost)) return;
        if (act.resourceNameMatch) {
          const need = act.resourceCost ?? 1;
          get().updateCharacter((prev) => ({
            ...prev,
            resources: prev.resources.map((r) =>
              r.name.includes(act.resourceNameMatch!)
                ? { ...r, current: Math.max(0, r.current - need) }
                : r
            ),
          }));
        }
        if (targetIds.length > 0) {
          socket.emit('combat:initiate-save', {
            sourceName: character.name,
            effectName: `龙裔吐息 · ${breathElement}（15尺锥形）`,
            targetCombatantIds: targetIds,
            saveAbility: breathSaveAbility,
            saveDc,
            damageExpr: dmgExpr,
            damageType: breathElement,
            saveHalfOnSuccess: true,
          });
          get().pushToast(
            `🐉 ${breathElement}龙息喷吐！已对 15 尺锥形内 ${targetIds.length} 个目标发起${breathSaveAbility === 'con' ? '体质' : '敏捷'}豁免 (DC ${saveDc}，${dmgExpr} ${breathElement}，过半伤)！`,
            'gold'
          );
        } else {
          socket.emit('log:system-note', {
            title: '龙裔吐息',
            content: `${character.name} 喷吐 15 尺锥形${breathElement}龙息（${breathSaveAbility === 'con' ? '体质' : '敏捷'}豁免 DC ${saveDc}，${dmgExpr} ${breathElement}伤害，成功减半）。`,
          });
        }
      };

      const hasMapTok = Boolean(battleMap && battleMap.tokens.length > 0);
      if (hasMapTok) {
        set({
          activeTab: 'map',
          aoePlacement: {
            id: `aoe-breath-${Date.now()}`,
            label: `龙裔吐息 (15尺锥形 · ${dmgExpr})`,
            shape: 'cone',
            sizeFt: 15,
            castRangeFt: 0,
            originMode: 'self',
            actorCombatantId: myId,
            actorName: character.name,
            excludeCaster: true,
            dispositionFilter: 'any',
            onConfirm: executeBreath,
          },
        });
        state.pushToast('🐉 请在战棋地图旋转瞄准 15 尺龙息锥形范围（左键确认 / Esc 取消）', 'gold');
        return;
      }
      executeBreath(state.selectedTargetIds);
      return;
    }

    // Consume action economy & resources
    if (!state.tryConsumeMyAction(act.actionCost)) return;

    if (act.resourceNameMatch) {
      const need = act.resourceCost ?? 1;
      state.updateCharacter((prev) => ({
        ...prev,
        resources: prev.resources.map((r) =>
          r.name.includes(act.resourceNameMatch!)
            ? { ...r, current: Math.max(0, r.current - need) }
            : r
        ),
      }));
    }

    if (act.spellSlotLevel) {
      const lvl = act.spellSlotLevel as SpellLevel;
      const reg = state.character.spellSlots[lvl];
      const hasReg = Boolean(reg && reg.used < reg.max);
      if (hasReg) {
        state.updateCharacter((prev) => ({
          ...prev,
          spellSlots: {
            ...prev.spellSlots,
            [lvl]: { ...prev.spellSlots[lvl], used: prev.spellSlots[lvl].used + 1 },
          },
        }));
      } else {
        state.updateCharacter((prev) => ({
          ...prev,
          pactSlots: { ...prev.pactSlots, used: prev.pactSlots.used + 1 },
        }));
      }
    }

    if (act.grantMovement && myId) {
      state.spendTurnEconomy(myId, 'movement', character.speed || 30);
    }
    if ((act.id === 'rogue-cunning-disengage' || act.id === 'monk-step-wind') && myId) {
      socket.emit('combat:set-turn-flags', { combatantId: myId, disengaged: true });
    }

    // ---- STRIKE QUEUE FEATURES (Monk Flurry x2, Martial Arts Strike x1, Frenzy x1, Riposte x1) ----
    if (inferredMode === 'strike_queue') {
      const isUnarmed = Boolean(act.isUnarmedStrike || act.id === 'monk-flurry' || act.id === 'monk-martial-strike');
      const count = act.strikeCount ?? (act.id === 'monk-flurry' ? 2 : 1);

      if (isUnarmed) {
        const ma = getMonkUnarmedDamageExpr(character.level, character.abilities.str, character.abilities.dex);
        const atkBonus = ma.abilityMod + pb + (state.activeCombatBuffs.sacredWeaponActive ? Math.max(1, calcAbilityMod(character.abilities.cha)) : 0);
        set({
          activeStrikeQueue: {
            id: `sq-${Date.now()}`,
            kind: act.id === 'monk-flurry' ? 'monk_flurry' : 'monk_martial',
            label: act.id === 'monk-flurry' ? '疾风连击 · 徒手打击' : '武艺 · 附赠徒手打击',
            remaining: count,
            total: count,
            attackBonus: atkBonus,
            damageExpr: ma.damageExpr,
            damageType: '钝击',
            range: { kind: 'melee', normalFt: 5 },
            isMelee: true,
            isWeaponAttack: true,
            isUnarmed: true,
          },
        });
        socket.emit('log:system-note', {
          title: act.name,
          content: `${character.name} 发动【${act.name}】，解锁 ${count} 次武艺徒手打击（命中 ${formatSigned(atkBonus)}，伤害 ${ma.damageExpr} 钝击）！`,
        });
        state.pushToast(`👊 【${act.name}】已激活 ${count} 次徒手打击队列！锁定 5 尺内目标并点击上方「掷命中」！`, 'gold');
        return;
      }

      // Weapon-based Strike Queue (Barbarian Frenzy / Fighter Riposte)
      const melee = character.attacks.find((a) => a.attackType === 'melee') || character.attacks[0];
      const baseAbMod =
        melee && melee.ability !== 'spell'
          ? calcAbilityMod(character.abilities[melee.ability])
          : calcAbilityMod(character.abilities.str);
      const sacredBonus = state.activeCombatBuffs.sacredWeaponActive
        ? Math.max(1, calcAbilityMod(character.abilities.cha))
        : 0;
      const atkBonus = baseAbMod + (melee?.proficient !== false ? pb : 0) + (melee?.extraAtkBonus || 0) + sacredBonus;
      const rageBonus =
        (character.conditions || []).includes('狂暴') && melee?.ability === 'str'
          ? getBarbarianRageDamageBonus(character.level)
          : 0;
      const dmgMod = (melee?.addAbilityToDamage !== false ? baseAbMod : 0) + rageBonus;
      const dmgExpr = `${melee?.damageExpr || '1d8'}${dmgMod !== 0 ? formatSigned(dmgMod) : ''}`;
      const supDie = getSuperiorityDie(character.level);

      set({
        activeStrikeQueue: {
          id: `sq-${Date.now()}`,
          kind: act.id === 'bm-riposte' ? 'riposte' : 'frenzy',
          label: act.id === 'bm-riposte' ? `反击 · ${melee?.name || '近战武器'}` : `狂热附赠 · ${melee?.name || '近战武器'}`,
          remaining: count,
          total: count,
          attackBonus: atkBonus,
          damageExpr: dmgExpr,
          damageType: melee?.damageType || '挥砍',
          range: melee ? inferAttackRangeFt(melee) : { kind: 'melee', normalFt: 5 },
          isMelee: true,
          isWeaponAttack: true,
          autoAttachRider:
            act.id === 'bm-riposte'
              ? { label: '反击卓越骰', extraDice: `1d${supDie}` }
              : undefined,
        },
      });
      socket.emit('log:system-note', {
        title: act.name,
        content: `${character.name} 发动【${act.name}】，解锁 ${count} 次近战武器攻击（先掷命中，命中后掷伤害）！`,
      });
      state.pushToast(`⚔️ 【${act.name}】已就绪！请在上方队列条点击「掷命中」！`, 'gold');
      return;
    }

    // ---- SELF-BUFF FEATURES (Patient Defense, Reckless Attack, Sacred Weapon) ----
    if (inferredMode === 'self_buff') {
      if (act.id === 'monk-patient-defense') {
        state.updateCharacter((prev) => ({
          ...prev,
          conditions: Array.from(new Set([...(prev.conditions || []), '回避'])),
        }));
        socket.emit('log:system-note', {
          title: '忍耐防御 (附赠回避)',
          content: `${character.name} 消耗 1 附赠动作 + 1 气点进入【回避】状态：下回合前对其攻击自动劣势，敏捷豁免自动优势！`,
        });
        state.pushToast('🛡️ 忍耐防御生效：已自动挂上【回避】状态！', 'gold');
        return;
      }
      if (act.id === 'barb-reckless') {
        set((s) => ({
          activeCombatBuffs: { ...s.activeCombatBuffs, recklessAttackTurn: true },
        }));
        if (myId) {
          socket.emit('combat:set-turn-flags', {
            combatantId: myId,
            recklessUntilNextTurn: true,
          });
        }
        socket.emit('log:system-note', {
          title: '鲁莽攻击 (Reckless Attack)',
          content: `${character.name} 宣告【鲁莽攻击】：本回合所有近战力量攻击自动获得优势（直到下回合开始，敌人对你攻击优势）！`,
        });
        state.pushToast('🔥 鲁莽攻击已开启：本回合近战力量攻击自动优势！', 'gold');
        return;
      }
      if (act.id === 'pal-sacred-weapon') {
        const chaBonus = Math.max(1, calcAbilityMod(character.abilities.cha));
        set((s) => ({
          activeCombatBuffs: { ...s.activeCombatBuffs, sacredWeaponActive: true },
        }));
        socket.emit('log:system-note', {
          title: '神圣武器 (Sacred Weapon)',
          content: `${character.name} 发动【神圣武器】：1 分钟内武器攻击命中检定自动 +${chaBonus}（魅力调整值）并散发强光！`,
        });
        state.pushToast(`✨ 神圣武器激活：武器命中自动 +${chaBonus}！`, 'gold');
        return;
      }
    }

    // ---- TARGET-DEBUFF FEATURES (Paladin Vow of Enmity) ----
    if (inferredMode === 'target_debuff' && act.id === 'pal-vow-enmity') {
      const target = combat.combatants.find((c) => c.id === state.selectedTargetIds[0]);
      if (target) {
        set((s) => ({
          activeCombatBuffs: { ...s.activeCombatBuffs, vowOfEnmityTargetId: target.id },
        }));
        socket.emit('log:system-note', {
          title: '仇敌誓言 (Vow of Enmity)',
          content: `${character.name} 对【${target.name}】立下【仇敌誓言】：1 分钟内对其所有攻击检定自动获得优势！`,
        });
        state.pushToast(`⚔️ 已对【${target.name}】立下仇敌誓言：对其攻击自动优势！`, 'gold');
      }
      return;
    }

    // ---- UTILITY / ROLL FEATURES (Cunning Action Hide, Deflect Missiles, Cutting Words, Lucky, etc.) ----
    if (act.rollExpr === 'STEALTH') {
      const bonus = getCharacterSkillBonus5e(character, 'stealth').bonus;
      const eqDerived = computeEquipmentDerivedStats5e(character);
      const hasCloak = (character.inventory || []).some(
        (i) => i.equipped && (!i.requiresAttunement || i.attuned) && /精灵斗篷/.test(i.name)
      );
      const stealthAdv: AdvantageMode =
        hasCloak && !eqDerived.stealthDisadvantage
          ? 'advantage'
          : eqDerived.stealthDisadvantage && !hasCloak
            ? 'disadvantage'
            : state.defaultAdvantage;
      const reliableMin =
        hasReliableTalent5e(character) && (character.skills.stealth ?? 0) >= 1 ? 10 : undefined;
      if (myId) {
        socket.emit(
          'combat:hide-action',
          {
            combatantId: myId,
            stealthBonus: bonus,
            advantage: stealthAdv,
            reliableMinRoll: reliableMin,
            label: act.rollLabel || `${act.name}（隐匿检定）`,
          },
          (ack?: { ok?: boolean; hidden?: boolean; total?: number; maxPP?: number; error?: string }) => {
            if (ack?.ok) {
              state.pushToast(
                ack.hidden
                  ? `🥷 ${act.name}成功！隐匿值 ${ack.total} ≥ 敌方察觉 ${ack.maxPP ?? 10}（下次攻击优势）`
                  : `👀 ${act.name}未能瞒过敌人（隐匿值 ${ack.total} < 敌方察觉 ${ack.maxPP ?? 10}）`,
                ack.hidden ? 'gold' : 'info'
              );
            } else if (ack?.error) {
              state.pushToast(`🚫 ${ack.error}`, 'error');
            }
          }
        );
      } else {
        await state.rollDice({
          expression: `1d20${formatSigned(bonus)}`,
          label: act.rollLabel || `${act.name}（隐匿检定）`,
          advantage: stealthAdv,
          senderOverride: character.name,
          meta: reliableMin ? { reliableMinRoll: reliableMin } : undefined,
        });
      }
      return;
    }

    if (act.rollExpr) {
      const resolvedExpr = act.rollExpr
        .replace(/LVL/g, String(character.level))
        .replace(/DEX/g, String(calcAbilityMod(character.abilities.dex)))
        .replace(/STR/g, String(calcAbilityMod(character.abilities.str)))
        .replace(/WIS/g, String(calcAbilityMod(character.abilities.wis)))
        .replace(/CHA/g, String(calcAbilityMod(character.abilities.cha)))
        .replace(/\+-/g, '-');
      const entry = await state.rollDice({
        expression: resolvedExpr,
        label: act.rollLabel || act.name,
        advantage: 'normal',
        senderOverride: character.name,
        consumeInspiration: false,
      });
      if (act.id === 'bm-rally' && entry?.roll && lockedSingleTarget) {
        socket.emit('combat:apply-target-effect', {
          targetCombatantId: lockedSingleTarget.id,
          kind: 'temp_hp',
          amount: Math.max(1, entry.roll.total),
          effectName: '战技：鼓舞呐喊',
          sourceName: character.name,
        });
      }
      return;
    }

    socket.emit('log:system-note', {
      title: `发动特技 · ${act.name}`,
      content: `${character.name} 发动了【${act.name}】：${act.summary}`,
    });
  },

  syncClassFeatureKit: () => {
    const { character, updateCharacter, pushToast } = get();
    const kit = buildClassFeatureKit(
      character.className,
      character.level,
      character.subclass,
      character.abilities
    );
    const raceKit = buildRacialFeatureKit(character.race, character.level);
    const combinedRes = [...kit.resources, ...raceKit.resources];
    const combinedActs = [...kit.featureActions, ...raceKit.featureActions];
    updateCharacter((prev) => {
      const existingResPrefixes = new Set(prev.resources.map((r) => r.name.split(' ')[0]));
      const addedRes = combinedRes
        .filter((r) => !existingResPrefixes.has(r.name.split(' ')[0]))
        .map((r, i) => ({ ...r, id: `res-sync-${Date.now()}-${i}` }));

      const existingActIds = new Set((prev.featureActions || []).map((a) => a.id));
      const addedActs = combinedActs.filter((a) => !existingActIds.has(a.id));

      return {
        ...prev,
        resources: [...prev.resources, ...addedRes],
        featureActions: [...(prev.featureActions || []), ...addedActs],
      };
    });
    pushToast(
      `✨ 已按【Lv.${character.level} ${character.race} ${character.className}${character.subclass ? ` · ${character.subclass}` : ''}】同步全部 5e 职业与种族特技！`,
      'gold'
    );
  },
  setInspirationArmed: (inspirationArmed) => set({ inspirationArmed }),
  setCritAttack: (attackId, isCrit) =>
    set((s) => ({ critAttackIds: { ...s.critAttackIds, [attackId]: isCrit } })),

  pushToast: (message, tone = 'info') => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, message, tone }] }));
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 3600);
  },

  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  createRoom: (nickname, role, opts) => {
    return new Promise((resolve) => {
      const socket = getSocket();
      const { clientId } = get();
      safeSaveLocalStorage(LS_PROFILE, JSON.stringify({ nickname, role }));
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve({ ok: false, error: '连接超时，请检查服务端是否运行或稍后重试' });
        }
      }, 8000);
      socket.emit(
        'room:create',
        {
          nickname,
          role,
          clientId,
          roomPasscode: opts?.roomPasscode,
          dmPasscode: opts?.dmPasscode,
        },
        (res: { ok: boolean; error?: string; state?: ClientRoomState; sessionToken?: string }) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (res?.ok && res.state) {
            if (res.sessionToken) {
              saveStoredRoomAuth(res.state.roomCode, res.sessionToken, role);
            }
            const needBuild = role === 'PL' && !get().characterBuilt;
            set({
              nickname,
              role,
              activeTab: needBuild ? 'character' : 'map',
              lastPasscodes: {
                roomPasscode: opts?.roomPasscode,
                dmPasscode: opts?.dmPasscode,
              },
            });
            applyRoomSnapshot(res.state, set);
            reconcileCharacterFromRoomState(res.state, role, clientId, set);
            const url = new URL(window.location.href);
            url.searchParams.set('room', res.state.roomCode);
            window.history.replaceState({}, '', url.toString());
            if (!needBuild) {
              get().syncCharacterSummary();
            }
            resolve({ ok: true });
          } else {
            resolve({ ok: false, error: res?.error || '创建房间失败' });
          }
        }
      );
    });
  },

  joinRoom: (roomCode, nickname, role, opts) => {
    return new Promise((resolve) => {
      const socket = getSocket();
      const { clientId } = get();
      const normalizedCode = roomCode.trim().toUpperCase();
      const storedAuth = getStoredRoomAuth(normalizedCode);
      safeSaveLocalStorage(LS_PROFILE, JSON.stringify({ nickname, role }));
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve({ ok: false, error: '加入房间超时，请检查网络连接后重试' });
        }
      }, 8000);
      socket.emit(
        'room:join',
        {
          roomCode: normalizedCode,
          nickname,
          role,
          clientId,
          sessionToken: storedAuth?.sessionToken,
          roomPasscode: opts?.roomPasscode,
          dmPasscode: opts?.dmPasscode,
        },
        (res: {
          ok: boolean;
          error?: string;
          needRoomPasscode?: boolean;
          needDmPasscode?: boolean;
          state?: ClientRoomState;
          sessionToken?: string;
        }) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (res?.ok && res.state) {
            if (res.sessionToken) {
              saveStoredRoomAuth(res.state.roomCode, res.sessionToken, role);
            }
            const needBuild = role === 'PL' && !get().characterBuilt;
            set({
              nickname,
              role,
              activeTab: needBuild ? 'character' : 'map',
              lastPasscodes: {
                roomPasscode: opts?.roomPasscode,
                dmPasscode: opts?.dmPasscode,
              },
            });
            applyRoomSnapshot(res.state, set);
            reconcileCharacterFromRoomState(res.state, role, clientId, set);
            const url = new URL(window.location.href);
            url.searchParams.set('room', res.state.roomCode);
            window.history.replaceState({}, '', url.toString());
            if (!needBuild) {
              get().syncCharacterSummary();
            }
            resolve({ ok: true });
          } else {
            resolve({
              ok: false,
              error: res?.error || '加入房间失败',
              needRoomPasscode: res?.needRoomPasscode,
              needDmPasscode: res?.needDmPasscode,
            });
          }
        }
      );
    });
  },

  updateRoomSecurity: (patch) => {
    return new Promise((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          get().pushToast('更新房间安全设置超时', 'error');
          resolve(false);
        }
      }, 6000);
      getSocket().emit('room:update-security', patch, (res: { ok: boolean; error?: string }) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (res?.ok) {
          get().pushToast('🔒 房间安全设置已更新', 'gold');
          resolve(true);
        } else {
          get().pushToast(res?.error || '更新房间安全设置失败', 'error');
          resolve(false);
        }
      });
    });
  },

  startDemoSession: async () => {
    const res = await get().createRoom('试玩地下城主', 'DM');
    if (!res.ok) return res;
    const socket = getSocket();
    // Auto-load sample Goblin Ambush module, activate Scene 2 ambush map + tokens, and spawn a sample hero!
    socket.emit('dm:module-set', {
      module: SAMPLE_GOBLIN_MODULE,
      activeSceneId: 'scene-2-goblin-ambush',
    });
    socket.emit('dm:scene-activate', {
      sceneId: 'scene-2-goblin-ambush',
      switchMap: true,
      spawnPresetTokens: true,
    });
    socket.emit('token:add', {
      token: {
        name: '索林·橡木盾（示例战士）',
        kind: 'PC',
        faction: 'ally',
        x: 320,
        y: 416,
        sizeInCells: 1,
        color: '#38bdf8',
        isHidden: false,
      },
    });
    socket.emit('combat:add-combatant', {
      name: '索林·橡木盾（示例战士）',
      type: 'pc',
      hp: 28,
      maxHp: 28,
      ac: 18,
      initBonus: 2,
      initiative: 16,
    });
    get().pushToast(
      '✨ 已开启《翡翠林道伏击战》示例沙盒！可直接体验地图、掷骰、战斗栏或切到「DM 模组控制台」一键拉怪开战！',
      'gold'
    );
    return { ok: true };
  },

  retryConnection: () => {
    set({ reconnectingAttempt: 1, reconnectFailed: false });
    const socket = getSocket();
    if (!socket.connected) {
      socket.connect();
    }
  },

  optimisticMoveToken: (tokenId, x, y) => {
    set((s) => {
      if (!s.battleMap) return s;
      return {
        battleMap: {
          ...s.battleMap,
          tokens: s.battleMap.tokens.map((t) =>
            t.id === tokenId ? { ...t, x: Math.round(x), y: Math.round(y) } : t
          ),
        },
      };
    });
  },

  leaveRoom: (opts) => {
    if (!opts?.silent && get().roomCode) {
      getSocket().emit('room:leave');
    }
    const url = new URL(window.location.href);
    url.searchParams.delete('room');
    window.history.replaceState({}, '', url.toString());
    set({
      roomCode: null,
      roomSecurity: null,
      lastPasscodes: {},
      members: [],
      battleMap: null,
      combat: { round: 1, activeTurnIndex: -1, combatants: [] },
      logs: [],
      publishedHandouts: [],
      houseRules: { ...DEFAULT_ROOM_HOUSE_RULES },
      gameClock: { totalMinutes: 480 },
      ambientAudio: { presetId: 'none', playing: false, volume: 0.35 },
      activeGroupCheck: null,
      containers: [],
      quests: [],
      knownNpcs: [],
      sessionStats: { startedAt: Date.now(), byActor: {}, highlights: [] },
      neutralProvocations: [],
      trapPrompts: [],
      dmToolboxOpen: false,
      partyHubOpen: false,
      module: null,
      activeSceneId: null,
      activeHandout: null,
      lastPreLevelUpSnapshot: null,
      handoutHistoryOpen: false,
      concentrationPrompt: null,
      concentrationPrompts: [],
      pendingCheckRequests: [],
      requestCheckModalOpen: false,
      bestiaryModalOpen: false,
      dmOverrideTargetId: null,
      dmBuffTarget: null,
      roomSettingsOpen: false,
      wildShapeModalOpen: false,
      characterDrawerOpen: false,
      inspectedMonsterId: null,
      inspectedPlayerClientId: null,
      selectedTargetId: null,
      selectedTargetIds: [],
      activeSaveBatch: null,
      pendingHitAttack: null,
      activeStrikeQueue: null,
      activeCombatBuffs: {
        recklessAttackTurn: false,
        sacredWeaponActive: false,
        vowOfEnmityTargetId: null,
        markedTarget: null,
      },
      aoePlacement: null,
      pendingTeleport: null,
      pendingShieldAlert: null,
      oaWindow: null,
      reactionWindow: null,
      absorbElementsCharge: null,
      deathSaveRolledThisTurn: false,
      sneakAttackUsedThisTurn: false,
      colossusSlayerUsedThisTurn: false,
      usedLightMainhandAttackThisTurn: false,
      extraAttacksRemaining: 0,
      attackedThisTurn: false,
      bardicInspirationDie: null,
      bardicInspirationArmed: false,
      critAttackIds: {},
      turnBannerText: null,
      mapPings: [],
    });
  },

  updateCharacter: (updater) => {
    let nextSheet: CharacterSheet | null = null;
    set((s) => {
      const next = { ...updater(s.character), updatedAt: Date.now() };
      nextSheet = next;
      return { character: next };
    });
    if (nextSheet) {
      scheduleDebouncedCharacterPersist(nextSheet);
    }
  },

  replaceCharacter: (next) => {
    flushPendingCharacterSave();
    const stamped = sanitizeCharacterSheet5e(next, next?.name || '冒险者');
    safeSaveLocalStorage(LS_CHARACTER, JSON.stringify(stamped), { critical: true, label: '角色卡' });
    safeSaveLocalStorage(LS_CHARACTER_BUILT, '1');
    set({ character: stamped, characterBuilt: true });
    get().syncCharacterSummary();
  },

  savePreLevelUpSnapshot: (sheet) => {
    try {
      const cloned = JSON.parse(JSON.stringify(sheet)) as CharacterSheet;
      set({ lastPreLevelUpSnapshot: cloned });
    } catch {
      set({ lastPreLevelUpSnapshot: { ...sheet } });
    }
  },

  undoLastLevelUp: async () => {
    const snap = get().lastPreLevelUpSnapshot;
    if (!snap) {
      get().pushToast('没有可撤销的升级快照', 'warn');
      return;
    }
    const prevLvl = get().character.level;
    const stamped = sanitizeCharacterSheet5e(snap, snap.name || '冒险者');
    safeSaveLocalStorage(LS_CHARACTER, JSON.stringify(stamped), { critical: true, label: '角色卡' });
    set({ character: stamped, lastPreLevelUpSnapshot: null });
    get().syncCharacterSummary();
    if (get().roomCode) {
      getSocket().emit('character:refund-level-up', {}, () => {});
      getSocket().emit('log:system-note', {
        title: '撤销升级',
        content: `↩️【${stamped.name}】撤销了刚才的升级操作（Lv.${prevLvl} → 回退至 Lv.${stamped.level}）。`,
      });
    }
    get().pushToast(`↩️ 已回退至升级前快照（Lv.${stamped.level}）`, 'gold');
  },

  syncCharacterSummary: () => {
    const { roomCode, role, characterBuilt, character } = get();
    if (!roomCode) return;
    if (role === 'PL' && !characterBuilt) return;
    const initBonus = getCharacterInitBonus5e(character);
    const condSet = new Set<string>(character.conditions || []);
    if (character.concentrating) condSet.add('专注');
    else condSet.delete('专注');
    if (INCAPACITATING_CONDITIONS.some((inc) => condSet.has(inc as ConditionTag))) {
      condSet.delete('专注');
    }
    const traits = inferCharacterDamageTraits(character);
    const eqDerived = computeEquipmentDerivedStats5e(character);
    const mergedResistances = Array.from(
      new Set([...(traits.resistances || []), ...eqDerived.resistances])
    );
    getSocket().emit('character:sync-summary', {
      name: character.name,
      race: character.race,
      className: character.className,
      level: character.level,
      hp: character.hp.current,
      maxHp: character.hp.max,
      tempHp: character.hp.temp,
      ac: character.ac,
      tempAcBonus: character.tempAcBonus || 0,
      hasEvasion: hasEvasion5e(character),
      meleeReachFt: getCharacterMeleeReachFt(character),
      speed: character.speed,
      encumbranceSpeedPenaltyFt: computeEncumbrancePenalty5e(
        character,
        get().houseRules.encumbranceSpeedPenalty
      ).speedPenaltyFt,
      initBonus,
      passivePerception: 10 + getCharacterSkillBonus5e(character, 'perception').bonus,
      passiveInvestigation: 10 + getCharacterSkillBonus5e(character, 'investigation').bonus,
      passiveInsight: 10 + getCharacterSkillBonus5e(character, 'insight').bonus,
      exhaustion: character.exhaustion || 0,
      relentlessEnduranceUsed: Boolean(character.relentlessEnduranceUsed),
      concentrating: condSet.has('专注'),
      concentrationSpell: character.concentrationSpell || '',
      conditions: Array.from(condSet),
      resistances: mergedResistances,
      immunities: traits.immunities,
      vulnerabilities: traits.vulnerabilities,
      deathSaves: character.deathSaves,
      wildShapeName: character.wildShapeForm?.name,
      wildShapeHp: character.wildShapeForm?.hp,
      wildShapeMaxHp: character.wildShapeForm?.maxHp,
      customBuffs: character.customBuffs || [],
    });
    if (get().role === 'PL') {
      getSocket().emit('character:sync-sheet', { sheet: character });
    }
  },

  rollDice: (opts) => {
    return new Promise((resolve) => {
      const state = get();
      let expression = opts.expression;
      let advantage = opts.advantage ?? state.defaultAdvantage;
      let label = opts.label || '';

      // Auto-consume armed Inspiration for advantage on d20 rolls
      if (opts.consumeInspiration !== false && state.inspirationArmed && state.character.inspiration) {
        advantage = 'advantage';
        label = label ? `${label} [激励优势]` : '激励优势检定';
        state.updateCharacter((c) => ({ ...c, inspiration: false }));
        set({ inspirationArmed: false });
      }

      // Auto-consume armed teammate Bardic Inspiration (+1dN) on d20 rolls!
      if (
        state.bardicInspirationArmed &&
        state.bardicInspirationDie &&
        /^1d20/i.test(expression.trim())
      ) {
        const bDie = state.bardicInspirationDie;
        expression = `${expression}+1d${bDie}`;
        label = label ? `${label} [+诗人激励 1d${bDie}]` : `检定 [+诗人激励 1d${bDie}]`;
        set({ bardicInspirationDie: null, bardicInspirationArmed: false });
        getSocket().emit('combat:consume-bardic-inspiration');
      }

      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve(null);
        }
      }, 6000);
      getSocket().emit(
        'dice:roll',
        {
          expression,
          label,
          advantage,
          isSecret: opts.isSecret,
          isPrivate: opts.isPrivate,
          senderOverride: opts.senderOverride,
          meta: opts.meta,
        },
        (res: { ok: boolean; entry?: LogEntry }) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(res?.ok && res.entry ? res.entry : null);
        }
      );
    });
  },
}));

function reconcileCharacterFromRoomState(
  state: ClientRoomState,
  role: MemberRole,
  clientId: string,
  set: (updater: (s: VttStore) => Partial<VttStore>) => void
): void {
  if (role !== 'PL') return;
  const serverCmb = (state.combat?.combatants || []).find(
    (c) => c.type === 'pc' && c.ownerClientId === clientId
  );
  const serverSummary = (state.members || []).find((m) => m.clientId === clientId)?.characterSummary;
  if (!serverCmb && !serverSummary) return;

  set((s) => {
    const prev = s.character;
    const nextHpCurrent = serverCmb?.hp ?? serverSummary?.hp ?? prev.hp.current;
    const nextHpMax = serverCmb?.maxHp ?? serverSummary?.maxHp ?? prev.hp.max;
    const nextHpTemp = serverCmb?.tempHp ?? serverSummary?.tempHp ?? prev.hp.temp;
    const nextConds = serverCmb
      ? [...serverCmb.conditions]
      : serverSummary?.conditions
        ? [...serverSummary.conditions]
        : prev.conditions;
    const nextDeathSaves = serverCmb?.deathSaves
      ? { ...serverCmb.deathSaves }
      : serverSummary?.deathSaves
        ? { ...serverSummary.deathSaves }
        : prev.deathSaves;
    const nextExhaustion =
      serverCmb?.exhaustion ?? serverSummary?.exhaustion ?? prev.exhaustion ?? 0;
    const nextBuffs = serverCmb?.customBuffs
      ? serverCmb.customBuffs.map((b) => ({ ...b }))
      : serverSummary?.customBuffs
        ? serverSummary.customBuffs.map((b) => ({ ...b }))
        : prev.customBuffs;
    const nextWildShape =
      serverCmb && serverCmb.wildShapeForm !== undefined
        ? serverCmb.wildShapeForm
          ? { ...serverCmb.wildShapeForm }
          : null
        : prev.wildShapeForm;

    const merged: CharacterSheet = {
      ...prev,
      hp: { current: nextHpCurrent, max: nextHpMax, temp: nextHpTemp },
      conditions: nextConds,
      concentrating: nextConds.includes('专注'),
      deathSaves: nextDeathSaves,
      exhaustion: nextExhaustion,
      customBuffs: nextBuffs,
      wildShapeForm: nextWildShape,
      updatedAt: Date.now(),
    };
    safeSaveLocalStorage(LS_CHARACTER, JSON.stringify(merged), {
      critical: true,
      label: '角色卡',
    });
    return { character: merged };
  });
}

function applyRoomSnapshot(
  state: ClientRoomState,
  set: (partial: Partial<VttStore>) => void
): void {
  set({
    roomCode: state.roomCode,
    roomSecurity: state.security || null,
    members: state.members,
    battleMap: state.battleMap,
    combat: state.combat,
    logs: state.logs,
    publishedHandouts: state.publishedHandouts,
    houseRules: state.houseRules || { ...DEFAULT_ROOM_HOUSE_RULES },
    gameClock: state.gameClock || { totalMinutes: 480 },
    ambientAudio: state.ambientAudio || { presetId: 'none', playing: false, volume: 0.35 },
    activeGroupCheck: state.activeGroupCheck ?? null,
    containers: state.containers || [],
    quests: state.quests || [],
    knownNpcs: state.knownNpcs || [],
    sessionStats: state.sessionStats || { startedAt: Date.now(), byActor: {}, highlights: [] },
    ...(state.module !== undefined ? { module: state.module } : {}),
    ...(state.activeSceneId !== undefined ? { activeSceneId: state.activeSceneId } : {}),
  });
}
