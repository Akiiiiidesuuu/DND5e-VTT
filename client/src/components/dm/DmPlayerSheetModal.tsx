import React, { useEffect, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  ArrowUpCircle,
  Backpack,
  Coins,
  Eye,
  Flame,
  Gift,
  Heart,
  Plus,
  Save,
  ScrollText,
  Search,
  Shield,
  Sliders,
  Sparkles,
  Swords,
  Trash2,
  X,
} from 'lucide-react';
import {
  ABILITY_LIST,
  calcAbilityMod,
  calcProficiencyBonus,
  createSpellScrollItem5e,
  formatSigned,
  getCharacterSaveBonus5e,
  getCharacterSkillBonus5e,
  getRacialPassives5e,
  SKILL_LIST,
  SRD_EQUIPMENT_CATALOG,
  SRD_SPELLS,
  type AbilityKey,
  type CharacterSheet,
  type ClassResource,
  type InventoryItem,
  type ItemKind,
  type ProficiencyLevel,
  type SkillKey,
  type SpellLevel,
  type SpellSlotState,
  type WeaponProperty,
} from '@dnd-vtt/shared';
import { getSocket } from '../../stores/socket';
import { useVttStore } from '../../stores/useVttStore';

const SPELL_LEVELS: SpellLevel[] = [1, 2, 3, 4, 5, 6, 7, 8, 9];

function cycleProf(lv: ProficiencyLevel): ProficiencyLevel {
  return ((lv + 1) % 3) as ProficiencyLevel;
}

