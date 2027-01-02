import React, { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { ArrowUpCircle, Download, KeyRound, Lock, Settings, ShieldCheck, Unlock, Upload, Users, X } from 'lucide-react';
import type { RoomSnapshotExport } from '@dnd-vtt/shared';
import { getSocket } from '../../stores/socket';
import { useVttStore } from '../../stores/useVttStore';
import { downloadJsonFile } from '../../utils/imageCompress';

export const RoomSettingsModal: React.FC = () => {
  const {
    roomCode,
    role,
    members,
    houseRules,
    updateHouseRules,
    roomSecurity,
    updateRoomSecurity,
    roomSettingsOpen,
    setRoomSettingsOpen,
    pushToast,
  } = useVttStore(
    useShallow((s) => ({
      roomCode: s.roomCode,
      role: s.role,
      members: s.members,
      houseRules: s.houseRules,
      updateHouseRules: s.updateHouseRules,
      roomSecurity: s.roomSecurity,
      updateRoomSecurity: s.updateRoomSecurity,
      roomSettingsOpen: s.roomSettingsOpen,
      setRoomSettingsOpen: s.setRoomSettingsOpen,
      pushToast: s.pushToast,
    }))
  );
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [roomPassInput, setRoomPassInput] = useState(roomSecurity?.roomPasscode || '');
  const [dmPassInput, setDmPassInput] = useState(roomSecurity?.dmPasscode || '');

  useEffect(() => {
    setRoomPassInput(roomSecurity?.roomPasscode || '');
    setDmPassInput(roomSecurity?.dmPasscode || '');
  }, [roomSecurity?.roomPasscode, roomSecurity?.dmPasscode, roomSettingsOpen]);

  if (!roomSettingsOpen) return null;

  const isDm = role === 'DM';
  const plMembers = members.filter((m) => m.role === 'PL');

  const togglePlDiy = (targetClientId: string) => {
    const cur = houseRules.plDiyAllowedClientIds || [];
    const exists = cur.includes(targetClientId);
    const next = exists ? cur.filter((id) => id !== targetClientId) : [...cur, targetClientId];
    updateHouseRules({ plDiyAllowedClientIds: next });
  };

  const handleExportRoom = () => {
    getSocket().emit(
      'room:export-snapshot',
      (res: { ok: boolean; snapshot?: RoomSnapshotExport; error?: string }) => {
        if (res?.ok && res.snapshot) {
          downloadJsonFile(res.snapshot, `dnd5e-room-${roomCode}-${Date.now()}.json`);
          pushToast('完整跑团快照（含地图/各场景迷雾/先攻/全体玩家角色卡/日志/模组）已导出', 'gold');
        } else {
          pushToast(res?.error || '导出失败', 'error');
        }
      }
    );
  };

  const handleImportRoom = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const snapshot = JSON.parse(text) as Partial<RoomSnapshotExport>;
      if (
        !snapshot ||
        typeof snapshot !== 'object' ||
        (!snapshot.battleMap && !snapshot.combat && !snapshot.module)
      ) {
        pushToast('该文件不是有效的整房状态存档（缺少地图/先攻/模组数据）', 'error');
        return;
      }
      const ok = await useVttStore.getState().requestConfirm({
        title: '覆盖当前整房状态？',
        message: '导入整房存档将覆盖当前的地图、先攻战斗、冒险日志、模组以及存档中包含的玩家角色卡，无法撤销。确定继续吗？',
        confirmLabel: '确认覆盖导入',
        tone: 'danger',
      });
      if (!ok) return;
      getSocket().emit(
        'room:import-snapshot',
        { snapshot },
        (res: { ok: boolean; error?: string }) => {
          if (res?.ok) {
            pushToast('整房状态存档导入成功！', 'gold');
            setRoomSettingsOpen(false);
          } else {
            pushToast(res?.error || '导入失败', 'error');
          }
        }
      );
    } catch {
      pushToast('JSON 文件格式解析失败', 'error');
    }
  };

  return (
    <div
      className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={() => setRoomSettingsOpen(false)}
    >
      <div
        className="fantasy-panel animate-modal-pop flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-gold-500/45 bg-obsidian-950 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-obsidian-700/80 bg-obsidian-900/90 px-4 py-3">
          <div className="flex items-center gap-2">
            <Settings className="h-4 w-4 text-gold-400" />
            <h2 className="font-fantasy text-base font-bold text-gold-300">
              房间设置与 5e 房规中心
            </h2>
            {!isDm && (
              <span className="rounded bg-obsidian-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                仅 DM 可修改
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setRoomSettingsOpen(false)}
            className="rounded-lg p-1 text-slate-400 hover:bg-obsidian-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
          {/* Section 0: Room Security & DM Lock */}
          {isDm && (
            <div className="space-y-2.5 rounded-xl border border-gold-500/35 bg-obsidian-900/70 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-bold text-gold-300">
                  <KeyRound className="h-4 w-4" />
                  房间安全与 DM 防剧透锁
                </div>
                <button
                  type="button"
                  onClick={() => updateRoomSecurity({ dmLocked: !roomSecurity?.dmLocked })}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                    roomSecurity?.dmLocked
                      ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200'
                      : 'border-amber-400/70 bg-amber-500/20 text-amber-200'
                  }`}
                >
                  {roomSecurity?.dmLocked ? (
                    <>
                      <Lock className="h-3 w-3" /> DM 身份已锁定
                    </>
                  ) : (
                    <>
                      <Unlock className="h-3 w-3" /> DM 未锁定
                    </>
                  )}
                </button>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[10px] text-slate-400">
                    房间加入密码（留空不设密）
                  </label>
                  <input
                    type="password"
                    autoComplete="off"
                    value={roomPassInput}
                    onChange={(e) => setRoomPassInput(e.target.value)}
                    placeholder="新玩家加入时校验"
                    maxLength={32}
                    className="w-full rounded-lg border border-obsidian-700 bg-obsidian-950 px-2.5 py-1.5 text-xs text-slate-100 focus:border-gold-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] text-slate-400">
                    联席 DM 口令（留空仅房主可做 DM）
                  </label>
                  <input
                    type="password"
                    autoComplete="off"
                    value={dmPassInput}
                    onChange={(e) => setDmPassInput(e.target.value)}
                    placeholder="供协管 DM 加入"
                    maxLength={32}
                    className="w-full rounded-lg border border-obsidian-700 bg-obsidian-950 px-2.5 py-1.5 text-xs text-slate-100 focus:border-gold-400 focus:outline-none"
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() =>
                    updateRoomSecurity({
                      roomPasscode: roomPassInput,
                      dmPasscode: dmPassInput,
                    })
                  }
                  className="rounded-lg bg-gold-500/20 px-3 py-1 text-[11px] font-bold text-gold-200 border border-gold-400/50 hover:bg-gold-500/30"
                >
                  保存安全口令
                </button>
              </div>
            </div>
          )}

          {/* Section 1: 5e House Rules */}
          <div className="space-y-2.5 rounded-xl border border-obsidian-800 bg-obsidian-900/70 p-3.5">
            <div className="flex items-center gap-1.5 font-bold text-gold-300">
              <ShieldCheck className="h-4 w-4" />
              桌面房规开关
            </div>

            <div className="flex items-center justify-between gap-3 rounded-lg border border-obsidian-800 bg-obsidian-950/80 px-3 py-2.5">
              <div>
                <div className="font-bold text-slate-100">📖 冒险日志战况画面描写</div>
                <div className="text-[11px] text-slate-400">
                  伤势恶化、击杀、重击与未命中时自动附带按生物特征定制的奇幻战报描写（不剧透血量）
                </div>
              </div>
              <button
                type="button"
                disabled={!isDm}
                onClick={() =>
                  updateHouseRules({ narrativeLogEnabled: !houseRules.narrativeLogEnabled })
                }
                className={`shrink-0 rounded-lg border px-3 py-1.5 text-[11px] font-bold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                  houseRules.narrativeLogEnabled
                    ? 'border-gold-400 bg-gold-500/20 text-gold-200'
                    : 'border-obsidian-700 bg-obsidian-900 text-slate-400'
                }`}
              >
                {houseRules.narrativeLogEnabled ? '已开启' : '已关闭'}
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-lg border border-obsidian-800 bg-obsidian-950/80 px-3 py-2.5">
              <div>
                <div className="font-bold text-slate-100">🧪 自饮药水动作经济</div>
                <div className="text-[11px] text-slate-400">
                  切换玩家自己喝治疗药水消耗「附赠动作 (BG3/2024)」或「标准动作 (2014 PHB)」
                </div>
              </div>
              <button
                type="button"
                disabled={!isDm}
                onClick={() =>
                  updateHouseRules({ potionBonusAction: !houseRules.potionBonusAction })
                }
                className={`shrink-0 rounded-lg border px-3 py-1.5 text-[11px] font-bold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                  houseRules.potionBonusAction
                    ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200'
                    : 'border-amber-400/70 bg-amber-500/20 text-amber-200'
                }`}
              >
                {houseRules.potionBonusAction ? '附赠动作 (BG3)' : '标准动作 (2014)'}
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-lg border border-obsidian-800 bg-obsidian-950/80 px-3 py-2.5">
              <div>
                <div className="font-bold text-slate-100">💚 死亡豁免累计 3 次成功</div>
                <div className="text-[11px] text-slate-400">
                  严格 5e 规则仅进入「伤势稳定 (0 HP 昏迷)」；开启房规后 3 次成功将立即回 1 HP 苏醒
                </div>
              </div>
              <button
                type="button"
                disabled={!isDm}
                onClick={() =>
                  updateHouseRules({
                    deathSaveThreeSuccessHeal: !houseRules.deathSaveThreeSuccessHeal,
                  })
                }
                className={`shrink-0 rounded-lg border px-3 py-1.5 text-[11px] font-bold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                  houseRules.deathSaveThreeSuccessHeal
                    ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200'
                    : 'border-obsidian-700 bg-obsidian-900 text-slate-300'
                }`}
              >
                {houseRules.deathSaveThreeSuccessHeal ? '房规·回 1 HP 苏醒' : '标准 5e·仅稳定'}
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-lg border border-obsidian-800 bg-obsidian-950/80 px-3 py-2.5">
              <div>
                <div className="font-bold text-slate-100">📜 魔法卷轴职业限制 (DMG p.200)</div>
                <div className="text-[11px] text-slate-400">
                  标准 DMG 仅限法术在职业法术列表内的角色阅读；开启房规后任意职业均可阅读魔法卷轴
                </div>
              </div>
              <button
                type="button"
                disabled={!isDm}
                onClick={() =>
                  updateHouseRules({
                    anyClassCanUseScrolls: !houseRules.anyClassCanUseScrolls,
                  })
                }
                className={`shrink-0 rounded-lg border px-3 py-1.5 text-[11px] font-bold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                  houseRules.anyClassCanUseScrolls
                    ? 'border-purple-400/70 bg-purple-500/20 text-purple-200'
                    : 'border-obsidian-700 bg-obsidian-900 text-slate-300'
                }`}
              >
                {houseRules.anyClassCanUseScrolls ? '房规·任意职业可读' : '标准 DMG·限职业'}
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-lg border border-obsidian-800 bg-obsidian-950/80 px-3 py-2.5">
              <div>
                <div className="font-bold text-slate-100">🤝 5 尺扶起濒死倒地队友 (BG3 房规)</div>
                <div className="text-[11px] text-slate-400">
                  标准 5e 须医药 DC 10 稳伤（0 HP）或治疗唤醒；开启后 5 尺内耗 1 动作可直接拉起 0 HP 队友恢复 1 HP（不适用于 3 败阵亡）
                </div>
              </div>
              <button
                type="button"
                disabled={!isDm}
                onClick={() =>
                  updateHouseRules({
                    bg3HelpUpEnabled: !houseRules.bg3HelpUpEnabled,
                  })
                }
                className={`shrink-0 rounded-lg border px-3 py-1.5 text-[11px] font-bold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                  houseRules.bg3HelpUpEnabled
                    ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200'
                    : 'border-obsidian-700 bg-obsidian-900 text-slate-300'
                }`}
              >
                {houseRules.bg3HelpUpEnabled ? 'BG3 房规·1HP拉起' : '标准 5e·仅稳伤/治疗'}
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-lg border border-obsidian-800 bg-obsidian-950/80 px-3 py-2.5">
              <div>
                <div className="font-bold text-slate-100">⚔️ 夹击造优 (DMG p.251 可选房规)</div>
                <div className="text-[11px] text-slate-400">
                  两名清醒的同阵营单位站在目标相对两侧 5 尺内时，双方对该目标的近战攻击自动获得优势
                </div>
              </div>
              <button
                type="button"
                disabled={!isDm}
                onClick={() =>
                  updateHouseRules({
                    flankingAdvantage: !houseRules.flankingAdvantage,
                  })
                }
                className={`shrink-0 rounded-lg border px-3 py-1.5 text-[11px] font-bold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                  houseRules.flankingAdvantage
                    ? 'border-gold-400/70 bg-gold-500/20 text-gold-200'
                    : 'border-obsidian-700 bg-obsidian-900 text-slate-400'
                }`}
              >
                {houseRules.flankingAdvantage ? '已开启夹击优势' : '已关闭（标准5e）'}
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-lg border border-obsidian-800 bg-obsidian-950/80 px-3 py-2.5">
              <div>
                <div className="font-bold text-slate-100">🎒 变体负重减速 (PHB p.176)</div>
                <div className="text-[11px] text-slate-400">
                  背包总重超 5×力量 时移动 -10 尺；超 10×力量 时移动 -20 尺且物理检定与攻击劣势
                </div>
              </div>
              <button
                type="button"
                disabled={!isDm}
                onClick={() =>
                  updateHouseRules({
                    encumbranceSpeedPenalty: !houseRules.encumbranceSpeedPenalty,
                  })
                }
                className={`shrink-0 rounded-lg border px-3 py-1.5 text-[11px] font-bold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                  houseRules.encumbranceSpeedPenalty
                    ? 'border-amber-400/70 bg-amber-500/20 text-amber-200'
                    : 'border-obsidian-700 bg-obsidian-900 text-slate-400'
                }`}
              >
                {houseRules.encumbranceSpeedPenalty ? '已开启变体负重' : '已关闭（标准负重）'}
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-lg border border-obsidian-800 bg-obsidian-950/80 px-3 py-2.5">
              <div>
                <div className="font-bold text-slate-100">🌊 水下战斗环境 (PHB p.198)</div>
                <div className="text-[11px] text-slate-400">
                  水下非穿刺近战武器攻击自动劣势（除非拥有游泳速度），且全体水下单位自动获得火焰伤害抗性
                </div>
              </div>
              <button
                type="button"
                disabled={!isDm}
                onClick={() =>
                  updateHouseRules({
                    underwaterCombat: !houseRules.underwaterCombat,
                  })
                }
                className={`shrink-0 rounded-lg border px-3 py-1.5 text-[11px] font-bold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                  houseRules.underwaterCombat
                    ? 'border-sky-400/70 bg-sky-500/20 text-sky-200'
                    : 'border-obsidian-700 bg-obsidian-900 text-slate-400'
                }`}
              >
                {houseRules.underwaterCombat ? '🌊 水下环境中' : '陆地环境（默认）'}
              </button>
            </div>
          </div>

          {/* Section 2: PL Character Sheet DIY Permission Control */}
          <div className="space-y-2.5 rounded-xl border border-obsidian-800 bg-obsidian-900/70 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-bold text-gold-300">
                <Users className="h-4 w-4" />
                PL 升级配额与 DIY 权限
              </div>
              <div className="flex items-center gap-1.5">
                {isDm && plMembers.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      getSocket().emit(
                        'dm:grant-level-up',
                        { targetClientId: 'all', delta: 1 },
                        (res: { ok: boolean }) => {
                          if (res?.ok) pushToast('⬆️ 已向全体 PL 授予 +1 次升级机会！', 'gold');
                        }
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/60 bg-emerald-500/20 px-2.5 py-1 text-[11px] font-bold text-emerald-200 hover:bg-emerald-500/35"
                  >
                    <ArrowUpCircle className="h-3 w-3" /> 全员 +1 升级
                  </button>
                )}
                <button
                  type="button"
                  disabled={!isDm}
                  onClick={() => updateHouseRules({ allowAllPlDiy: !houseRules.allowAllPlDiy })}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                    houseRules.allowAllPlDiy
                      ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200'
                      : 'border-obsidian-700 bg-obsidian-950 text-slate-300'
                  }`}
                >
                  {houseRules.allowAllPlDiy ? (
                    <>
                      <Unlock className="h-3 w-3" /> 全体 PL 已解锁
                    </>
                  ) : (
                    <>
                      <Lock className="h-3 w-3" /> 仅允许规则内操作
                    </>
                  )}
                </button>
              </div>
            </div>
            <p className="text-[11px] text-slate-400">
              未授权时，PL 仍可正常车卡、升级、穿脱装备、使用药水、短/长休与扣血，但不可直接手改六维、最大 HP、AC、等级或自授激励点。
            </p>

            {plMembers.length === 0 ? (
              <div className="rounded-lg border border-dashed border-obsidian-700 py-3 text-center text-[11px] text-slate-500">
                当前房间暂无 PL 玩家加入
              </div>
            ) : (
              <div className="space-y-1.5">
                {plMembers.map((m) => {
                  const allowed =
                    houseRules.allowAllPlDiy ||
                    (houseRules.plDiyAllowedClientIds || []).includes(m.clientId);
                  return (
                    <div
                      key={m.clientId}
                      className="flex items-center justify-between rounded-lg border border-obsidian-800 bg-obsidian-950/80 px-3 py-2"
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className={`h-2 w-2 rounded-full ${m.online ? 'bg-emerald-400' : 'bg-slate-600'}`}
                        />
                        <span className="font-bold text-slate-100">
                          {m.characterSummary?.name || m.nickname}
                        </span>
                        <span className="text-[10px] text-slate-400">({m.nickname})</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <div className="inline-flex items-center gap-1 rounded-md border border-obsidian-700 bg-obsidian-900 px-1.5 py-0.5 text-[10px]">
                          <span className="text-slate-400">可升级</span>
                          <span className="font-mono font-bold text-emerald-300">
                            {m.levelUpQuota || 0}
                          </span>
                          {isDm && (
                            <button
                              type="button"
                              onClick={() =>
                                getSocket().emit(
                                  'dm:grant-level-up',
                                  {
                                    targetClientId: m.clientId,
                                    delta: 1,
                                  },
                                  (res: { ok?: boolean; error?: string }) => {
                                    if (res?.ok) {
                                      pushToast(`⬆️ 已向【${m.characterSummary?.name || m.nickname}】授予 +1 升级次数`, 'gold');
                                    } else if (res?.error) {
                                      pushToast(res.error, 'error');
                                    }
                                  }
                                )
                              }
                              className="rounded bg-emerald-500/25 px-1 font-bold text-emerald-200 hover:bg-emerald-500/40"
                            >
                              +1
                            </button>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={!isDm || houseRules.allowAllPlDiy}
                          onClick={() => togglePlDiy(m.clientId)}
                          className={`rounded-md border px-2.5 py-1 text-[11px] font-bold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                            allowed
                              ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                              : 'border-obsidian-700 bg-obsidian-900 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {allowed ? '🔓 允许 DIY' : '🔒 规则锁定'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Section 3: DM Room Snapshot Save/Load */}
          {isDm && (
            <div className="space-y-2 rounded-xl border border-obsidian-800 bg-obsidian-900/70 p-3.5">
              <div className="font-bold text-gold-300">💾 完整跑团快照（地图 / 各场景迷雾 / 先攻 / 全体角色卡 / 日志 / 模组）</div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleExportRoom}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-gold-500/40 bg-gold-500/15 px-3 py-2 font-bold text-gold-200 hover:bg-gold-500/25"
                >
                  <Download className="h-3.5 w-3.5" />
                  导出整房存档 (JSON)
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-obsidian-700 bg-obsidian-950 px-3 py-2 font-bold text-slate-200 hover:border-gold-500/40 hover:text-gold-200"
                >
                  <Upload className="h-3.5 w-3.5" />
                  导入整房存档 (JSON)
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleImportRoom}
                  className="hidden"
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
