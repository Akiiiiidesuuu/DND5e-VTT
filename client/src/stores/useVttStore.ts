import { create } from 'zustand';
import {
  calcAbilityMod,
  createDefaultCharacter,
  type AdvantageMode,
  type BattleMapState,
  type CharacterSheet,
  type ClientRoomState,
  type CombatState,
  type ConcentrationPromptPayload,
  type LogEntry,
  type MapToken,
  type MemberRole,
  type ModulePackage,
  type PublishedHandout,
  type RoomMember,
} from '@dnd-vtt/shared';
import { getSocket } from './socket';

const LS_CLIENT_ID = 'dnd5e_vtt_client_id';
const LS_PROFILE = 'dnd5e_vtt_profile';
const LS_CHARACTER = 'dnd5e_vtt_character_v1';
const LS_DM_MODULE = 'dnd5e_vtt_dm_module_v1';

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
  try {
    const raw = localStorage.getItem(LS_CHARACTER);
    if (raw) {
      const parsed = JSON.parse(raw) as CharacterSheet;
      if (parsed && parsed.abilities && parsed.hp) {
        return {
          ...createDefaultCharacter(),
          ...parsed,
          hitDice: parsed.hitDice || { current: parsed.level || 1, max: parsed.level || 1 },
          deathSaves: parsed.deathSaves || { successes: 0, failures: 0, stable: false },
          pactSlots: parsed.pactSlots || { level: 1, max: 0, used: 0 },
          resources: Array.isArray(parsed.resources) ? parsed.resources : [],
          attacks: Array.isArray(parsed.attacks) ? parsed.attacks : [],
        };
      }
    }
  } catch {
    // ignore
  }
  return createDefaultCharacter();
}

