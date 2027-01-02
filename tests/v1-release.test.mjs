import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { io as createClient } from 'socket.io-client';
import { createDefaultCharacter, findSrdMonsterById } from '../shared/dist/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const PORT = 3310;
const SERVER_URL = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function emitAck(sock, event, payload, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timeout waiting for ack: ${event}`)), timeoutMs);
    sock.emit(event, payload, (res) => {
      clearTimeout(timer);
      resolve(res);
    });
  });
}

function startServer(dataDir) {
  return spawn(process.execPath, ['server/dist/index.js'], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(PORT),
      VTT_PERSIST: '1',
      VTT_DATA_DIR: dataDir,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

async function waitForHealth() {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`${SERVER_URL}/api/health`);
      if (r.ok) return r;
    } catch {
      // retry
    }
    await sleep(150);
  }
  throw new Error(`Server failed to boot on port ${PORT}`);
}

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✅ ${name}`);
  } catch (err) {
    failed++;
    console.error(`  ❌ ${name}\n     ${err.stack || err.message}`);
  }
}

console.log('\n[Test Suite 2] v1.0 Server Security, Disk Persistence & Live Socket.io Integration');

const tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'arcane-vtt-test-'));
let serverProc = startServer(tmpDataDir);
let dmSock;
let plSock;
let intruderSock;
let coDmSock;