export const DmPlayerSheetModal: React.FC = () => {
  const {
    role,
    members,
    combat,
    inspectedPlayerClientId,
    setInspectedPlayerClientId,
    setDmOverrideTargetId,
    setDmBuffTarget,
    pushToast,
  } = useVttStore(
    useShallow((s) => ({
      role: s.role,
      members: s.members,
      combat: s.combat,
      inspectedPlayerClientId: s.inspectedPlayerClientId,
      setInspectedPlayerClientId: s.setInspectedPlayerClientId,
      setDmOverrideTargetId: s.setDmOverrideTargetId,
      setDmBuffTarget: s.setDmBuffTarget,
      pushToast: s.pushToast,
    }))
  );

  const [activeTab, setActiveTab] = useState<'stats' | 'items' | 'skills'>('stats');

  // Editable draft mirrors the selected player's CharacterSheet
  const [draft, setDraft] = useState<CharacterSheet | null>(null);
  const [dirty, setDirty] = useState(false);

  // Gift SRD item / scroll / custom item states
  const [giftMode, setGiftMode] = useState<'catalog' | 'scroll' | 'custom'>('catalog');
  const [catalogCategory, setCatalogCategory] = useState<'all' | 'weapon' | 'armor' | 'wondrous' | 'consumable'>('all');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [giftQty, setGiftQty] = useState(1);

  const [scrollSearch, setScrollSearch] = useState('');
  const [scrollLevelFilter, setScrollLevelFilter] = useState<number | 'all'>('all');

  const [customName, setCustomName] = useState('');
  const [customKind, setCustomKind] = useState<ItemKind>('weapon');
  const [customSummary, setCustomSummary] = useState('');
  const [customDamage, setCustomDamage] = useState('1d8+1');
  const [customDamageType, setCustomDamageType] = useState('挥砍');
  const [customExtraAtk, setCustomExtraAtk] = useState(1);
  const [customWeaponGrip, setCustomWeaponGrip] = useState<'one-handed' | 'two-handed' | 'versatile' | 'finesse'>('one-handed');
  const [customAcBonus, setCustomAcBonus] = useState(1);
  const [customHealDice, setCustomHealDice] = useState('2d4+2');

  const member =
    role === 'DM' && inspectedPlayerClientId
      ? members.find((m) => m.clientId === inspectedPlayerClientId)
      : undefined;
  const sheet = member?.characterSheet;

  const dirtyRef = React.useRef(false);
  dirtyRef.current = dirty;
  const lastClientIdRef = React.useRef<string | undefined>(undefined);
  const baseSnapshotRef = React.useRef<CharacterSheet | null>(null);

  useEffect(() => {
    const switchedPlayer = lastClientIdRef.current !== member?.clientId;
    lastClientIdRef.current = member?.clientId;
    if (!sheet) {
      setDraft(null);
      baseSnapshotRef.current = null;
      setDirty(false);
      return;
    }
    // Preserve DM's unsaved edits if the player merely spent a slot or took damage mid-edit!
    if (!switchedPlayer && dirtyRef.current) {
      return;
    }
    const cloned = JSON.parse(JSON.stringify(sheet)) as CharacterSheet;
    baseSnapshotRef.current = JSON.parse(JSON.stringify(sheet)) as CharacterSheet;
    setDraft(cloned);
    setDirty(false);
  }, [member?.clientId, sheet?.updatedAt]);

  const filteredCatalog = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    return SRD_EQUIPMENT_CATALOG.filter((item) => {
      if (catalogCategory === 'weapon' && item.kind !== 'weapon') return false;
      if (catalogCategory === 'armor' && item.kind !== 'armor' && item.kind !== 'shield') return false;
      if (catalogCategory === 'wondrous' && item.kind !== 'wondrous') return false;
      if (catalogCategory === 'consumable' && item.kind !== 'consumable' && item.kind !== 'gear') return false;
      if (!q) return true;
      return item.name.toLowerCase().includes(q) || item.summary.toLowerCase().includes(q);
    });
  }, [catalogCategory, catalogSearch]);

  const filteredScrolls = useMemo(() => {
    const q = scrollSearch.trim().toLowerCase();
    return SRD_SPELLS.filter((sp) => {
      if (scrollLevelFilter !== 'all' && sp.level !== scrollLevelFilter) return false;
      if (!q) return true;
      return (
        sp.name.toLowerCase().includes(q) ||
        sp.summary.toLowerCase().includes(q) ||
        `${sp.level}环`.includes(q)
      );
    }).sort((a, b) => a.level - b.level);
  }, [scrollSearch, scrollLevelFilter]);

  if (role !== 'DM' || !inspectedPlayerClientId || !member) return null;

  const pcCombatant = combat.combatants.find(
    (c) => c.type === 'pc' && c.ownerClientId === member.clientId
  );

  const handleGrantLevel = () => {
    getSocket().emit(
      'dm:grant-level-up',
      { targetClientId: member.clientId, delta: 1 },
      (res: { ok: boolean; error?: string }) => {
        if (res?.ok) {
          pushToast(`⬆️ 已向【${sheet?.name || member.nickname}】授予 +1 次升级机会！`, 'gold');
        } else {
          pushToast(res?.error || '发放失败', 'error');
        }
      }
    );
  };

  const handleSaveSheet = () => {
    if (!draft) return;
    const base = baseSnapshotRef.current;
    const editableKeys = [
      'level',
      'hp',
      'ac',
      'speed',
      'inspiration',
      'abilities',
      'savingThrows',
      'skills',
      'spellSlots',
      'pactSlots',
      'resources',
      'currency',
      'featuresAndNotes',
    ] as const;

    // Send ONLY fields DM actually modified to avoid clobbering concurrent PL edits (HP / spell slots / resources)
    const sheetPatch: Partial<CharacterSheet> = {};
    for (const k of editableKeys) {
      if (!base || JSON.stringify(draft[k]) !== JSON.stringify(base[k])) {
        (sheetPatch as Record<string, unknown>)[k] = draft[k];
      }
    }

    if (Object.keys(sheetPatch).length === 0) {
      setDirty(false);
      pushToast('未检测到改动，无需覆盖同步', 'info');
      return;
    }

    getSocket().emit(
      'dm:update-player-sheet',
      {
        targetClientId: member.clientId,
        sheetPatch,
      },
      (res: { ok: boolean; error?: string }) => {
        if (res?.ok) {
          baseSnapshotRef.current = JSON.parse(JSON.stringify(draft)) as CharacterSheet;
          setDirty(false);
          pushToast(`👑 已增量保存并同步【${draft.name}】的 ${Object.keys(sheetPatch).length} 项改动！`, 'gold');
        } else {
          pushToast(res?.error || '保存失败', 'error');
        }
      }
    );
  };

  const handleGiftItem = (item: Omit<InventoryItem, 'id'>, qtyOverride?: number) => {
    const qty = Math.max(1, qtyOverride ?? giftQty);
    const giftItem: InventoryItem = {
      ...item,
      id: `gift-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      quantity: qty,
      equipped: false,
      attuned: false,
    };
    getSocket().emit(
      'dm:update-player-sheet',
      {
        targetClientId: member.clientId,
        giveItem: giftItem,
        summaryNote: `赏赐【${giftItem.name}】×${qty}`,
      },
      (res: { ok: boolean; error?: string }) => {
        if (res?.ok) {
          pushToast(`🎁 已将【${giftItem.name}】×${qty} 发放给【${draft?.name || member.nickname}】！`, 'gold');
        } else {
          pushToast(res?.error || '发放失败', 'error');
        }
      }
    );
  };

  const handleGiftCustomItem = () => {
    if (!customName.trim()) {
      pushToast('请输入自定义物品名称', 'warn');
      return;
    }
    const weaponProps: WeaponProperty[] =
      customWeaponGrip === 'two-handed'
        ? ['two-handed']
        : customWeaponGrip === 'versatile'
          ? ['versatile']
          : customWeaponGrip === 'finesse'
            ? ['finesse']
            : [];
    const item: Omit<InventoryItem, 'id'> = {
      name: customName.trim(),
      kind: customKind,
      slot:
        customKind === 'weapon'
          ? 'mainhand'
          : customKind === 'armor'
            ? 'armor'
            : customKind === 'shield'
              ? 'shield'
              : customKind === 'wondrous'
                ? 'other'
                : undefined,
      quantity: Math.max(1, giftQty),
      summary:
        customSummary.trim() ||
        (customKind === 'weapon'
          ? `DM 赏赐武器：命中 ${formatSigned(customExtraAtk)}，伤害 ${customDamage} ${customDamageType}`
          : customKind === 'consumable'
            ? `消耗品：使用回复 ${customHealDice}`
            : 'DM 赏赐自定义物品'),
      acBonus:
        customKind === 'shield' || customKind === 'wondrous'
          ? Math.max(0, customAcBonus) || undefined
          : undefined,
      armorBaseAc: customKind === 'armor' ? Math.max(10, 10 + customAcBonus) : undefined,
      armorCategory:
        customKind === 'armor' ? 'medium' : customKind === 'shield' ? 'shield' : undefined,
      linkedAttack:
        customKind === 'weapon'
          ? {
              name: customName.trim(),
              attackType: 'melee',
              ability: customWeaponGrip === 'finesse' ? 'dex' : 'str',
              proficient: true,
              extraAtkBonus: customExtraAtk,
              damageExpr: customDamage.trim() || '1d8',
              versatileDamageExpr: customWeaponGrip === 'versatile' ? '1d10' : undefined,
              weaponProperties: weaponProps,
              addAbilityToDamage: true,
              damageType: customDamageType.trim() || '挥砍',
              rangeFt: 5,
            }
          : undefined,
      consumableEffect:
        customKind === 'consumable'
          ? {
              effectType: 'heal',
              diceExpr: customHealDice.trim() || '2d4+2',
              rangeFt: 5,
              targetDisposition: 'ally',
              isPotion: true,
            }
          : undefined,
    };
    handleGiftItem(item, Math.max(1, giftQty));
    setCustomName('');
    setCustomSummary('');
  };

  const handleRemoveItem = async (itemId: string, itemName: string) => {
    const ok = await useVttStore.getState().requestConfirm({
      title: `移除物品【${itemName}】？`,
      message: `确定要从【${draft?.name || member.nickname}】的背包中移除【${itemName}】吗？`,
      confirmLabel: '确认移除',
      tone: 'danger',
    });
    if (!ok) return;
    getSocket().emit(
      'dm:update-player-sheet',
      {
        targetClientId: member.clientId,
        removeItemId: itemId,
        summaryNote: `移除物品【${itemName}】`,
      },
      (res: { ok: boolean; error?: string }) => {
        if (res?.ok) {
          pushToast(`已从【${draft?.name || member.nickname}】背包移除【${itemName}】`, 'info');
        } else {
          pushToast(res?.error || '移除失败', 'error');
        }
      }
    );
  };

  const updateDraft = (fn: (prev: CharacterSheet) => CharacterSheet) => {
    setDraft((prev) => (prev ? fn(prev) : prev));
    setDirty(true);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm animate-fade-in"
      onClick={() => setInspectedPlayerClientId(null)}
    >
      <div
        className="fantasy-panel animate-modal-pop flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-gold-500/50 bg-obsidian-950 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-obsidian-700/80 bg-obsidian-900/90 px-4 py-3">
          <div className="flex items-center gap-2">
            <Eye className="h-4 w-4 text-sky-400" />
            <h2 className="font-fantasy text-base font-bold text-gold-300">
              DM 角色管理台 · {draft?.name || member.characterSummary?.name || member.nickname}
            </h2>
            <span className="rounded bg-obsidian-800 px-1.5 py-0.5 text-[10px] text-slate-300">
              玩家：{member.nickname}
            </span>
            {(member.levelUpQuota || 0) > 0 && (
              <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                可升级 ×{member.levelUpQuota}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleGrantLevel}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/45 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold text-emerald-200 hover:bg-emerald-500/30"
            >
              <ArrowUpCircle className="h-3.5 w-3.5" />
              +1 升级次数
            </button>
            <button
              type="button"
              onClick={() => {
                setInspectedPlayerClientId(null);
                setDmBuffTarget({
                  combatantId: pcCombatant?.id,
                  targetClientId: member.clientId,
                  name: draft?.name || member.characterSummary?.name || member.nickname,
                });
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/45 bg-emerald-950/60 px-2.5 py-1 text-[11px] font-bold text-emerald-200 hover:bg-emerald-900/60"
            >
              <Sparkles className="h-3.5 w-3.5" />
              施加 Buff
            </button>
            {pcCombatant && (
              <button
                type="button"
                onClick={() => {
                  setInspectedPlayerClientId(null);
                  setDmOverrideTargetId(pcCombatant.id);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-gold-500/45 bg-gold-500/15 px-2.5 py-1 text-[11px] font-bold text-gold-200 hover:bg-gold-500/30"
              >
                <Sliders className="h-3.5 w-3.5" />
                战斗裁决
              </button>
            )}
            <button
              type="button"
              onClick={() => setInspectedPlayerClientId(null)}
              className="rounded-lg p-1 text-slate-400 hover:bg-obsidian-800 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        {draft && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-obsidian-800 bg-obsidian-900/60 px-4 py-2 text-xs">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setActiveTab('stats')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-bold transition ${
                  activeTab === 'stats'
                    ? 'border border-gold-400/60 bg-gold-500/20 text-gold-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Sliders className="h-3.5 w-3.5" />
                属性与数值编辑
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('items')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-bold transition ${
                  activeTab === 'items'
                    ? 'border border-gold-400/60 bg-gold-500/20 text-gold-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Gift className="h-3.5 w-3.5" />
                赏赐与管理物品 ({(draft.inventory || []).length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('skills')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-bold transition ${
                  activeTab === 'skills'
                    ? 'border border-gold-400/60 bg-gold-500/20 text-gold-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                技能、法术与资源
              </button>
            </div>

            {dirty && (
              <button
                type="button"
                onClick={handleSaveSheet}
                className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-gold-500 to-amber-400 px-3.5 py-1.5 text-xs font-extrabold text-obsidian-950 shadow-gold hover:brightness-110"
              >
                <Save className="h-3.5 w-3.5" />
                保存并实时同步给玩家
              </button>
            )}
          </div>
        )}

        {/* Body */}
        {!draft ? (
          <div className="p-8 text-center text-xs text-slate-400">
            该玩家尚未同步完整角色卡数据（等待玩家加载或变更人物卡后自动同步）。
          </div>
        ) : (
          (() => {
            const pb = draft.proficiencyBonusOverride ?? calcProficiencyBonus(draft.level);
            const passivePerc = 10 + getCharacterSkillBonus5e(draft, 'perception').bonus;
            const racial = getRacialPassives5e(draft.race);
            const inv = draft.inventory || [];

            return (
              <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
                {/* TAB 1: STATS & CORE ATTRIBUTES */}
                {activeTab === 'stats' && (
                  <>
                    {/* Identity & Core Vitals */}
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-obsidian-800 bg-obsidian-900/70 p-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-fantasy text-lg font-bold text-gold-300">
                            {draft.name}
                          </span>
                          <span className="rounded bg-obsidian-800 px-2 py-0.5 text-[11px] font-bold text-slate-200">
                            Lv.{draft.level} {draft.race} · {draft.className}
                            {draft.subclass ? ` (${draft.subclass})` : ''}
                          </span>
                          <span className="text-slate-400">
                            {draft.background} · {draft.alignment}
                          </span>
                        </div>
                        {racial.badges.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {racial.badges.map((b) => (
                              <span
                                key={b}
                                className="rounded bg-gold-500/15 px-1.5 py-0.5 text-[10px] text-gold-200"
                              >
                                {b}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2 text-[11px] font-mono text-slate-300">
                        <span className="rounded bg-obsidian-950 px-2 py-1">熟练 +{pb}</span>
                        <span className="rounded bg-obsidian-950 px-2 py-1">被动察觉 {passivePerc}</span>
                        <button
                          type="button"
                          onClick={() =>
                            updateDraft((p) => ({ ...p, inspiration: !p.inspiration }))
                          }
                          className={`rounded-lg border px-2.5 py-1 font-bold transition ${
                            draft.inspiration
                              ? 'border-gold-400 bg-gold-500/25 text-gold-200'
                              : 'border-obsidian-700 bg-obsidian-950 text-slate-400 hover:text-gold-200'
                          }`}
                        >
                          ⭐ 激励点：{draft.inspiration ? '有' : '无'}
                        </button>
                      </div>
                    </div>

                    {/* Editable Core Vitals */}
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-6">
                      <label className="space-y-1">
                        <span className="flex items-center gap-1 text-[11px] text-rose-300">
                          <Heart className="h-3 w-3" /> 当前 HP
                        </span>
                        <input
                          type="number"
                          value={draft.hp.current}
                          onChange={(e) =>
                            updateDraft((p) => ({
                              ...p,
                              hp: { ...p.hp, current: Math.max(0, Number(e.target.value) || 0) },
                            }))
                          }
                          className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2.5 py-1.5 font-mono text-sm font-bold text-emerald-300"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] text-slate-400">最大 HP</span>
                        <input
                          type="number"
                          value={draft.hp.max}
                          onChange={(e) =>
                            updateDraft((p) => ({
                              ...p,
                              hp: { ...p.hp, max: Math.max(1, Number(e.target.value) || 1) },
                            }))
                          }
                          className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2.5 py-1.5 font-mono text-sm font-bold text-slate-100"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] text-sky-300">临时 HP</span>
                        <input
                          type="number"
                          value={draft.hp.temp}
                          onChange={(e) =>
                            updateDraft((p) => ({
                              ...p,
                              hp: { ...p.hp, temp: Math.max(0, Number(e.target.value) || 0) },
                            }))
                          }
                          className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2.5 py-1.5 font-mono text-sm font-bold text-sky-300"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="flex items-center gap-1 text-[11px] text-sky-300">
                          <Shield className="h-3 w-3" /> AC
                        </span>
                        <input
                          type="number"
                          value={draft.ac}
                          onChange={(e) =>
                            updateDraft((p) => ({
                              ...p,
                              ac: Math.max(1, Number(e.target.value) || 10),
                            }))
                          }
                          className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2.5 py-1.5 font-mono text-sm font-bold text-white"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] text-slate-400">移动速度 (尺)</span>
                        <input
                          type="number"
                          step={5}
                          value={draft.speed}
                          onChange={(e) =>
                            updateDraft((p) => ({
                              ...p,
                              speed: Math.max(5, Number(e.target.value) || 30),
                            }))
                          }
                          className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2.5 py-1.5 font-mono text-sm font-bold text-slate-100"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] text-gold-300">等级</span>
                        <input
                          type="number"
                          min={1}
                          max={20}
                          value={draft.level}
                          onChange={(e) =>
                            updateDraft((p) => ({
                              ...p,
                              level: Math.max(1, Math.min(20, Number(e.target.value) || 1)),
                            }))
                          }
                          className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2.5 py-1.5 font-mono text-sm font-bold text-gold-300"
                        />
                      </label>
                    </div>

                    {/* Editable 6 Abilities */}
                    <div className="space-y-1.5">
                      <div className="font-bold text-gold-300">六维属性（DM 可直接修改）</div>
                      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                        {ABILITY_LIST.map((ab) => {
                          const score = draft.abilities[ab.key];
                          const mod = calcAbilityMod(score);
                          const saveVal = getCharacterSaveBonus5e(draft, ab.key).bonus;
                          return (
                            <div
                              key={ab.key}
                              className="rounded-xl border border-obsidian-800 bg-obsidian-900/70 p-2 text-center"
                            >
                              <div className="text-[10px] font-bold text-gold-300">
                                {ab.label} ({ab.short})
                              </div>
                              <div className="font-mono text-lg font-extrabold text-white">
                                {formatSigned(mod)}
                              </div>
                              <input
                                type="number"
                                min={1}
                                max={30}
                                value={score}
                                onChange={(e) => {
                                  const val = Math.max(1, Math.min(30, Number(e.target.value) || 10));
                                  updateDraft((p) => ({
                                    ...p,
                                    abilities: { ...p.abilities, [ab.key]: val },
                                  }));
                                }}
                                className="mx-auto mt-1 w-14 rounded border border-obsidian-700 bg-obsidian-950 py-0.5 text-center font-mono text-xs font-bold text-gold-200"
                              />
                              <div className="mt-1 font-mono text-[10px] text-slate-400">
                                豁免 {formatSigned(saveVal)}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Currency */}
                    <div className="rounded-xl border border-obsidian-800 bg-obsidian-900/60 p-3">
                      <div className="mb-2 flex items-center gap-1.5 font-bold text-gold-300">
                        <Coins className="h-3.5 w-3.5" /> 随身钱币
                      </div>
                      <div className="grid grid-cols-5 gap-2">
                        {(
                          [
                            ['pp', '铂金 PP'],
                            ['gp', '金币 GP'],
                            ['ep', '琥珀 EP'],
                            ['sp', '银币 SP'],
                            ['cp', '铜币 CP'],
                          ] as const
                        ).map(([k, lbl]) => (
                          <label key={k} className="space-y-0.5">
                            <span className="text-[10px] text-slate-400">{lbl}</span>
                            <input
                              type="number"
                              min={0}
                              value={draft.currency[k]}
                              onChange={(e) =>
                                updateDraft((p) => ({
                                  ...p,
                                  currency: {
                                    ...p.currency,
                                    [k]: Math.max(0, Number(e.target.value) || 0),
                                  },
                                }))
                              }
                              className="w-full rounded border border-obsidian-700 bg-obsidian-950 px-2 py-1 font-mono text-xs font-bold text-gold-200"
                            />
                          </label>
                        ))}
                      </div>
                    </div>

                    {/* Features & Notes */}
                    <div className="space-y-1">
                      <div className="font-bold text-slate-300">职业特性与备注</div>
                      <textarea
                        rows={3}
                        value={draft.featuresAndNotes}
                        onChange={(e) =>
                          updateDraft((p) => ({ ...p, featuresAndNotes: e.target.value }))
                        }
                        className="w-full rounded-xl border border-obsidian-700 bg-obsidian-900 p-2.5 text-xs text-slate-200"
                      />
                    </div>
                  </>
                )}

                {/* TAB 2: DM ITEM GIFTING & INVENTORY MANAGEMENT */}
                {activeTab === 'items' && (
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                    {/* Left: Player's Current Inventory */}
                    <div className="space-y-2 rounded-xl border border-obsidian-800 bg-obsidian-900/60 p-3 lg:col-span-5">
                      <div className="flex items-center justify-between font-bold text-amber-200">
                        <span className="flex items-center gap-1.5">
                          <Backpack className="h-3.5 w-3.5" /> 玩家当前持有 ({inv.length})
                        </span>
                      </div>
                      {inv.length === 0 ? (
                        <div className="py-6 text-center text-slate-500">背包空空如也</div>
                      ) : (
                        <div className="max-h-[420px] space-y-1.5 overflow-y-auto pr-1">
                          {inv.map((item) => (
                            <div
                              key={item.id}
                              className={`flex items-start justify-between gap-2 rounded-lg border px-2.5 py-2 ${
                                item.equipped
                                  ? 'border-gold-500/45 bg-gold-500/10'
                                  : 'border-obsidian-800 bg-obsidian-950/70'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1 font-semibold text-slate-100">
                                  <span>{item.name}</span>
                                  {item.quantity > 1 && (
                                    <span className="font-mono text-[10px] text-gold-300">
                                      ×{item.quantity}
                                    </span>
                                  )}
                                  {item.equipped && (
                                    <span className="rounded bg-emerald-500/20 px-1 text-[9px] text-emerald-300">
                                      已装备
                                    </span>
                                  )}
                                  {item.spellScroll && (
                                    <span className="rounded bg-purple-500/20 px-1 text-[9px] text-purple-200">
                                      {item.spellScroll.level === 0
                                        ? '戏法卷轴'
                                        : `${item.spellScroll.level}环卷轴`}
                                    </span>
                                  )}
                                </div>
                                <div className="mt-0.5 text-[10px] text-slate-400">
                                  {item.summary}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleRemoveItem(item.id, item.name)}
                                title="没收/移除该物品"
                                className="shrink-0 rounded p-1 text-slate-500 hover:bg-crimson-900/40 hover:text-rose-300"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Right: DM Gift Station */}
                    <div className="space-y-3 rounded-xl border border-gold-500/35 bg-obsidian-900/70 p-3 lg:col-span-7">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setGiftMode('catalog')}
                            className={`rounded-lg px-2.5 py-1 font-bold ${
                              giftMode === 'catalog'
                                ? 'bg-gold-500/25 text-gold-200'
                                : 'bg-obsidian-950 text-slate-400 hover:text-white'
                            }`}
                          >
                            <Swords className="mr-1 inline h-3 w-3" />
                            SRD 武器与物品库
                          </button>
                          <button
                            type="button"
                            onClick={() => setGiftMode('scroll')}
                            className={`rounded-lg px-2.5 py-1 font-bold ${
                              giftMode === 'scroll'
                                ? 'bg-purple-500/25 text-purple-200'
                                : 'bg-obsidian-950 text-slate-400 hover:text-white'
                            }`}
                          >
                            <ScrollText className="mr-1 inline h-3 w-3" />
                            5e 魔法卷轴
                          </button>
                          <button
                            type="button"
                            onClick={() => setGiftMode('custom')}
                            className={`rounded-lg px-2.5 py-1 font-bold ${
                              giftMode === 'custom'
                                ? 'bg-sky-500/25 text-sky-200'
                                : 'bg-obsidian-950 text-slate-400 hover:text-white'
                            }`}
                          >
                            <Plus className="mr-1 inline h-3 w-3" />
                            自定义魔法物品
                          </button>
                        </div>
                        <label className="flex items-center gap-1 text-[11px] text-slate-400">
                          数量
                          <input
                            type="number"
                            min={1}
                            max={99}
                            value={giftQty}
                            onChange={(e) => setGiftQty(Math.max(1, Number(e.target.value) || 1))}
                            className="w-12 rounded border border-obsidian-700 bg-obsidian-950 px-1.5 py-0.5 font-mono text-xs text-gold-200"
                          />
                        </label>
                      </div>

                      {giftMode === 'catalog' && (
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <div className="relative flex-1 min-w-[140px]">
                              <Search className="pointer-events-none absolute left-2 top-2 h-3.5 w-3.5 text-slate-500" />
                              <input
                                type="text"
                                value={catalogSearch}
                                onChange={(e) => setCatalogSearch(e.target.value)}
                                placeholder="搜索武器、护甲、奇物、药水..."
                                className="w-full rounded-lg border border-obsidian-700 bg-obsidian-950 py-1.5 pl-7 pr-2 text-xs text-slate-100"
                              />
                            </div>
                            {(
                              [
                                ['all', '全部'],
                                ['weapon', '武器'],
                                ['armor', '护甲/盾'],
                                ['wondrous', '奇物'],
                                ['consumable', '消耗品'],
                              ] as const
                            ).map(([k, lbl]) => (
                              <button
                                key={k}
                                type="button"
                                onClick={() => setCatalogCategory(k)}
                                className={`rounded-lg px-2 py-1 text-[11px] font-semibold ${
                                  catalogCategory === k
                                    ? 'bg-gold-500/25 text-gold-200'
                                    : 'bg-obsidian-950 text-slate-400 hover:text-white'
                                }`}
                              >
                                {lbl}
                              </button>
                            ))}
                          </div>
                          <div className="grid max-h-[340px] grid-cols-1 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2">
                            {filteredCatalog.map((item) => (
                              <button
                                key={item.name}
                                type="button"
                                onClick={() => handleGiftItem(item)}
                                className="flex flex-col justify-between rounded-lg border border-obsidian-800 bg-obsidian-950/85 p-2 text-left transition hover:border-gold-400/60 hover:bg-obsidian-900"
                              >
                                <div className="flex items-center justify-between gap-1">
                                  <span className="font-bold text-slate-100">{item.name}</span>
                                  <span className="rounded bg-gold-500/20 px-1.5 py-0.5 text-[10px] font-bold text-gold-300">
                                    + 发放
                                  </span>
                                </div>
                                <span className="mt-0.5 line-clamp-2 text-[10px] text-slate-400">
                                  {item.summary}
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {giftMode === 'scroll' && (
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <input
                              type="text"
                              value={scrollSearch}
                              onChange={(e) => setScrollSearch(e.target.value)}
                              placeholder="搜索任意 5e 法术名（如 护盾术 / 火球术 / 回生术）..."
                              className="flex-1 rounded-lg border border-obsidian-700 bg-obsidian-950 px-2.5 py-1.5 text-xs text-slate-100"
                            />
                            <select
                              value={scrollLevelFilter}
                              onChange={(e) =>
                                setScrollLevelFilter(
                                  e.target.value === 'all' ? 'all' : Number(e.target.value)
                                )
                              }
                              className="rounded-lg border border-obsidian-700 bg-obsidian-950 px-2 py-1.5 text-xs text-slate-200"
                            >
                              <option value="all">全部环阶</option>
                              {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((lvl) => (
                                <option key={lvl} value={lvl}>
                                  {lvl === 0 ? '戏法' : `${lvl} 环`}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="grid max-h-[340px] grid-cols-1 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2">
                            {filteredScrolls.map((sp) => (
                              <button
                                key={sp.id}
                                type="button"
                                onClick={() =>
                                  handleGiftItem(createSpellScrollItem5e(sp, giftQty))
                                }
                                className="flex flex-col justify-between rounded-lg border border-purple-500/30 bg-obsidian-950/90 p-2 text-left transition hover:border-purple-400 hover:bg-purple-950/30"
                              >
                                <div className="flex items-center justify-between gap-1">
                                  <span className="font-bold text-purple-200">
                                    📜 {sp.name} ({sp.level === 0 ? '戏法' : `${sp.level}环`})
                                  </span>
                                  <span className="rounded bg-purple-500/20 px-1.5 py-0.5 text-[10px] font-bold text-purple-200">
                                    + 发放
                                  </span>
                                </div>
                                <span className="mt-0.5 line-clamp-2 text-[10px] text-slate-400">
                                  {sp.summary}
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {giftMode === 'custom' && (
                        <div className="space-y-2.5 rounded-xl border border-obsidian-800 bg-obsidian-950/70 p-3">
                          <div className="grid grid-cols-2 gap-2">
                            <label className="space-y-1">
                              <span className="text-[11px] text-slate-400">物品名称</span>
                              <input
                                type="text"
                                value={customName}
                                onChange={(e) => setCustomName(e.target.value)}
                                placeholder="如：焰舌长剑 +1"
                                className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2.5 py-1.5 text-xs text-white"
                              />
                            </label>
                            <label className="space-y-1">
                              <span className="text-[11px] text-slate-400">物品类型</span>
                              <select
                                value={customKind}
                                onChange={(e) => setCustomKind(e.target.value as ItemKind)}
                                className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1.5 text-xs text-slate-100"
                              >
                                <option value="weapon">武器</option>
                                <option value="armor">护甲</option>
                                <option value="shield">盾牌</option>
                                <option value="wondrous">魔法奇物</option>
                                <option value="consumable">消耗品/药水</option>
                                <option value="gear">杂物/线索</option>
                              </select>
                            </label>
                          </div>

                          {customKind === 'weapon' && (
                            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                              <label className="space-y-1">
                                <span className="text-[11px] text-slate-400">伤害骰</span>
                                <input
                                  type="text"
                                  value={customDamage}
                                  onChange={(e) => setCustomDamage(e.target.value)}
                                  className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1 font-mono text-xs text-rose-200"
                                />
                              </label>
                              <label className="space-y-1">
                                <span className="text-[11px] text-slate-400">伤害类型</span>
                                <input
                                  type="text"
                                  value={customDamageType}
                                  onChange={(e) => setCustomDamageType(e.target.value)}
                                  className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1 text-xs text-slate-100"
                                />
                              </label>
                              <label className="space-y-1">
                                <span className="text-[11px] text-slate-400">额外命中加值</span>
                                <input
                                  type="number"
                                  value={customExtraAtk}
                                  onChange={(e) => setCustomExtraAtk(Number(e.target.value) || 0)}
                                  className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1 font-mono text-xs text-gold-200"
                                />
                              </label>
                              <label className="space-y-1">
                                <span className="text-[11px] text-slate-400">持握属性</span>
                                <select
                                  value={customWeaponGrip}
                                  onChange={(e) =>
                                    setCustomWeaponGrip(
                                      e.target.value as 'one-handed' | 'two-handed' | 'versatile' | 'finesse'
                                    )
                                  }
                                  className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1 text-xs text-slate-100"
                                >
                                  <option value="one-handed">单手</option>
                                  <option value="versatile">多用(1H/2H)</option>
                                  <option value="two-handed">双手</option>
                                  <option value="finesse">灵巧</option>
                                </select>
                              </label>
                            </div>
                          )}

                          {(customKind === 'armor' || customKind === 'shield' || customKind === 'wondrous') && (
                            <label className="block space-y-1">
                              <span className="text-[11px] text-slate-400">
                                {customKind === 'armor' ? '基础 AC 加成（10 + 此值）' : 'AC 加值'}
                              </span>
                              <input
                                type="number"
                                value={customAcBonus}
                                onChange={(e) => setCustomAcBonus(Number(e.target.value) || 0)}
                                className="w-28 rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1 font-mono text-xs text-sky-200"
                              />
                            </label>
                          )}

                          {customKind === 'consumable' && (
                            <label className="block space-y-1">
                              <span className="text-[11px] text-slate-400">治疗骰公式</span>
                              <input
                                type="text"
                                value={customHealDice}
                                onChange={(e) => setCustomHealDice(e.target.value)}
                                className="w-36 rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1 font-mono text-xs text-emerald-200"
                              />
                            </label>
                          )}

                          <label className="block space-y-1">
                            <span className="text-[11px] text-slate-400">物品说明</span>
                            <input
                              type="text"
                              value={customSummary}
                              onChange={(e) => setCustomSummary(e.target.value)}
                              placeholder="选填特殊效果或背景描述"
                              className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2.5 py-1.5 text-xs text-slate-200"
                            />
                          </label>

                          <button
                            type="button"
                            onClick={handleGiftCustomItem}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-gold-500 to-amber-400 px-4 py-1.5 text-xs font-extrabold text-obsidian-950 shadow-gold hover:brightness-110"
                          >
                            <Gift className="h-3.5 w-3.5" />
                            立即发放给【{draft.name}】
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* TAB 3: SKILLS, SAVES, SPELL SLOTS & RESOURCES */}
                {activeTab === 'skills' && (
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                    {/* Saves & 18 Skills (click to cycle proficiency!) */}
                    <div className="space-y-3 lg:col-span-6">
                      <div className="rounded-xl border border-obsidian-800 bg-obsidian-900/60 p-3">
                        <div className="mb-2 flex items-center justify-between">
                          <span className="font-bold text-gold-300">六维豁免熟练</span>
                          <span className="text-[10px] text-slate-400">点击切换 ○未熟 → ●熟练 → ★专精</span>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          {ABILITY_LIST.map((ab) => {
                            const lv = (draft.savingThrows[ab.key] || 0) as ProficiencyLevel;
                            const bonus = getCharacterSaveBonus5e(draft, ab.key).bonus;
                            return (
                              <button
                                key={ab.key}
                                type="button"
                                onClick={() =>
                                  updateDraft((p) => ({
                                    ...p,
                                    savingThrows: {
                                      ...p.savingThrows,
                                      [ab.key]: cycleProf(lv),
                                    },
                                  }))
                                }
                                className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-[11px] transition ${
                                  lv === 2
                                    ? 'bg-gold-500/20 text-gold-200 font-bold'
                                    : lv === 1
                                      ? 'bg-sky-950/60 text-sky-200'
                                      : 'bg-obsidian-950/70 text-slate-400 hover:bg-obsidian-800'
                                }`}
                              >
                                <span>
                                  {lv === 2 ? '★' : lv === 1 ? '●' : '○'} {ab.label}豁免
                                </span>
                                <span className="font-mono font-bold">{formatSigned(bonus)}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="rounded-xl border border-obsidian-800 bg-obsidian-900/60 p-3">
                        <div className="mb-2 flex items-center justify-between">
                          <span className="font-bold text-gold-300">18 项技能熟练</span>
                          <span className="text-[10px] text-slate-400">点击切换熟练/专精</span>
                        </div>
                        <div className="grid grid-cols-2 gap-1">
                          {SKILL_LIST.map((sk) => {
                            const lv = (draft.skills[sk.key] || 0) as ProficiencyLevel;
                            const bonus = getCharacterSkillBonus5e(draft, sk.key).bonus;
                            return (
                              <button
                                key={sk.key}
                                type="button"
                                onClick={() =>
                                  updateDraft((p) => ({
                                    ...p,
                                    skills: {
                                      ...p.skills,
                                      [sk.key]: cycleProf(lv),
                                    } as Record<SkillKey, ProficiencyLevel>,
                                  }))
                                }
                                className={`flex items-center justify-between rounded px-2 py-1 text-[11px] transition ${
                                  lv === 2
                                    ? 'bg-gold-500/20 text-gold-200 font-bold'
                                    : lv === 1
                                      ? 'bg-sky-950/60 text-sky-200'
                                      : 'bg-obsidian-950/60 text-slate-400 hover:bg-obsidian-800'
                                }`}
                              >
                                <span>
                                  {lv === 2 ? '★' : lv === 1 ? '●' : '○'} {sk.label}
                                </span>
                                <span className="font-mono font-bold">{formatSigned(bonus)}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    {/* Spell Slots & Class Resources */}
                    <div className="space-y-3 lg:col-span-6">
                      <div className="rounded-xl border border-obsidian-800 bg-obsidian-900/60 p-3 space-y-2">
                        <div className="flex items-center gap-1.5 font-bold text-purple-200">
                          <Sparkles className="h-3.5 w-3.5" /> 1–9 环法术位（已用 / 上限）
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                          {SPELL_LEVELS.map((lvl) => {
                            const slot: SpellSlotState = draft.spellSlots[lvl] || {
                              max: 0,
                              used: 0,
                            };
                            return (
                              <div
                                key={lvl}
                                className="rounded-lg border border-obsidian-800 bg-obsidian-950/70 p-2"
                              >
                                <div className="text-[10px] font-bold text-purple-300">
                                  {lvl} 环
                                </div>
                                <div className="mt-1 flex items-center gap-1 font-mono text-xs">
                                  <input
                                    type="number"
                                    min={0}
                                    max={slot.max}
                                    value={slot.used}
                                    onChange={(e) => {
                                      const used = Math.max(
                                        0,
                                        Math.min(slot.max, Number(e.target.value) || 0)
                                      );
                                      updateDraft((p) => ({
                                        ...p,
                                        spellSlots: {
                                          ...p.spellSlots,
                                          [lvl]: { ...slot, used },
                                        },
                                      }));
                                    }}
                                    className="w-10 rounded border border-obsidian-700 bg-obsidian-900 px-1 py-0.5 text-center text-slate-200"
                                  />
                                  <span className="text-slate-500">/</span>
                                  <input
                                    type="number"
                                    min={0}
                                    max={9}
                                    value={slot.max}
                                    onChange={(e) => {
                                      const max = Math.max(0, Number(e.target.value) || 0);
                                      updateDraft((p) => ({
                                        ...p,
                                        spellSlots: {
                                          ...p.spellSlots,
                                          [lvl]: { max, used: Math.min(slot.used, max) },
                                        },
                                      }));
                                    }}
                                    className="w-10 rounded border border-obsidian-700 bg-obsidian-900 px-1 py-0.5 text-center text-purple-200"
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                        {/* Warlock Pact Magic Slots */}
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-purple-500/35 bg-purple-950/20 px-2.5 py-2">
                          <span className="font-bold text-purple-200">
                            契约法术位（邪术师短休回复）
                          </span>
                          <div className="flex items-center gap-1.5 font-mono text-[11px]">
                            <span className="text-slate-400">环阶</span>
                            <input
                              type="number"
                              min={1}
                              max={5}
                              value={draft.pactSlots?.level ?? 1}
                              onChange={(e) => {
                                const level = Math.max(1, Math.min(5, Number(e.target.value) || 1));
                                updateDraft((p) => ({
                                  ...p,
                                  pactSlots: { ...(p.pactSlots || { level: 1, max: 0, used: 0 }), level },
                                }));
                              }}
                              className="w-10 rounded border border-obsidian-700 bg-obsidian-900 px-1 py-0.5 text-center text-purple-200"
                            />
                            <span className="text-slate-400">剩余</span>
                            <input
                              type="number"
                              min={0}
                              max={draft.pactSlots?.max ?? 0}
                              value={Math.max(0, (draft.pactSlots?.max ?? 0) - (draft.pactSlots?.used ?? 0))}
                              onChange={(e) => {
                                const max = draft.pactSlots?.max ?? 0;
                                const rem = Math.max(0, Math.min(max, Number(e.target.value) || 0));
                                updateDraft((p) => ({
                                  ...p,
                                  pactSlots: {
                                    ...(p.pactSlots || { level: 1, max: 0, used: 0 }),
                                    used: Math.max(0, max - rem),
                                  },
                                }));
                              }}
                              className="w-10 rounded border border-obsidian-700 bg-obsidian-900 px-1 py-0.5 text-center text-emerald-200"
                            />
                            <span className="text-slate-500">/</span>
                            <input
                              type="number"
                              min={0}
                              max={6}
                              value={draft.pactSlots?.max ?? 0}
                              onChange={(e) => {
                                const max = Math.max(0, Math.min(6, Number(e.target.value) || 0));
                                updateDraft((p) => ({
                                  ...p,
                                  pactSlots: {
                                    ...(p.pactSlots || { level: 1, max: 0, used: 0 }),
                                    max,
                                    used: Math.min(p.pactSlots?.used ?? 0, max),
                                  },
                                }));
                              }}
                              className="w-10 rounded border border-obsidian-700 bg-obsidian-900 px-1 py-0.5 text-center text-slate-200"
                            />
                          </div>
                        </div>
                      </div>

                      <div className="rounded-xl border border-obsidian-800 bg-obsidian-900/60 p-3 space-y-2">
                        <div className="flex items-center gap-1.5 font-bold text-amber-200">
                          <Flame className="h-3.5 w-3.5" /> 职业资源 ({draft.resources.length})
                        </div>
                        {draft.resources.length === 0 ? (
                          <div className="text-slate-500">暂无职业资源</div>
                        ) : (
                          <div className="space-y-1.5">
                            {draft.resources.map((res: ClassResource) => (
                              <div
                                key={res.id}
                                className="flex items-center justify-between gap-2 rounded-lg border border-obsidian-800 bg-obsidian-950/70 px-2.5 py-1.5"
                              >
                                <span className="truncate font-semibold text-slate-200">
                                  {res.name}
                                </span>
                                <div className="flex items-center gap-1 font-mono">
                                  <input
                                    type="number"
                                    min={0}
                                    max={res.max}
                                    value={res.current}
                                    onChange={(e) => {
                                      const cur = Math.max(0, Number(e.target.value) || 0);
                                      updateDraft((p) => ({
                                        ...p,
                                        resources: p.resources.map((r) =>
                                          r.id === res.id ? { ...r, current: cur } : r
                                        ),
                                      }));
                                    }}
                                    className="w-11 rounded border border-obsidian-700 bg-obsidian-900 px-1 py-0.5 text-center text-amber-200"
                                  />
                                  <span className="text-slate-500">/</span>
                                  <input
                                    type="number"
                                    min={1}
                                    value={res.max}
                                    onChange={(e) => {
                                      const max = Math.max(1, Number(e.target.value) || 1);
                                      updateDraft((p) => ({
                                        ...p,
                                        resources: p.resources.map((r) =>
                                          r.id === res.id
                                            ? { ...r, max, current: Math.min(r.current, max) }
                                            : r
                                        ),
                                      }));
                                    }}
                                    className="w-11 rounded border border-obsidian-700 bg-obsidian-900 px-1 py-0.5 text-center text-slate-200"
                                  />
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })()
        )}

        {/* Footer */}
        {draft && (
          <div className="flex items-center justify-between border-t border-obsidian-800 bg-obsidian-900/90 px-4 py-2.5 text-xs">
            <span className="text-slate-400">
              {dirty ? '⚠️ 你有未保存的属性修改' : '所有物品发放即时生效；属性修改点击右侧保存后实时同步给玩家'}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setInspectedPlayerClientId(null)}
                className="rounded-lg border border-obsidian-700 bg-obsidian-850 px-3 py-1.5 text-slate-300 hover:text-white"
              >
                关闭
              </button>
              <button
                type="button"
                disabled={!dirty}
                onClick={handleSaveSheet}
                className="inline-flex items-center gap-1.5 rounded-lg bg-gold-500 px-4 py-1.5 font-extrabold text-obsidian-950 hover:bg-gold-400 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Save className="h-3.5 w-3.5" />
                保存修改
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
