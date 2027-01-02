import type { Server, Socket } from 'socket.io';
import {
  calcAbilityMod,
  calcProficiencyBonus,
  computeConcentrationDc,
  computeEquipmentDerivedStats5e,
  computeHealthTier,
  getCharacterInitBonus5e,
  getCharacterSkillBonus5e,
  hasEvasion5e,
  type CharacterSheet,
  type CharacterSummary,
  type ConditionTag,
  type InventoryItem,
  type MemberRole,
  type RoomHouseRules,
  type RoomSnapshotExport,
} from '@dnd-vtt/shared';
import { roomManager } from '../store/roomManager.js';
import { sanitizeMembersForRole, sanitizeRoomForRole } from '../utils/sanitizer.js';
import {
  allChannel,
  appendLog,
  broadcastCombat,
  broadcastFullState,
  broadcastMap,
  broadcastMembers,
  clearConcentrationLinks,
  dmChannel,
  getAuthorizedRoom,
  plChannel,
  requireDm,
  syncCombatantSheetTraits,
  type SocketSessionData,
} from './helpers.js';

function joinSocketRoomChannels(
  socket: Socket,
  roomCode: string,
  role: MemberRole,
  clientId: string,
  nickname: string
): void {
  const prev = socket.data as SocketSessionData;
  if (prev.roomCode) {
    socket.leave(allChannel(prev.roomCode));
    socket.leave(dmChannel(prev.roomCode));
    socket.leave(plChannel(prev.roomCode));
  }
  socket.join(allChannel(roomCode));
  socket.join(role === 'DM' ? dmChannel(roomCode) : plChannel(roomCode));
  socket.data = { roomCode, clientId, nickname, role } satisfies SocketSessionData;
}