try {
  await test('1. Health endpoint & HTTP security headers', async () => {
    const res = await waitForHealth();
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'SAMEORIGIN');
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.version, '1.0.0');
    assert.equal(typeof body.activeRooms, 'number');
  });

  dmSock = createClient(SERVER_URL, { transports: ['websocket'] });
  plSock = createClient(SERVER_URL, { transports: ['websocket'] });
  intruderSock = createClient(SERVER_URL, { transports: ['websocket'] });
  coDmSock = createClient(SERVER_URL, { transports: ['websocket'] });
  await Promise.all([
    new Promise((r) => dmSock.once('connect', r)),
    new Promise((r) => plSock.once('connect', r)),
    new Promise((r) => intruderSock.once('connect', r)),
    new Promise((r) => coDmSock.once('connect', r)),
  ]);

  let dmState = null;
  let plState = null;
  const dmReactions = [];
  const dmProvocations = [];
  dmSock.on('combat:updated', ({ combat }) => { if (dmState) dmState.combat = combat; });
  plSock.on('combat:updated', ({ combat }) => { if (plState) plState.combat = combat; });
  dmSock.on('map:updated', ({ map }) => { if (dmState) dmState.battleMap = map; });
  dmSock.on('map:patched', ({ patch }) => {
    if (dmState && patch) {
      assert.equal(patch.imageUrl, undefined, 'Delta map:patched must never re-send imageUrl');
      dmState.battleMap = { ...dmState.battleMap, ...patch };
    }
  });
  dmSock.on('token:upserted', ({ token }) => {
    if (dmState && token && !dmState.battleMap.tokens.some((t) => t.id === token.id)) {
      dmState.battleMap.tokens.push(token);
    }
  });
  dmSock.on('combat:reaction-window', ({ window: w }) => { if (w) dmReactions.push(w); });
  dmSock.on('dm:neutral-provoked', ({ prompt }) => { if (prompt) dmProvocations.push(prompt); });

  let roomCode = '';
  let dmSessionToken = '';

  await test('2. DM Anti-Spoiler Lock, SessionToken Anti-Hijack, Room Passcode & Co-DM Passcode Enforcement', async () => {
    const created = await emitAck(dmSock, 'room:create', {
      nickname: '房主DM',
      role: 'DM',
      clientId: 'dm-owner',
      roomPasscode: 'dragon42',
      dmPasscode: 'codm99',
    });
    assert.equal(created.ok, true);
    assert.ok(created.sessionToken, 'Server must issue opaque sessionToken on room:create');
    dmSessionToken = created.sessionToken;
    dmState = created.state;
    roomCode = created.state.roomCode;
    assert.equal(dmState.security.dmLocked, true);
    assert.equal(dmState.security.roomPasscode, 'dragon42');

    // Wrong room passcode blocked
    const badRoom = await emitAck(plSock, 'room:join', {
      roomCode,
      nickname: '玩家甲',
      role: 'PL',
      clientId: 'pl-1',
      roomPasscode: 'wrong',
    });
    assert.equal(badRoom.ok, false);
    assert.equal(badRoom.needRoomPasscode, true);

    // Correct room passcode joins as PL & strips passcode strings & socketId!
    const okPl = await emitAck(plSock, 'room:join', {
      roomCode,
      nickname: '玩家甲',
      role: 'PL',
      clientId: 'pl-1',
      roomPasscode: 'dragon42',
    });
    assert.equal(okPl.ok, true);
    plState = okPl.state;
    assert.equal(plState.security.hasRoomPasscode, true);
    assert.equal(plState.security.roomPasscode, undefined, 'PL view must never expose roomPasscode string');
    assert.equal(plState.security.dmPasscode, undefined, 'PL view must never expose dmPasscode string');

    // Intruder trying to HIJACK DM by spoofing leaked clientId: 'dm-owner' WITHOUT sessionToken MUST BE REJECTED!
    const hijackDm = await emitAck(intruderSock, 'room:join', {
      roomCode,
      nickname: '劫持者',
      role: 'DM',
      clientId: 'dm-owner',
      roomPasscode: 'dragon42',
    });
    assert.equal(hijackDm.ok, false, 'Spoofing DM clientId without sessionToken must be rejected');
    assert.equal(hijackDm.needDmPasscode, true);

    // Intruder trying to spoof DM with a new clientId without dmPasscode is rejected!
    const badDm = await emitAck(intruderSock, 'room:join', {
      roomCode,
      nickname: '窥屏者',
      role: 'DM',
      clientId: 'dm-spoof',
      roomPasscode: 'dragon42',
    });
    assert.equal(badDm.ok, false);
    assert.equal(badDm.needDmPasscode, true);

    // Authorized Co-DM with dmPasscode succeeds!
    const okCoDm = await emitAck(coDmSock, 'room:join', {
      roomCode,
      nickname: '副DM',
      role: 'DM',
      clientId: 'dm-co',
      roomPasscode: 'dragon42',
      dmPasscode: 'codm99',
    });
    assert.equal(okCoDm.ok, true);
  });

  await test('3. Live 5e Integration: Neutral Provocation, Force Wall, Mounted Move & Bandit Parry', async () => {
    const hero = createDefaultCharacter('盾战英雄');
    hero.hp = { current: 45, max: 45, temp: 0 };
    hero.ac = 18;
    hero.featuresAndNotes = '专长：机动、盾牌大师';
    hero.inventory = [{ id: 's1', name: '盾牌', kind: 'shield', quantity: 1, weightLb: 6, equipped: true, acBonus: 2, summary: '' }];
    plSock.emit('character:sync-summary', { name: '盾战英雄', className: '战士', level: 5, hp: 45, maxHp: 45, ac: 18, speed: 30, initBonus: 2, passivePerception: 12, conditions: [] });
    plSock.emit('character:sync-sheet', { sheet: hero });
    await sleep(120);

    await emitAck(dmSock, 'combat:add-all-online-pcs', {});
    dmSock.emit('combat:add-combatant', { name: '中立守卫', type: 'npc', hp: 16, maxHp: 16, ac: 15, initBonus: 1 });
    dmSock.emit('combat:add-combatant', { name: '强盗首领', type: 'monster', hp: 65, maxHp: 65, ac: 15, initBonus: 3, statBlock: findSrdMonsterById('srd-bandit-captain') });
    await sleep(150);

    const pcCmb = dmState.combat.combatants.find((c) => c.type === 'pc');
    const guard = dmState.combat.combatants.find((c) => c.name === '中立守卫');
    const boss = dmState.combat.combatants.find((c) => c.name === '强盗首领');

    // Attacking Neutral NPC triggers DM provocation
    await emitAck(plSock, 'dice:roll', { expression: '1d20+6', label: '攻击卫兵', meta: { isAttack: true, targetCombatantId: guard.id } });
    await sleep(120);
    assert.ok(dmProvocations.some((p) => p.targetName === '中立守卫'));

    // Wall of Force created & removed on concentration break
    plSock.emit('combat:apply-target-effect', { targetCombatantId: pcCmb.id, casterCombatantId: pcCmb.id, kind: 'wall_of_force', effectName: '力墙术', x: 256, y: 256 });
    await sleep(120);
    assert.equal((dmState.battleMap.walls || []).filter((w) => w.isForceWall).length, 1);
    plSock.emit('combat:apply-target-effect', { targetCombatantId: pcCmb.id, kind: 'remove_condition', condition: '专注', effectName: '结束专注' });
    await sleep(120);
    assert.equal((dmState.battleMap.walls || []).filter((w) => w.isForceWall).length, 0);

    // Bandit Captain Parry reaction window & +2 AC deflect
    const atk = await emitAck(plSock, 'dice:roll', { expression: '1d2+14', label: '长剑', senderOverride: pcCmb.name, meta: { isAttack: true, targetCombatantId: boss.id, attackIsMelee: true } });
    await sleep(120);
    assert.ok(dmReactions.some((w) => w.targetCombatantId === boss.id && w.eligibleSpells.includes('monster_parry')));
    const parryRes = await emitAck(dmSock, 'combat:resolve-reaction-spell', {
      spellKind: 'monster_parry',
      casterCombatantId: boss.id,
      casterName: boss.name,
      castLevel: 1,
      attackRollTotal: atk.entry.roll.total,
      targetAcBefore: 15,
    });
    assert.equal(parryRes.deflected, true);

    // Plain Fighter PL without spells/mount cannot arbitrarily spawn companion tokens!
    const badComp = await emitAck(plSock, 'token:add', {
      token: { name: '偷渡魔宠', kind: 'Companion', companionKind: 'familiar', x: 128, y: 128, sizeInCells: 1, color: '#a855f7', isHidden: false },
    });
    assert.equal(badComp.ok, false, 'PL without Find Familiar / Pact of the Chain cannot spawn familiar');
    const badMount = await emitAck(plSock, 'token:add', {
      token: { name: '白嫖战马', kind: 'Companion', companionKind: 'mount', x: 128, y: 128, sizeInCells: 2, color: '#d97706', isHidden: false },
    });
    assert.equal(badMount.ok, false, 'PL without mount item or Find Steed cannot spawn mount');

    // Grant PL a Warhorse in inventory -> now spawning a mount succeeds!
    hero.inventory.push({ id: 'horse-1', name: '战马（坐骑）', kind: 'gear', quantity: 1, weightLb: 0, equipped: false, summary: '' });
    plSock.emit('character:sync-sheet', { sheet: hero });
    await sleep(100);
    const okMount = await emitAck(plSock, 'token:add', {
      token: { name: '盾战英雄·战马', kind: 'Companion', companionKind: 'mount', x: 192, y: 128, sizeInCells: 2, color: '#d97706', isHidden: false },
    });
    assert.equal(okMount.ok, true, 'PL owning Warhorse item CAN spawn mount token');

    // Verify Neutral NPC is sanitized on PL view (no exact HP/AC/statBlock leak!)
    const plGuard = plState.combat.combatants.find((c) => c.name === '中立守卫');
    assert.ok(plGuard, 'Neutral NPC visible to PL');
    assert.equal(plGuard.hp, undefined, 'Neutral NPC must not leak exact HP to PL');
    assert.equal(plGuard.ac, undefined, 'Neutral NPC must not leak exact AC to PL');
    assert.equal(plGuard.statBlock, undefined, 'Neutral NPC must not leak statBlock to PL');

    // Verify PL cannot trigger boss reaction or cast polymorph / dispel / use-item as boss!
    const illegalRx = await emitAck(plSock, 'combat:resolve-reaction-spell', {
      spellKind: 'monster_parry',
      casterCombatantId: boss.id,
      casterName: boss.name,
      castLevel: 1,
    });
    assert.equal(illegalRx.ok, false, 'PL must not be able to trigger monster reaction');

    const illegalPoly = await emitAck(plSock, 'combat:cast-polymorph', {
      casterCombatantId: boss.id,
      casterName: boss.name,
      targetCombatantId: pcCmb.id,
      beastForm: { beastId: 'sheep', name: '绵羊', cr: '0', hp: 1, maxHp: 1, ac: 10, speed: 20, sizeInCells: 1, abilities: { str: 2, dex: 10, con: 10, int: 2, wis: 10, cha: 5 }, traits: [], actions: [] },
    });
    assert.equal(illegalPoly.ok, false, 'PL must not cast polymorph using monster casterCombatantId');

    const illegalDispel = await emitAck(plSock, 'combat:cast-dispel-magic', {
      casterCombatantId: boss.id,
      casterName: boss.name,
      targetCombatantId: pcCmb.id,
      castLevel: 5,
      spellAbilityMod: 5,
    });
    assert.equal(illegalDispel.ok, false, 'PL must not cast dispel magic using monster casterCombatantId');

    const illegalItem = await emitAck(plSock, 'combat:use-item', {
      actorCombatantId: boss.id,
      actorName: boss.name,
      itemName: '盗用怪物药水',
      effectType: 'heal',
      diceExpr: '2d4+2',
      targetCombatantId: pcCmb.id,
    });
    assert.equal(illegalItem.ok, false, 'PL must not use item on behalf of non-owned actorCombatantId');

    // Verify invalid dice formula does NOT crash server!
    const badDice = await emitAck(plSock, 'combat:use-item', {
      itemName: '损坏药水',
      effectType: 'heal',
      diceExpr: 'INVALID_FORMULA!!!',
      targetCombatantId: pcCmb.id,
    });
    assert.equal(badDice.ok, false, 'Invalid dice formula safely caught by socket wrapper');

    // Add persistent wall + closed secret door (verify secret door masked as wall on PL!)
    await emitAck(dmSock, 'map:add-wall', { x1: 128, y1: 128, x2: 256, y2: 128, kind: 'door' });
    await emitAck(dmSock, 'map:add-wall', { x1: 256, y1: 128, x2: 384, y2: 128, kind: 'secret_door' });
    // Wait for debounced disk write (1200ms)
    await sleep(1500);
  });

  await test('4. Disk Auto-Persistence Survives Server Restart (with SessionToken & Secret Door Masking)', async () => {
    const persistedFile = path.join(tmpDataDir, `${roomCode}.json`);
    assert.equal(fs.existsSync(persistedFile), true, 'Room JSON persisted to disk');

    dmSock.disconnect();
    plSock.disconnect();
    intruderSock.disconnect();
    coDmSock.disconnect();
    serverProc.kill();
    await sleep(300);

    // Boot fresh server reading the same VTT_DATA_DIR
    serverProc = startServer(tmpDataDir);
    await waitForHealth();

    const reconnectDm = createClient(SERVER_URL, { transports: ['websocket'] });
    const reconnectPl = createClient(SERVER_URL, { transports: ['websocket'] });
    await Promise.all([
      new Promise((r) => reconnectDm.once('connect', r)),
      new Promise((r) => reconnectPl.once('connect', r)),
    ]);
    const rejoin = await emitAck(reconnectDm, 'room:join', {
      roomCode,
      nickname: '房主DM',
      role: 'DM',
      clientId: 'dm-owner',
      sessionToken: dmSessionToken,
    });
    const rejoinPl = await emitAck(reconnectPl, 'room:join', {
      roomCode,
      nickname: '玩家甲',
      role: 'PL',
      clientId: 'pl-1',
      roomPasscode: 'dragon42',
    });

    assert.equal(rejoin.ok, true, 'Persisted room restored after server restart with valid sessionToken');
    assert.ok(rejoin.state.combat.combatants.some((c) => c.name === '强盗首领'), 'Combatant restored');
    assert.ok((rejoin.state.battleMap.walls || []).some((w) => w.kind === 'door'), 'Map door wall restored');
    assert.equal(rejoinPl.ok, true);
    const plWalls = rejoinPl.state.battleMap.walls || [];
    assert.equal(plWalls.some((w) => w.kind === 'secret_door'), false, 'PL must never see secret_door kind');
    assert.ok(plWalls.some((w) => w.kind === 'wall' && w.x1 === 256), 'Closed secret_door must be disguised as solid wall for PL');

    // Verify malformed partial snapshot does NOT crash server!
    const badSnap = await emitAck(reconnectDm, 'room:import-snapshot', { snapshot: { battleMap: {}, combat: {} } });
    assert.equal(badSnap.ok, true, 'Malformed partial snapshot safely normalized without crashing');
    const healthAfter = await fetch(`${SERVER_URL}/api/health`);
    assert.equal(healthAfter.ok, true, 'Server remains healthy after malformed snapshot');

    reconnectDm.disconnect();
    reconnectPl.disconnect();
  });
} finally {
  dmSock?.disconnect();
  plSock?.disconnect();
  intruderSock?.disconnect();
  coDmSock?.disconnect();
  serverProc?.kill();
  try {
    fs.rmSync(tmpDataDir, { recursive: true, force: true });
  } catch {
    // ignore cleanup errors on Windows
  }
}

console.log(`  Summary: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