export function loadSavedDmModule(): ModulePackage | null {
  try {
    const raw = localStorage.getItem(LS_DM_MODULE);
    if (raw) {
      return JSON.parse(raw) as ModulePackage;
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

interface VttStore {
  clientId: string;
  connected: boolean;
  nickname: string;
  role: MemberRole;
  roomCode: string | null;
  members: RoomMember[];
  battleMap: BattleMapState | null;
  combat: CombatState;
  logs: LogEntry[];
  publishedHandouts: PublishedHandout[];
  module: ModulePackage | null;
  activeSceneId: string | null;

  // UI state
  activeTab: CenterTab;
  characterDrawerOpen: boolean;
  handoutHistoryOpen: boolean;
  activeHandout: PublishedHandout | null;
  concentrationPrompt: ConcentrationPromptPayload | null;
  defaultAdvantage: AdvantageMode;
  inspirationArmed: boolean;
  critAttackIds: Record<string, boolean>;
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
  setDefaultAdvantage: (mode: AdvantageMode) => void;
  setInspirationArmed: (armed: boolean) => void;
  setCritAttack: (attackId: string, isCrit: boolean) => void;
  pushToast: (message: string, tone?: ToastItem['tone']) => void;
  dismissToast: (id: string) => void;

  createRoom: (nickname: string, role: MemberRole) => Promise<{ ok: boolean; error?: string }>;
  joinRoom: (roomCode: string, nickname: string, role: MemberRole) => Promise<{ ok: boolean; error?: string }>;
  leaveRoom: () => void;

  updateCharacter: (updater: (prev: CharacterSheet) => CharacterSheet) => void;
  replaceCharacter: (next: CharacterSheet) => void;
  syncCharacterSummary: () => void;
  rollDice: (opts: {
    expression: string;
    label?: string;
    advantage?: AdvantageMode;
    isSecret?: boolean;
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
  nickname: initialProfile.nickname,
  role: initialProfile.role,
  roomCode: null,
  members: [],
  battleMap: null,
  combat: { round: 1, activeTurnIndex: -1, combatants: [] },
  logs: [],
  publishedHandouts: [],
  module: null,
  activeSceneId: null,

  activeTab: 'map',
  characterDrawerOpen: false,
  handoutHistoryOpen: false,
  activeHandout: null,
  concentrationPrompt: null,
  defaultAdvantage: 'normal',
  inspirationArmed: false,
  critAttackIds: {},
  toasts: [],

  character: loadSavedCharacter(),

  initSocketListeners: () => {
    if (listenersBound) return;
    listenersBound = true;
    const socket = getSocket();

    socket.on('connect', () => {
      set({ connected: true });
      // Auto-rejoin room if reconnecting after brief drop
      const { roomCode, nickname, role, clientId } = get();
      if (roomCode && nickname) {
        socket.emit(
          'room:join',
          { roomCode, nickname, role, clientId },
          (res: { ok: boolean; state?: ClientRoomState }) => {
            if (res?.ok && res.state) {
              applyRoomSnapshot(res.state, set);
            }
          }
        );
      }
    });

    socket.on('disconnect', () => {
      set({ connected: false });
    });

    socket.on('room:state', (state: ClientRoomState) => {
      applyRoomSnapshot(state, set);
    });

    socket.on('room:members-updated', ({ members }: { members: RoomMember[] }) => {
      set({ members });
    });

    socket.on('log:append', ({ entry }: { entry: LogEntry }) => {
      set((s) => ({ logs: [...s.logs.slice(-299), entry] }));
    });

    socket.on('map:updated', ({ map }: { map: BattleMapState }) => {
      set({ battleMap: map });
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
      set({ combat });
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
          try {
            localStorage.setItem(LS_DM_MODULE, JSON.stringify(module));
          } catch {
            // ignore quota errors
          }
        }
      }
    );

    socket.on('concentration:prompt', (payload: ConcentrationPromptPayload) => {
      const { clientId, role } = get();
      if (!payload.targetClientId || payload.targetClientId === clientId || role === 'DM') {
        set({ concentrationPrompt: payload });
      }
    });

    socket.on('error:toast', ({ message }: { message: string }) => {
      get().pushToast(message, 'error');
    });
  },

  setActiveTab: (activeTab) => set({ activeTab }),
  setCharacterDrawerOpen: (characterDrawerOpen) => set({ characterDrawerOpen }),
  setHandoutHistoryOpen: (handoutHistoryOpen) => set({ handoutHistoryOpen }),
  setActiveHandout: (activeHandout) => set({ activeHandout }),
  setConcentrationPrompt: (concentrationPrompt) => set({ concentrationPrompt }),
  setDefaultAdvantage: (defaultAdvantage) => set({ defaultAdvantage }),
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

  createRoom: (nickname, role) => {
    return new Promise((resolve) => {
      const socket = getSocket();
      const { clientId } = get();
      localStorage.setItem(LS_PROFILE, JSON.stringify({ nickname, role }));
      socket.emit(
        'room:create',
        { nickname, role, clientId },
        (res: { ok: boolean; error?: string; state?: ClientRoomState }) => {
          if (res?.ok && res.state) {
            set({ nickname, role, activeTab: 'map' });
            applyRoomSnapshot(res.state, set);
            // Update browser URL cleanly so DM can copy address directly too
            const url = new URL(window.location.href);
            url.searchParams.set('room', res.state.roomCode);
            window.history.replaceState({}, '', url.toString());
            get().syncCharacterSummary();
            resolve({ ok: true });
          } else {
            resolve({ ok: false, error: res?.error || '创建房间失败' });
          }
        }
      );
    });
  },

  joinRoom: (roomCode, nickname, role) => {
    return new Promise((resolve) => {
      const socket = getSocket();
      const { clientId } = get();
      const normalizedCode = roomCode.trim().toUpperCase();
      localStorage.setItem(LS_PROFILE, JSON.stringify({ nickname, role }));
      socket.emit(
        'room:join',
        { roomCode: normalizedCode, nickname, role, clientId },
        (res: { ok: boolean; error?: string; state?: ClientRoomState }) => {
          if (res?.ok && res.state) {
            set({ nickname, role, activeTab: 'map' });
            applyRoomSnapshot(res.state, set);
            const url = new URL(window.location.href);
            url.searchParams.set('room', res.state.roomCode);
            window.history.replaceState({}, '', url.toString());
            get().syncCharacterSummary();
            resolve({ ok: true });
          } else {
            resolve({ ok: false, error: res?.error || '加入房间失败' });
          }
        }
      );
    });
  },

  leaveRoom: () => {
    const url = new URL(window.location.href);
    url.searchParams.delete('room');
    window.history.replaceState({}, '', url.toString());
    set({
      roomCode: null,
      members: [],
      battleMap: null,
      combat: { round: 1, activeTurnIndex: -1, combatants: [] },
      logs: [],
      publishedHandouts: [],
      module: null,
      activeSceneId: null,
      activeHandout: null,
      concentrationPrompt: null,
    });
  },

  updateCharacter: (updater) => {
    set((s) => {
      const next = { ...updater(s.character), updatedAt: Date.now() };
      try {
        localStorage.setItem(LS_CHARACTER, JSON.stringify(next));
      } catch {
        // ignore
      }
      return { character: next };
    });
    get().syncCharacterSummary();
  },

  replaceCharacter: (next) => {
    const stamped = { ...next, updatedAt: Date.now() };
    try {
      localStorage.setItem(LS_CHARACTER, JSON.stringify(stamped));
    } catch {
      // ignore
    }
    set({ character: stamped });
    get().syncCharacterSummary();
  },

  syncCharacterSummary: () => {
    const { roomCode, character } = get();
    if (!roomCode) return;
    const initBonus =
      character.initBonusOverride !== null
        ? character.initBonusOverride
        : calcAbilityMod(character.abilities.dex);
    getSocket().emit('character:sync-summary', {
      name: character.name,
      className: character.className,
      level: character.level,
      hp: character.hp.current,
      maxHp: character.hp.max,
      tempHp: character.hp.temp,
      ac: character.ac,
      initBonus,
      concentrating: character.concentrating,
    });
  },

  rollDice: (opts) => {
    return new Promise((resolve) => {
      const state = get();
      let advantage = opts.advantage ?? state.defaultAdvantage;
      let label = opts.label || '';

      // Auto-consume armed Inspiration for advantage on d20 rolls
      if (opts.consumeInspiration !== false && state.inspirationArmed && state.character.inspiration) {
        advantage = 'advantage';
        label = label ? `${label} [激励优势]` : '激励优势检定';
        state.updateCharacter((c) => ({ ...c, inspiration: false }));
        set({ inspirationArmed: false });
      }

      getSocket().emit(
        'dice:roll',
        {
          expression: opts.expression,
          label,
          advantage,
          isSecret: opts.isSecret,
          senderOverride: opts.senderOverride,
          meta: opts.meta,
        },
        (res: { ok: boolean; entry?: LogEntry }) => {
          resolve(res?.ok && res.entry ? res.entry : null);
        }
      );
    });
  },
}));

function applyRoomSnapshot(
  state: ClientRoomState,
  set: (partial: Partial<VttStore>) => void
): void {
  set({
    roomCode: state.roomCode,
    members: state.members,
    battleMap: state.battleMap,
    combat: state.combat,
    logs: state.logs,
    publishedHandouts: state.publishedHandouts,
    ...(state.module !== undefined ? { module: state.module } : {}),
    ...(state.activeSceneId !== undefined ? { activeSceneId: state.activeSceneId } : {}),
  });
}