export function registerRoomHandlers(io: Server, socket: Socket): void {
  socket.on(
    'room:create',
    (
      payload: {
        nickname: string;
        role: MemberRole;
        clientId: string;
        roomPasscode?: string;
        dmPasscode?: string;
      },
      ack?: (res: { ok: boolean; error?: string; state?: unknown }) => void
    ) => {
      const nickname = (payload?.nickname || '').trim() || '地下城主';
      const role: MemberRole = payload?.role === 'PL' ? 'PL' : 'DM';
      const clientId = (payload?.clientId || '').trim() || socket.id;

      const room = roomManager.createRoom();
      if (role === 'DM') {
        room.dmClientId = clientId;
      }
      const cleanRoomPass = (payload?.roomPasscode || '').trim().slice(0, 32);
      const cleanDmPass = (payload?.dmPasscode || '').trim().slice(0, 32);
      if (cleanRoomPass) room.roomPasscode = cleanRoomPass;
      if (cleanDmPass) room.dmPasscode = cleanDmPass;

      room.members[clientId] = {
        clientId,
        socketId: socket.id,
        nickname,
        role,
        online: true,
      };

      joinSocketRoomChannels(socket, room.roomCode, role, clientId, nickname);
      roomManager.markDirty(room.roomCode);
      const state = sanitizeRoomForRole(room, role);
      ack?.({ ok: true, state });
      broadcastMembers(io, room);
    }
  );

  socket.on(
    'room:join',
    (
      payload: {
        roomCode: string;
        nickname: string;
        role: MemberRole;
        clientId: string;
        roomPasscode?: string;
        dmPasscode?: string;
      },
      ack?: (res: {
        ok: boolean;
        error?: string;
        needRoomPasscode?: boolean;
        needDmPasscode?: boolean;
        state?: unknown;
      }) => void
    ) => {
      const code = (payload?.roomCode || '').trim().toUpperCase();
      const nickname = (payload?.nickname || '').trim() || '冒险者';
      const role: MemberRole = payload?.role === 'DM' ? 'DM' : 'PL';
      const clientId = (payload?.clientId || '').trim() || socket.id;

      const room = roomManager.getRoom(code);
      if (!room) {
        ack?.({ ok: false, error: `未找到房间号 ${code}，请确认房间号是否正确` });
        return;
      }

      const existing = room.members[clientId];

      // Room passcode check for new members
      if (room.roomPasscode && !existing) {
        if ((payload?.roomPasscode || '').trim() !== room.roomPasscode) {
          ack?.({
            ok: false,
            needRoomPasscode: true,
            error: '该房间已设置加入密码，请输入正确的房间密码',
          });
          return;
        }
      }

      // DM role lock check (prevents accidental/unauthorized DM spoiler access)
      if (role === 'DM' && room.dmClientId && room.dmClientId !== clientId && existing?.role !== 'DM') {
        const providedDmPass = (payload?.dmPasscode || '').trim();
        if (!room.dmPasscode || providedDmPass !== room.dmPasscode) {
          ack?.({
            ok: false,
            needDmPasscode: true,
            error: room.dmPasscode
              ? '该房间已锁定 DM 身份，请输入联席 DM 口令，或切换为「PL 冒险玩家」加入'
              : '该房间已由房主锁定 DM 身份以防剧透，请选择「PL 冒险玩家」加入（房主可在房间设置中设置联席 DM 口令）',
          });
          return;
        }
      }

      if (role === 'DM' && !room.dmClientId) {
        room.dmClientId = clientId;
      }

      room.members[clientId] = {
        clientId,
        socketId: socket.id,
        nickname,
        role,
        online: true,
        levelUpQuota: existing?.levelUpQuota,
        characterSummary: existing?.characterSummary,
        characterSheet: existing?.characterSheet,
      };

      joinSocketRoomChannels(socket, room.roomCode, role, clientId, nickname);
      roomManager.markDirty(room.roomCode);
      const state = sanitizeRoomForRole(room, role);
      ack?.({ ok: true, state });

      broadcastMembers(io, room);
      if (!existing) {
        appendLog(io, room, {
          id: `sys-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: '系统',
          senderRole: 'DM',
          content: `${nickname}（${role}）加入了房间`,
        });
      }
    }
  );

  // DM-only room security settings (toggle DM lock, set/clear room passcode & co-DM passcode)
  socket.on(
    'room:update-security',
    (
      payload: { dmLocked?: boolean; roomPasscode?: string; dmPasscode?: string },
      ack?: (res: { ok: boolean; error?: string }) => void
    ) => {
      const ctx = requireDm(socket);
      if (!ctx || !payload) {
        ack?.({ ok: false, error: '仅 DM 可修改房间安全设置' });
        return;
      }
      const { room, session } = ctx;
      if (payload.dmLocked !== undefined) {
        room.dmClientId = payload.dmLocked ? room.dmClientId || session.clientId : undefined;
      }
      if (payload.roomPasscode !== undefined) {
        const clean = payload.roomPasscode.trim().slice(0, 32);
        room.roomPasscode = clean || undefined;
      }
      if (payload.dmPasscode !== undefined) {
        const clean = payload.dmPasscode.trim().slice(0, 32);
        room.dmPasscode = clean || undefined;
      }
      roomManager.markDirty(room.roomCode);
      io.to(dmChannel(room.roomCode)).emit('room:security-updated', {
        security: {
          dmLocked: Boolean(room.dmClientId),
          hasRoomPasscode: Boolean(room.roomPasscode),
          hasDmPasscode: Boolean(room.dmPasscode),
          roomPasscode: room.roomPasscode,
          dmPasscode: room.dmPasscode,
        },
      });
      io.to(plChannel(room.roomCode)).emit('room:security-updated', {
        security: {
          dmLocked: Boolean(room.dmClientId),
          hasRoomPasscode: Boolean(room.roomPasscode),
          hasDmPasscode: Boolean(room.dmPasscode),
        },
      });
      ack?.({ ok: true });
    }
  );

  socket.on('character:sync-summary', (summary: CharacterSummary) => {
    const ctx = getAuthorizedRoom(socket);
    if (!ctx || !summary) return;
    const { room, session } = ctx;
    const member = room.members[session.clientId];
    if (!member) return;

    const prevHp = member.characterSummary?.hp;
    member.characterSummary = summary;
    broadcastMembers(io, room);

    // Sync matching PC combatant in initiative tracker if present
    let combatChanged = false;
    for (const c of room.combat.combatants) {
      if (c.ownerClientId === session.clientId && c.type === 'pc') {
        const oldHp = c.hp ?? prevHp;
        c.name = summary.name || member.nickname;
        c.hp = summary.hp;
        c.maxHp = summary.maxHp;
        c.tempHp = summary.tempHp;
        c.ac = summary.ac;
        if (summary.tempAcBonus !== undefined) c.tempAcBonus = summary.tempAcBonus;
        if (summary.hasEvasion !== undefined) c.hasEvasion = summary.hasEvasion;
        if (summary.meleeReachFt !== undefined) c.meleeReachFt = summary.meleeReachFt;
        if (summary.resistances !== undefined) {
          // V24: Preserve DM-granted resistances on live combatant instead of wiping them
          c.resistances = Array.from(new Set([...(c.resistances || []), ...summary.resistances]));
        }
        if (summary.immunities !== undefined) {
          c.immunities = Array.from(new Set([...(c.immunities || []), ...summary.immunities]));
        }
        if (summary.vulnerabilities !== undefined) {
          c.vulnerabilities = Array.from(new Set([...(c.vulnerabilities || []), ...summary.vulnerabilities]));
        }
        if (summary.exhaustion !== undefined) c.exhaustion = summary.exhaustion;
        if (summary.cover !== undefined) c.cover = summary.cover;
        if (summary.concentrationSpell !== undefined) c.concentrationSpell = summary.concentrationSpell;
        if (summary.deathSaves !== undefined) c.deathSaves = { ...summary.deathSaves };
        c.initBonus = summary.initBonus;
        if (summary.speed && c.turnEconomy && !c.wildShapeForm) {
          c.turnEconomy.maxMovement = summary.speed;
        }
        c.healthTier = computeHealthTier(summary.hp, summary.maxHp);

        // 5e Waking Up Rule: if PC wakes up from 0 HP during their own active turn, restore turn movement so they can stand up from Prone & act!
        const activeCmb =
          room.combat.activeTurnIndex >= 0
            ? room.combat.combatants[room.combat.activeTurnIndex]
            : undefined;
        if (oldHp === 0 && summary.hp > 0 && activeCmb?.id === c.id && c.turnEconomy && c.turnEconomy.movementRemaining === 0) {
          c.turnEconomy.movementRemaining = c.turnEconomy.maxMovement;
        }

        const wasConc = c.conditions.includes('专注');
        const condSet = new Set<ConditionTag>(
          Array.isArray(summary.conditions)
            ? (summary.conditions as ConditionTag[])
            : c.conditions
        );
        if (summary.concentrating) {
          condSet.add('专注');
        } else if (summary.concentrating === false) {
          condSet.delete('专注');
        }
        c.conditions = Array.from(condSet);
        if (wasConc && !condSet.has('专注')) {
          clearConcentrationLinks(io, room, c, '已结束专注');
        }
        combatChanged = true;

        // If PC was concentrating and took HP damage (and still > 0 HP), trigger Concentration Check reminder
        if (
          oldHp !== undefined &&
          summary.hp > 0 &&
          summary.hp < oldHp &&
          (summary.concentrating || c.conditions.includes('专注'))
        ) {
          const damage = oldHp - summary.hp;
          const dc = computeConcentrationDc(damage);
          // Item 9 Fix: ONLY prompt the owning PL client, NOT the DM!
          if (member.socketId) {
            io.to(member.socketId).emit('concentration:prompt', {
              targetClientId: session.clientId,
              combatantId: c.id,
              characterName: c.name,
              damage,
              dc,
            });
          }
          appendLog(io, room, {
            id: `conc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            timestamp: Date.now(),
            kind: 'concentration',
            visibility: 'public',
            senderName: '规则提醒',
            senderRole: 'DM',
            title: `${c.name} 专注检定提醒`,
            content: `${c.name} 在维持专注期间受到 ${damage} 点伤害，需进行体质豁免检定（DC ${dc}）以维持法术专注！`,
            meta: {
              concentrationDc: dc,
              targetClientId: session.clientId,
            },
          });
        }
      }
    }

    if (combatChanged) {
      broadcastCombat(io, room);
    }

    // Keep PC Battle Map token name & label in sync when character is renamed
    if (summary.name) {
      for (const tok of room.battleMap.tokens) {
        if (tok.kind === 'PC' && tok.ownerClientId === session.clientId && tok.name !== summary.name) {
          tok.name = summary.name;
          tok.label = summary.name.slice(0, 2);
          io.to(allChannel(room.roomCode)).emit('token:upserted', { token: tok });
        }
      }
    }
  });

  socket.on('character:sync-sheet', (payload: { sheet: CharacterSheet }) => {
    const ctx = getAuthorizedRoom(socket);
    if (!ctx || !payload?.sheet || typeof payload.sheet !== 'object') return;
    const { room, session } = ctx;
    const member = room.members[session.clientId];
    if (!member) return;
    member.characterSheet = payload.sheet;
    // V21+V25: Keep PC combatant's Wild Shape, Paladin Aura, Feats & Fighting Style reaction hooks in sync!
    const pcCmb = room.combat.combatants.find(
      (c) => c.type === 'pc' && c.ownerClientId === session.clientId
    );
    if (pcCmb) {
      if (!pcCmb.wildShapeForm && payload.sheet.wildShapeForm) {
        pcCmb.wildShapeForm = { ...payload.sheet.wildShapeForm };
      }
      syncCombatantSheetTraits(pcCmb, payload.sheet);
      broadcastCombat(io, room);
    }
    // Only notify DM channel so DM's PL-sheet inspector updates live without leaking full sheets to other PLs
    io.to(dmChannel(room.roomCode)).emit('room:members-updated', {
      members: sanitizeMembersForRole(Object.values(room.members), 'DM'),
    });
  });

  // DM grants or adjusts Level-Up Quota for one PL or all PLs
  socket.on(
    'dm:grant-level-up',
    (
      payload: { targetClientId: string | 'all'; delta?: number },
      ack?: (res: { ok: boolean; error?: string }) => void
    ) => {
      const ctx = requireDm(socket);
      if (!ctx || !payload?.targetClientId) {
        ack?.({ ok: false, error: '仅 DM 可发放升级次数' });
        return;
      }
      const { room } = ctx;
      const delta = payload.delta ?? 1;
      const targets =
        payload.targetClientId === 'all'
          ? Object.values(room.members).filter((m) => m.role === 'PL')
          : room.members[payload.targetClientId]
            ? [room.members[payload.targetClientId]]
            : [];

      if (targets.length === 0) {
        ack?.({ ok: false, error: '未找到目标玩家' });
        return;
      }

      const names: string[] = [];
      for (const m of targets) {
        if (m.role !== 'PL') continue;
        const nextQuota = Math.max(0, (m.levelUpQuota || 0) + delta);
        m.levelUpQuota = nextQuota;
        names.push(m.characterSummary?.name || m.nickname);
        if (m.socketId) {
          io.to(m.socketId).emit('character:level-up-quota', {
            quota: nextQuota,
            delta,
          });
        }
      }
      broadcastMembers(io, room);
      if (names.length > 0) {
        appendLog(io, room, {
          id: `lvlq-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: 'DM 升级授权',
          senderRole: 'DM',
          content:
            delta > 0
              ? `⬆️ DM 向 ${names.map((n) => `【${n}】`).join('、')} 授予了 +${delta} 次升级机会！`
              : `⬇️ DM 调整了 ${names.map((n) => `【${n}】`).join('、')} 的可升级次数（${delta}）。`,
        });
      }
      ack?.({ ok: true });
    }
  );

  // V23: DM directly edits any PL's CharacterSheet (abilities, HP, AC, speed, skills, saves, spells, resources, currency, inventory/gear)
  socket.on(
    'dm:update-player-sheet',
    (
      payload: {
        targetClientId: string;
        sheetPatch?: Partial<CharacterSheet>;
        giveItem?: InventoryItem;
        removeItemId?: string;
        summaryNote?: string;
      },
      ack?: (res: { ok: boolean; error?: string }) => void
    ) => {
      const ctx = requireDm(socket);
      if (!ctx || !payload?.targetClientId) {
        ack?.({ ok: false, error: '仅 DM 可直接编辑玩家角色卡' });
        return;
      }
      const { room } = ctx;
      const member = room.members[payload.targetClientId];
      if (!member || member.role !== 'PL') {
        ack?.({ ok: false, error: '未找到目标玩家' });
        return;
      }
      if (!member.characterSheet) {
        ack?.({ ok: false, error: '该玩家尚未同步完整角色卡数据，请等待其加载完成' });
        return;
      }

      const prev = member.characterSheet;
      const next: CharacterSheet = {
        ...prev,
        ...(payload.sheetPatch || {}),
        abilities: payload.sheetPatch?.abilities
          ? { ...prev.abilities, ...payload.sheetPatch.abilities }
          : prev.abilities,
        hp: payload.sheetPatch?.hp ? { ...prev.hp, ...payload.sheetPatch.hp } : prev.hp,
        currency: payload.sheetPatch?.currency
          ? { ...prev.currency, ...payload.sheetPatch.currency }
          : prev.currency,
        skills: payload.sheetPatch?.skills ? { ...prev.skills, ...payload.sheetPatch.skills } : prev.skills,
        savingThrows: payload.sheetPatch?.savingThrows
          ? { ...prev.savingThrows, ...payload.sheetPatch.savingThrows }
          : prev.savingThrows,
        spellSlots: payload.sheetPatch?.spellSlots
          ? { ...prev.spellSlots, ...payload.sheetPatch.spellSlots }
          : prev.spellSlots,
        pactSlots: payload.sheetPatch?.pactSlots
          ? { ...prev.pactSlots, ...payload.sheetPatch.pactSlots }
          : prev.pactSlots,
        updatedAt: Date.now(),
      };

      const changeParts: string[] = [];

      // Optional: gift an item/weapon/scroll directly to the player's inventory (works out of combat too!)
      if (payload.giveItem) {
        const curInv = [...(next.inventory || [])];
        const gift = {
          ...payload.giveItem,
          id: payload.giveItem.id || `gift-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        };
        const stackable =
          (gift.kind === 'consumable' || gift.kind === 'gear') && !gift.spellScroll;
        const existingIdx = stackable ? curInv.findIndex((i) => i.name === gift.name) : -1;
        if (existingIdx >= 0) {
          curInv[existingIdx] = {
            ...curInv[existingIdx],
            quantity: curInv[existingIdx].quantity + Math.max(1, gift.quantity || 1),
          };
        } else {
          curInv.push(gift);
        }
        next.inventory = curInv;
        changeParts.push(`赏赐【${gift.name}】×${Math.max(1, gift.quantity || 1)}`);
      }

      // Optional: remove/confiscate an item from inventory
      if (payload.removeItemId) {
        const removed = (next.inventory || []).find((i) => i.id === payload.removeItemId);
        next.inventory = (next.inventory || []).filter((i) => i.id !== payload.removeItemId);
        if (removed) {
          changeParts.push(`移除物品【${removed.name}】`);
        }
      }

      // Recompute equipment-derived AC & speed if inventory changed or sheetPatch did not explicitly override AC
      const eqDerived = computeEquipmentDerivedStats5e(next);
      if (payload.sheetPatch?.ac === undefined && eqDerived.computedAc !== null) {
        next.ac = eqDerived.computedAc;
      }

      member.characterSheet = next;

      // Sync CharacterSummary
      const pb = next.proficiencyBonusOverride ?? calcProficiencyBonus(next.level);
      const passivePerception = 10 + getCharacterSkillBonus5e(next, 'perception').bonus;
      const initBonus = getCharacterInitBonus5e(next);
      const maxReach = Math.max(
        5,
        ...[...(next.attacks || []), ...eqDerived.equippedWeaponAttacks]
          .filter((a) => a.attackType === 'melee')
          .map((a) => a.rangeFt || 5)
      );
      member.characterSummary = {
        ...(member.characterSummary || {}),
        name: next.name,
        race: next.race,
        className: next.className,
        level: next.level,
        hp: next.hp.current,
        maxHp: next.hp.max,
        tempHp: next.hp.temp,
        ac: next.ac,
        tempAcBonus: next.tempAcBonus,
        // V24: next.speed already includes client equipment speed deltas -> do NOT double-add eqDerived.speedBonus!
        speed: next.speed,
        initBonus,
        passivePerception,
        hasEvasion: hasEvasion5e(next),
        meleeReachFt: maxReach,
        conditions: next.conditions,
        exhaustion: next.exhaustion,
        relentlessEnduranceUsed: next.relentlessEnduranceUsed,
        resistances: eqDerived.resistances,
        wildShapeName: next.wildShapeForm?.name,
        wildShapeHp: next.wildShapeForm?.hp,
        wildShapeMaxHp: next.wildShapeForm?.maxHp,
        customBuffs: next.customBuffs,
      };

      // Sync matching active PC combatant if in combat
      let combatDirty = false;
      const pcCombatant = room.combat.combatants.find(
        (c) => c.type === 'pc' && c.ownerClientId === member.clientId
      );
      if (pcCombatant) {
        const prevHp = pcCombatant.hp ?? next.hp.current;
        pcCombatant.name = next.name;
        pcCombatant.hp = next.hp.current;
        pcCombatant.maxHp = next.hp.max;
        pcCombatant.tempHp = next.hp.temp;
        pcCombatant.ac = next.ac;
        pcCombatant.initBonus = initBonus;
        pcCombatant.resistances = Array.from(
          new Set([...(pcCombatant.resistances || []), ...eqDerived.resistances])
        );
        pcCombatant.meleeReachFt = maxReach;
        pcCombatant.healthTier = computeHealthTier(next.hp.current, next.hp.max);
        // V24: Sync 0 HP / Wakeup conditions & deathSaves cleanly
        if (prevHp > 0 && next.hp.current === 0) {
          const cs = new Set<ConditionTag>(pcCombatant.conditions);
          cs.add('昏迷');
          cs.add('倒地');
          cs.delete('专注');
          pcCombatant.conditions = Array.from(cs);
        } else if (prevHp === 0 && next.hp.current > 0) {
          pcCombatant.conditions = pcCombatant.conditions.filter((t) => t !== '昏迷');
          pcCombatant.deathSaves = { successes: 0, failures: 0, stable: false };
        }
        // Do NOT overwrite Wild Shape Beast speed!
        if (pcCombatant.turnEconomy && !pcCombatant.wildShapeForm) {
          pcCombatant.turnEconomy.maxMovement = next.speed;
        }
        combatDirty = true;
      }

      // Push authoritative sheet directly to the PL client!
      if (member.socketId) {
        io.to(member.socketId).emit('dm:sheet-updated', {
          sheet: next,
          note: payload.summaryNote || changeParts.join('、') || 'DM 已更新你的角色卡属性',
        });
      }

      broadcastMembers(io, room);
      if (combatDirty) {
        broadcastCombat(io, room);
      }

      const logDesc =
        payload.summaryNote ||
        (changeParts.length > 0 ? changeParts.join('，') : `调整了角色卡属性（Lv.${next.level} · HP ${next.hp.current}/${next.hp.max} · AC ${next.ac} · 熟练 +${pb} · 力${calcAbilityMod(next.abilities.str) >= 0 ? '+' : ''}${calcAbilityMod(next.abilities.str)}/敏${calcAbilityMod(next.abilities.dex) >= 0 ? '+' : ''}${calcAbilityMod(next.abilities.dex)}）`);
      appendLog(io, room, {
        id: `dm-sheet-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: 'public',
        senderName: 'DM 角色管理',
        senderRole: 'DM',
        content: `👑 DM 对【${next.name}】应用了角色卡修改：${logDesc}。`,
      });

      ack?.({ ok: true });
    }
  );

  // PL consumes 1 DM-granted level-up quota upon completing LevelUpModal
  socket.on(
    'character:consume-level-up',
    (arg1?: unknown, arg2?: unknown) => {
      const ack = (
        typeof arg1 === 'function' ? arg1 : typeof arg2 === 'function' ? arg2 : undefined
      ) as ((res: { ok: boolean; remaining?: number; quota?: number; error?: string }) => void) | undefined;
      const ctx = getAuthorizedRoom(socket);
      if (!ctx) {
        ack?.({ ok: false, error: '未加入房间' });
        return;
      }
      const { room, session } = ctx;
      if (session.role === 'DM') {
        ack?.({ ok: true, remaining: 99, quota: 99 });
        return;
      }
      const diyAllowed =
        room.houseRules.allowAllPlDiy ||
        (room.houseRules.plDiyAllowedClientIds || []).includes(session.clientId);
      const member = room.members[session.clientId];
      if (!member) {
        ack?.({ ok: false, error: '成员信息不存在' });
        return;
      }
      const cur = member.levelUpQuota || 0;
      if (cur <= 0 && !diyAllowed) {
        ack?.({ ok: false, error: '当前没有 DM 授予的可升级次数！' });
        return;
      }
      if (cur > 0) {
        member.levelUpQuota = cur - 1;
        broadcastMembers(io, room);
      }
      const nextRemaining = member.levelUpQuota || 0;
      ack?.({ ok: true, remaining: nextRemaining, quota: nextRemaining });
    }
  );

  // DM Kick PL from Room (with optional token & combatant cleanup)
  socket.on(
    'dm:kick-member',
    (
      payload: { targetClientId: string; removeTokenAndCombatant?: boolean },
      ack?: (res: { ok: boolean; error?: string }) => void
    ) => {
      const ctx = requireDm(socket);
      if (!ctx || !payload?.targetClientId) {
        ack?.({ ok: false, error: '仅 DM 可移出成员' });
        return;
      }
      const { room, session } = ctx;
      if (payload.targetClientId === session.clientId) {
        ack?.({ ok: false, error: '无法将自己移出房间' });
        return;
      }
      const target = room.members[payload.targetClientId];
      if (!target) {
        ack?.({ ok: false, error: '该成员已不在房间内' });
        return;
      }
      if (target.role === 'DM') {
        ack?.({ ok: false, error: '无法移出其他 DM' });
        return;
      }

      const kickedName = target.characterSummary?.name || target.nickname;

      // Notify and forcefully detach the kicked socket from room channels
      if (target.socketId) {
        const targetSock = io.sockets.sockets.get(target.socketId);
        if (targetSock) {
          targetSock.emit('room:kicked', {
            reason: '你已被地下城主（DM）移出当前房间。',
          });
          targetSock.leave(allChannel(room.roomCode));
          targetSock.leave(plChannel(room.roomCode));
          targetSock.leave(dmChannel(room.roomCode));
          const td = targetSock.data as SocketSessionData;
          td.roomCode = undefined;
        }
      }

      delete room.members[payload.targetClientId];

      if (payload.removeTokenAndCombatant !== false) {
        const prevTokLen = room.battleMap.tokens.length;
        room.battleMap.tokens = room.battleMap.tokens.filter(
          (t) => t.ownerClientId !== payload.targetClientId
        );
        if (room.battleMap.tokens.length !== prevTokLen) {
          broadcastMap(io, room);
        }

        const prevCmbLen = room.combat.combatants.length;
        const activeId =
          room.combat.activeTurnIndex >= 0
            ? room.combat.combatants[room.combat.activeTurnIndex]?.id
            : undefined;
        room.combat.combatants = room.combat.combatants.filter(
          (c) => c.ownerClientId !== payload.targetClientId
        );
        if (room.combat.combatants.length !== prevCmbLen) {
          if (room.combat.combatants.length === 0) {
            room.combat.activeTurnIndex = -1;
          } else if (activeId) {
            const nextIdx = room.combat.combatants.findIndex((c) => c.id === activeId);
            room.combat.activeTurnIndex =
              nextIdx >= 0 ? nextIdx : Math.min(room.combat.activeTurnIndex, room.combat.combatants.length - 1);
          }
          broadcastCombat(io, room);
        }
      }

      broadcastMembers(io, room);
      appendLog(io, room, {
        id: `kick-${Date.now()}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: 'public',
        senderName: '房间管理',
        senderRole: 'DM',
        content: `🚫 DM 已将【${kickedName}】移出房间。`,
      });
      ack?.({ ok: true });
    }
  );

  socket.on(
    'room:update-house-rules',
    (
      payload: { patch: Partial<RoomHouseRules> },
      ack?: (res: { ok: boolean; houseRules?: RoomHouseRules; error?: string }) => void
    ) => {
      const ctx = requireDm(socket);
      if (!ctx || !payload?.patch) {
        ack?.({ ok: false, error: '仅 DM 可调整房规开关' });
        return;
      }
      const { room } = ctx;
      room.houseRules = {
        ...room.houseRules,
        ...payload.patch,
      };
      io.to(allChannel(room.roomCode)).emit('room:house-rules-updated', {
        houseRules: room.houseRules,
      });
      const summaryParts: string[] = [];
      if (payload.patch.narrativeLogEnabled !== undefined) {
        summaryParts.push(
          `战报画面描写：${room.houseRules.narrativeLogEnabled ? '已开启' : '已关闭'}`
        );
      }
      if (payload.patch.potionBonusAction !== undefined) {
        summaryParts.push(
          `喝药动作经济：${room.houseRules.potionBonusAction ? '附赠动作 (BG3/2024)' : '标准动作 (2014 PHB)'}`
        );
      }
      if (payload.patch.deathSaveThreeSuccessHeal !== undefined) {
        summaryParts.push(
          `死亡豁免 3 次成功：${room.houseRules.deathSaveThreeSuccessHeal ? '房规·立即回 1 HP 苏醒' : '标准 5e·伤势稳定(0 HP)'}`
        );
      }
      if (payload.patch.allowAllPlDiy !== undefined) {
        summaryParts.push(
          `全体 PL 自由 DIY 数值：${room.houseRules.allowAllPlDiy ? '已开放' : '仅规则内操作'}`
        );
      }
      if (payload.patch.anyClassCanUseScrolls !== undefined) {
        summaryParts.push(
          `魔法卷轴职业限制：${room.houseRules.anyClassCanUseScrolls ? '任意职业皆可阅读' : '标准 DMG（须在职业法术列表内）'}`
        );
      }
      if (payload.patch.bg3HelpUpEnabled !== undefined) {
        summaryParts.push(
          `5 尺扶起濒死队友：${room.houseRules.bg3HelpUpEnabled ? '已开启 BG3 风格（1 动作直接 1 HP 拉起）' : '标准 5e（医药 DC 10 稳伤 / 治疗唤醒）'}`
        );
      }
      if (summaryParts.length > 0) {
        appendLog(io, room, {
          id: `hr-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: 'DM 房规设置',
          senderRole: 'DM',
          content: `⚖️ DM 更新了房间规则：${summaryParts.join(' · ')}`,
        });
      }
      ack?.({ ok: true, houseRules: room.houseRules });
    }
  );

  socket.on(
    'room:export-snapshot',
    (ack?: (res: { ok: boolean; snapshot?: RoomSnapshotExport; error?: string }) => void) => {
      const ctx = requireDm(socket);
      if (!ctx) {
        ack?.({ ok: false, error: '仅 DM 可导出整房存档' });
        return;
      }
      ack?.({ ok: true, snapshot: roomManager.exportSnapshot(ctx.room) });
    }
  );

  socket.on(
    'room:import-snapshot',
    (
      payload: { snapshot: Partial<RoomSnapshotExport> },
      ack?: (res: { ok: boolean; error?: string }) => void
    ) => {
      const ctx = requireDm(socket);
      if (!ctx) {
        ack?.({ ok: false, error: '仅 DM 可导入整房存档' });
        return;
      }
      if (!payload?.snapshot || typeof payload.snapshot !== 'object') {
        ack?.({ ok: false, error: '无效的存档 JSON 格式' });
        return;
      }
      roomManager.importSnapshot(ctx.room, payload.snapshot);
      broadcastFullState(io, ctx.room);
      ack?.({ ok: true });
    }
  );

  socket.on('disconnect', () => {
    const data = socket.data as SocketSessionData;
    if (!data.roomCode || !data.clientId) return;
    const room = roomManager.getRoom(data.roomCode);
    if (!room) return;
    const member = room.members[data.clientId];
    if (member && member.socketId === socket.id) {
      member.online = false;
      broadcastMembers(io, room);
    }
  });
}
