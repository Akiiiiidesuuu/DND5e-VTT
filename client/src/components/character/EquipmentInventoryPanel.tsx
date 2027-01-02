import React, { useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Backpack, BookOpen, Plus, ScrollText, Search, Shield, Sparkles, Swords, Trash2 } from 'lucide-react';
import {
  computeEncumbrance5e,
  computeEquipmentDerivedStats5e,
  createSpellScrollItem5e,
  evaluateArmorProficiencyPenalty5e,
  evaluateSpellScrollUsability5e,
  formatSigned,
  getCharacterSkillBonus5e,
  getSpellScrollStats5e,
  inferWeaponProperties5e,
  resolveWeaponAttackProfile5e,
  SRD_EQUIPMENT_CATALOG,
  SRD_SPELLS,
  WEAPON_PROPERTY_LABELS,
  type InventoryItem,
  type ItemKind,
} from '@dnd-vtt/shared';
import { getSocket } from '../../stores/socket';
import { useVttStore } from '../../stores/useVttStore';
import { RichTooltip } from '../common/RichTooltip';

const KIND_LABELS: Record<ItemKind, string> = {
  weapon: '武器',
  armor: '护甲',
  shield: '盾牌',
  wondrous: '奇物',
  consumable: '消耗品',
  gear: '杂物',
};

const isEquipmentItem = (kind: ItemKind) =>
  kind === 'armor' || kind === 'shield' || kind === 'weapon' || kind === 'wondrous';

export const EquipmentInventoryPanel: React.FC = () => {
  const {
    character,
    houseRules,
    canPlFreeEdit,
    addInventoryItem,
    removeInventoryItem,
    consumeInventoryItem,
    toggleEquipItem,
    toggleAttuneItem,
    toggleWeaponGrip,
    toggleFinesseAbility,
    updateCharacter,
    rollDice,
    pushToast,
  } = useVttStore(
    useShallow((s) => ({
      character: s.character,
      houseRules: s.houseRules,
      canPlFreeEdit: s.canPlFreeEdit,
      addInventoryItem: s.addInventoryItem,
      removeInventoryItem: s.removeInventoryItem,
      consumeInventoryItem: s.consumeInventoryItem,
      toggleEquipItem: s.toggleEquipItem,
      toggleAttuneItem: s.toggleAttuneItem,
      toggleWeaponGrip: s.toggleWeaponGrip,
      toggleFinesseAbility: s.toggleFinesseAbility,
      updateCharacter: s.updateCharacter,
      rollDice: s.rollDice,
      pushToast: s.pushToast,
    }))
  );
  const freeEditAllowed = canPlFreeEdit();

  const [equipPickerOpen, setEquipPickerOpen] = useState(false);
  const [equipFilter, setEquipFilter] = useState<'all' | 'armor' | 'weapon' | 'wondrous'>('all');
  const [itemPickerOpen, setItemPickerOpen] = useState(false);
  const [scrollPickerOpen, setScrollPickerOpen] = useState(false);
  const [scrollSearch, setScrollSearch] = useState('');
  const [scrollLevelFilter, setScrollLevelFilter] = useState<number | 'all'>('all');
  const [customOpen, setCustomOpen] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customKind, setCustomKind] = useState<ItemKind>('consumable');
  const [customSummary, setCustomSummary] = useState('');
  const [customDice, setCustomDice] = useState('2d4+2');
  const [customAcBonus, setCustomAcBonus] = useState(0);

  const inventory = character.inventory || [];
  const equipmentItems = inventory.filter((i) => isEquipmentItem(i.kind));
  const backpackItems = inventory.filter((i) => !isEquipmentItem(i.kind));
  const derived = computeEquipmentDerivedStats5e(character);

  const wornArmor = equipmentItems.find((i) => i.equipped && i.kind === 'armor');
  const wornShield = equipmentItems.find((i) => i.equipped && i.kind === 'shield');
  const wornWeapons = equipmentItems.filter((i) => i.equipped && i.kind === 'weapon');
  const wornWondrous = equipmentItems.filter((i) => i.equipped && i.kind === 'wondrous');

  const equipCatalog = SRD_EQUIPMENT_CATALOG.filter((item) => {
    if (!isEquipmentItem(item.kind)) return false;
    if (equipFilter === 'all') return true;
    if (equipFilter === 'armor') return item.kind === 'armor' || item.kind === 'shield';
    return item.kind === equipFilter;
  });

  const consumableCatalog = SRD_EQUIPMENT_CATALOG.filter((item) => !isEquipmentItem(item.kind));

  const filteredScrollSpells = useMemo(() => {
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

  const handleCopyScrollToSpellbook = async (item: InventoryItem) => {
    if (!item.spellScroll) return;
    const evalRes = evaluateSpellScrollUsability5e(
      character,
      item.spellScroll,
      Boolean(houseRules.anyClassCanUseScrolls)
    );
    if (!evalRes.canCopyToSpellbook || !evalRes.spellPreset) {
      pushToast('仅法师可抄录尚未习得的法师魔法卷轴', 'warn');
      return;
    }
    const arcanaBonus = getCharacterSkillBonus5e(character, 'arcana').bonus;
    const entry = await rollDice({
      expression: `1d20${formatSigned(arcanaBonus)}`,
      label: `法师抄录魔法卷轴【${item.spellScroll.spellName}】· 奥秘检定 (DC ${evalRes.copyArcanaDc})`,
      senderOverride: character.name,
      meta: { dcTarget: evalRes.copyArcanaDc },
    });
    const total = entry?.roll?.total ?? 0;
    const ok = total >= evalRes.copyArcanaDc;
    consumeInventoryItem(item.id);
    if (ok) {
      const { classes: _ignored, ...spellObj } = evalRes.spellPreset;
      updateCharacter((prev) => ({
        ...prev,
        knownSpells: [...(prev.knownSpells || []), spellObj],
      }));
      getSocket().emit('log:system-note', {
        title: '法师抄录成功',
        content: `📖【${character.name}】奥秘检定通过（${total} ≥ DC ${evalRes.copyArcanaDc}），成功将【${item.spellScroll.spellName}】抄录进法术书（原卷轴消耗）！`,
      });
      pushToast(`📖 抄录成功！【${item.spellScroll.spellName}】已加入法术书！`, 'gold');
    } else {
      getSocket().emit('log:system-note', {
        title: '法师抄录失败',
        content: `💨【${character.name}】抄录【${item.spellScroll.spellName}】时奥秘检定失败（${total} < DC ${evalRes.copyArcanaDc}），符文崩解，卷轴损毁！`,
      });
      pushToast(`❌ 抄录失败（${total} < DC ${evalRes.copyArcanaDc}），魔法卷轴已损毁`, 'error');
    }
  };

  const handleAddCustom = () => {
    if (!customName.trim()) {
      pushToast('请输入物品名称', 'warn');
      return;
    }
    addInventoryItem({
      name: customName.trim(),
      kind: customKind,
      quantity: 1,
      summary: customSummary.trim() || '自定义装备/道具',
      acBonus: customAcBonus > 0 ? customAcBonus : undefined,
      consumableEffect:
        customKind === 'consumable'
          ? {
              effectType: 'heal',
              diceExpr: customDice.trim() || '2d4+2',
              rangeFt: 20,
              targetDisposition: 'ally',
              isPotion: true,
            }
          : undefined,
    });
    setCustomName('');
    setCustomSummary('');
    setCustomAcBonus(0);
    setCustomOpen(false);
    pushToast(`已添加【${customName.trim()}】`, 'gold');
  };

  return (
    <div className="space-y-3">
      {/* ============================================================
          SECTION 1: 装备栏 (Armor, Shield, Weapons, Wondrous Items)
         ============================================================ */}
      <div className="fantasy-panel rounded-2xl p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="flex items-center gap-1.5 font-fantasy text-sm font-bold text-gold-300">
              <Shield className="h-4 w-4 text-sky-400" />
              装备栏 ({equipmentItems.filter((i) => i.equipped).length}/{equipmentItems.length})
            </h3>
            <span className="rounded-md border border-purple-500/40 bg-purple-950/50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-purple-200">
              同调 {derived.attunedCount}/3
            </span>
            {(() => {
              const enc = computeEncumbrance5e(character);
              const encCls =
                enc.status === 'over'
                  ? 'border-rose-500/60 bg-crimson-950/70 text-rose-200'
                  : enc.status === 'heavy'
                    ? 'border-amber-500/60 bg-amber-950/60 text-amber-200'
                    : 'border-obsidian-700 bg-obsidian-950 text-slate-300';
              return (
                <span
                  title={`5e 载重上限 STR×15 = ${enc.capacityLb} 磅（含硬币 50 枚=1 磅）`}
                  className={`rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-bold ${encCls}`}
                >
                  ⚖️ {enc.totalWeightLb}/{enc.capacityLb} lb{enc.status === 'over' ? ' (超重!)' : ''}
                </span>
              );
            })()}
            {evaluateArmorProficiencyPenalty5e(character).hasPenalty && (
              <span
                title={evaluateArmorProficiencyPenalty5e(character).reason}
                className="rounded-md border border-rose-500/60 bg-crimson-950/70 px-1.5 py-0.5 text-[10px] font-bold text-rose-200"
              >
                ⚠️ 未熟练穿甲（禁施法·力敏劣势）
              </span>
            )}
            {derived.acFormula && (
              <span className="rounded-md border border-sky-500/40 bg-sky-950/50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-200">
                AC：{derived.acFormula}
              </span>
            )}
            {derived.saveBonus > 0 && (
              <span className="rounded-md border border-emerald-500/40 bg-emerald-950/50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-200">
                全豁免 +{derived.saveBonus}
              </span>
            )}
            {derived.stealthDisadvantage && (
              <span className="rounded-md border border-amber-500/50 bg-amber-950/50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
                护甲隐匿劣势
              </span>
            )}
            {derived.resistances.length > 0 && (
              <span className="rounded-md border border-rose-500/40 bg-crimson-950/50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-200">
                抗性：{derived.resistances.join('、')}
              </span>
            )}
          </div>

          {freeEditAllowed ? (
            <button
              type="button"
              onClick={() => setEquipPickerOpen((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg border border-gold-500/50 bg-gold-500/15 px-2.5 py-1 text-[11px] font-bold text-gold-200 transition hover:bg-gold-500/30 active:scale-[0.98]"
            >
              <Plus className="h-3.5 w-3.5" />
              添加 SRD 装备
            </button>
          ) : (
            <span className="rounded-lg border border-obsidian-700 bg-obsidian-950 px-2 py-1 text-[10px] text-slate-400">
              👑 装备由 DM 发放（可自由穿脱与切握）
            </span>
          )}
        </div>

        {/* Equipped Slots Overview Strip */}
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          <div className="rounded-lg border border-obsidian-700/80 bg-obsidian-950/80 px-2.5 py-1.5">
            <div className="text-[10px] text-slate-500">护甲槽</div>
            <div className="truncate font-bold text-sky-200">{wornArmor ? wornArmor.name : '无甲'}</div>
          </div>
          <div className="rounded-lg border border-obsidian-700/80 bg-obsidian-950/80 px-2.5 py-1.5">
            <div className="text-[10px] text-slate-500">盾牌槽</div>
            <div className="truncate font-bold text-sky-200">{wornShield ? wornShield.name : '未持盾'}</div>
          </div>
          <div className="rounded-lg border border-obsidian-700/80 bg-obsidian-950/80 px-2.5 py-1.5">
            <div className="text-[10px] text-slate-500">武器槽</div>
            <div className="truncate font-bold text-amber-200">
              {wornWeapons.length > 0 ? wornWeapons.map((w) => w.name).join(' / ') : '徒手'}
            </div>
          </div>
          <div className="rounded-lg border border-obsidian-700/80 bg-obsidian-950/80 px-2.5 py-1.5">
            <div className="text-[10px] text-slate-500">饰品与奇物</div>
            <div className="truncate font-bold text-purple-200">
              {wornWondrous.length > 0 ? wornWondrous.map((w) => w.name).join(' / ') : '无'}
            </div>
          </div>
        </div>

        {/* SRD Equipment Picker */}
        {freeEditAllowed && equipPickerOpen && (
          <div className="animate-fade-in rounded-xl border border-gold-500/35 bg-obsidian-950/90 p-2.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1">
                {(
                  [
                    ['all', '全部装备'],
                    ['armor', '护甲与盾牌'],
                    ['weapon', '武器'],
                    ['wondrous', '魔法奇物'],
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setEquipFilter(k)}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                      equipFilter === k
                        ? 'bg-gold-500/25 text-gold-200 border border-gold-400/50'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setEquipPickerOpen(false)}
                className="text-[11px] text-slate-400 hover:text-white"
              >
                收起
              </button>
            </div>
            <div className="grid max-h-44 grid-cols-1 gap-1.5 overflow-y-auto sm:grid-cols-2">
              {equipCatalog.map((preset) => (
                <div
                  key={preset.name}
                  className="flex items-center justify-between gap-2 rounded-lg border border-obsidian-800 bg-obsidian-900/90 px-2.5 py-1.5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-slate-100">
                      <span className="truncate">{preset.name}</span>
                      <span className="rounded bg-obsidian-950 px-1 text-[9px] text-slate-400">
                        {KIND_LABELS[preset.kind]}
                      </span>
                    </div>
                    <RichTooltip content={preset.summary}>
                      <div className="line-clamp-1 text-[10px] text-slate-400">{preset.summary}</div>
                    </RichTooltip>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      addInventoryItem({ ...preset, equipped: false, attuned: false });
                      pushToast(`已放入装备栏：【${preset.name}】`, 'gold');
                    }}
                    className="shrink-0 rounded-md bg-sky-500/20 px-2 py-1 text-[10px] font-bold text-sky-200 hover:bg-sky-500/35"
                  >
                    + 添加
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Equipment List */}
        {equipmentItems.length === 0 ? (
          <div className="rounded-xl border border-dashed border-obsidian-700 py-4 text-center text-xs text-slate-500">
            {freeEditAllowed
              ? '暂无可穿戴装备，点击「添加 SRD 装备」或使用「引导车卡向导」自动配发职业起始护甲与武器。'
              : '暂无可穿戴装备，可通过「引导车卡向导」获取职业起始装备，或由 DM 在角色管理台发放。'}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {equipmentItems.map((item) => {
              const weaponProps =
                item.kind === 'weapon' && item.linkedAttack
                  ? inferWeaponProperties5e(item.linkedAttack)
                  : [];
              const weaponProfile =
                item.kind === 'weapon' && item.linkedAttack
                  ? resolveWeaponAttackProfile5e(character, {
                      ...item.linkedAttack,
                      id: `eq-${item.id}`,
                      sourceItemId: item.id,
                    })
                  : null;
              return (
              <div
                key={item.id}
                className={`flex items-center justify-between gap-2 rounded-xl border p-2.5 transition ${
                  item.equipped
                    ? 'border-gold-400/70 bg-gold-500/10'
                    : 'border-obsidian-700/80 bg-obsidian-950/75'
                }`}
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {item.kind === 'weapon' && <Swords className="h-3.5 w-3.5 text-amber-300" />}
                    {(item.kind === 'armor' || item.kind === 'shield') && (
                      <Shield className="h-3.5 w-3.5 text-sky-300" />
                    )}
                    {item.kind === 'wondrous' && <Sparkles className="h-3.5 w-3.5 text-purple-300" />}
                    <span className="font-bold text-slate-100">{item.name}</span>
                    <span className="rounded bg-obsidian-900 px-1.5 py-0.5 text-[9px] text-slate-400">
                      {KIND_LABELS[item.kind]}
                    </span>
                    {item.equipped && (
                      <span className="rounded bg-gold-500/25 px-1.5 py-0.5 text-[9px] font-bold text-gold-300">
                        已装备
                      </span>
                    )}
                    {item.attuned && (
                      <span className="rounded bg-purple-500/25 px-1.5 py-0.5 text-[9px] font-bold text-purple-200">
                        已同调
                      </span>
                    )}
                  </div>
                  {item.kind === 'weapon' && weaponProfile && (
                    <div className="mt-0.5 flex flex-wrap items-center gap-1">
                      {weaponProfile.isVersatile ? (
                        <button
                          type="button"
                          onClick={() => toggleWeaponGrip(item.id)}
                          title="多用武器：点击切换单手/双手持握"
                          className={`rounded border px-1.5 py-0.5 text-[9px] font-bold ${
                            weaponProfile.gripMode === 'two-handed'
                              ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                              : 'border-sky-500/40 bg-sky-950/60 text-sky-200 hover:bg-sky-900/60'
                          }`}
                        >
                          {weaponProfile.gripMode === 'two-handed' ? '✊双手' : '✋单手'} ({weaponProfile.effectiveDamageDiceExpr}) ⇄
                        </button>
                      ) : weaponProps.includes('two-handed') ? (
                        <span className="rounded bg-amber-950/70 px-1 py-0.5 text-[9px] font-bold text-amber-300">
                          ✊双手
                        </span>
                      ) : (
                        <span className="rounded bg-obsidian-900 px-1 py-0.5 text-[9px] text-slate-400">
                          ✋单手
                        </span>
                      )}
                      {weaponProfile.isFinesse && (
                        <button
                          type="button"
                          onClick={() => toggleFinesseAbility(item.id)}
                          title="灵巧武器：点击切换敏捷(DEX)/力量(STR)"
                          className="rounded border border-purple-500/45 bg-purple-950/55 px-1.5 py-0.5 text-[9px] font-bold text-purple-200 hover:bg-purple-900/60"
                        >
                          灵巧:{weaponProfile.effectiveAbility === 'dex' ? '敏' : '力'} ⇄
                        </button>
                      )}
                      {weaponProps
                        .filter((p) => p !== 'versatile' && p !== 'two-handed' && p !== 'finesse')
                        .map((p) => (
                          <span
                            key={p}
                            className="rounded bg-obsidian-900 px-1 py-0.5 text-[9px] text-slate-400"
                          >
                            {WEAPON_PROPERTY_LABELS[p]}
                          </span>
                        ))}
                    </div>
                  )}
                  <RichTooltip content={item.summary}>
                    <div className="line-clamp-1 text-[10px] text-slate-400">{item.summary}</div>
                  </RichTooltip>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  {item.charges && (
                    <div className="inline-flex items-center gap-0.5 rounded-md border border-amber-500/45 bg-amber-950/40 px-1.5 py-0.5 font-mono text-[10px] text-amber-200">
                      <span>⚡{item.charges.current}/{item.charges.max}</span>
                      <button
                        type="button"
                        disabled={item.charges.current <= 0}
                        onClick={() => {
                          updateCharacter((prev) => ({
                            ...prev,
                            inventory: (prev.inventory || []).map((x) =>
                              x.id === item.id && x.charges
                                ? {
                                    ...x,
                                    charges: {
                                      ...x.charges,
                                      current: Math.max(0, x.charges.current - 1),
                                    },
                                  }
                                : x
                            ),
                          }));
                          pushToast(`⚡ 已消耗【${item.name}】1 点充能`, 'gold');
                        }}
                        title="消耗 1 点充能"
                        className="ml-0.5 rounded bg-amber-500/25 px-1 font-bold hover:bg-amber-500/45 disabled:opacity-30"
                      >
                        -1
                      </button>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => toggleEquipItem(item.id)}
                    className={`rounded-md px-2 py-1 text-[10px] font-bold transition active:scale-95 ${
                      item.equipped
                        ? 'border border-obsidian-600 bg-obsidian-800 text-slate-200 hover:bg-obsidian-700'
                        : 'bg-gold-500/25 text-gold-200 hover:bg-gold-500/40'
                    }`}
                  >
                    {item.equipped ? '卸下' : '穿戴'}
                  </button>
                  {item.requiresAttunement && (
                    <button
                      type="button"
                      onClick={() => toggleAttuneItem(item.id)}
                      className={`rounded-md px-1.5 py-1 text-[10px] font-bold ${
                        item.attuned
                          ? 'bg-purple-500/35 text-purple-100'
                          : 'border border-purple-500/40 text-purple-300 hover:bg-purple-500/20'
                      }`}
                    >
                      {item.attuned ? '解调' : '同调'}
                    </button>
                  )}
                  {freeEditAllowed && (
                    <button
                      type="button"
                      onClick={() => removeInventoryItem(item.id)}
                      title="移除装备"
                      className="rounded p-1 text-slate-500 hover:bg-crimson-900/40 hover:text-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ============================================================
          SECTION 2: 物品背包 (Potions, Throwables, Tools & Misc Gear)
         ============================================================ */}
      <div className="fantasy-panel rounded-2xl p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 font-fantasy text-sm font-bold text-emerald-300">
            <Backpack className="h-4 w-4 text-emerald-400" />
            物品背包 ({backpackItems.reduce((sum, i) => sum + i.quantity, 0)} 件)
          </h3>

          {freeEditAllowed ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setItemPickerOpen((v) => !v);
                  setScrollPickerOpen(false);
                  setCustomOpen(false);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/45 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold text-emerald-200 transition hover:bg-emerald-500/30 active:scale-[0.98]"
              >
                <Plus className="h-3.5 w-3.5" />
                添加药水 / 消耗品
              </button>
              <button
                type="button"
                onClick={() => {
                  setScrollPickerOpen((v) => !v);
                  setItemPickerOpen(false);
                  setCustomOpen(false);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-purple-500/45 bg-purple-500/15 px-2.5 py-1 text-[11px] font-bold text-purple-200 transition hover:bg-purple-500/30 active:scale-[0.98]"
              >
                <ScrollText className="h-3.5 w-3.5" />
                制作 / 添加魔法卷轴
              </button>
              <button
                type="button"
                onClick={() => {
                  setCustomOpen((v) => !v);
                  setItemPickerOpen(false);
                  setScrollPickerOpen(false);
                }}
                className="rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1 text-[11px] text-slate-300 hover:border-gold-500/40 hover:text-white"
              >
                + 自定义物品
              </button>
            </div>
          ) : (
            <span className="rounded-lg border border-obsidian-700 bg-obsidian-950 px-2 py-1 text-[10px] text-slate-400">
              👑 物品与卷轴由 DM 赏赐发放
            </span>
          )}
        </div>

        {/* SRD Consumables Picker */}
        {freeEditAllowed && itemPickerOpen && (
          <div className="animate-fade-in rounded-xl border border-emerald-500/35 bg-obsidian-950/90 p-2.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-emerald-300">5e 战斗药水与投掷道具库</span>
              <button
                type="button"
                onClick={() => setItemPickerOpen(false)}
                className="text-[11px] text-slate-400 hover:text-white"
              >
                收起
              </button>
            </div>
            <div className="grid max-h-44 grid-cols-1 gap-1.5 overflow-y-auto sm:grid-cols-2">
              {consumableCatalog.map((preset) => (
                <div
                  key={preset.name}
                  className="flex items-center justify-between gap-2 rounded-lg border border-obsidian-800 bg-obsidian-900/90 px-2.5 py-1.5"
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-bold text-slate-100">{preset.name}</div>
                    <RichTooltip content={preset.summary}>
                      <div className="line-clamp-1 text-[10px] text-slate-400">{preset.summary}</div>
                    </RichTooltip>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      addInventoryItem({ ...preset, equipped: false, attuned: false });
                      pushToast(`已放入背包：【${preset.name}】`, 'gold');
                    }}
                    className="shrink-0 rounded-md bg-emerald-500/20 px-2 py-1 text-[10px] font-bold text-emerald-200 hover:bg-emerald-500/35"
                  >
                    + 加入
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 5e DMG Full SRD Spell Scroll Generator */}
        {scrollPickerOpen && (
          <div className="animate-fade-in rounded-xl border border-purple-500/40 bg-obsidian-950/95 p-2.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-purple-300">
                📜 5e 魔法卷轴全量法术库（自动按 DMG 表匹配 DC / 法攻）
              </span>
              <button
                type="button"
                onClick={() => setScrollPickerOpen(false)}
                className="text-[11px] text-slate-400 hover:text-white"
              >
                收起
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="relative flex-1 min-w-[160px]">
                <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={scrollSearch}
                  onChange={(e) => setScrollSearch(e.target.value)}
                  placeholder="搜索法术名（如 火球术 / 迷踪步 / 护盾术 / 祝福术）..."
                  className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 py-1 pl-7 pr-2 text-xs text-slate-100 focus:border-purple-400 focus:outline-none"
                />
              </div>
              <select
                value={scrollLevelFilter}
                onChange={(e) =>
                  setScrollLevelFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))
                }
                className="rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1 text-xs text-slate-200"
              >
                <option value="all">全部环阶</option>
                <option value={0}>戏法</option>
                {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((l) => (
                  <option key={l} value={l}>
                    {l} 环
                  </option>
                ))}
              </select>
            </div>
            <div className="grid max-h-48 grid-cols-1 gap-1.5 overflow-y-auto sm:grid-cols-2">
              {filteredScrollSpells.map((sp) => {
                const st = getSpellScrollStats5e(sp.level);
                return (
                  <div
                    key={sp.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-obsidian-800 bg-obsidian-900/90 px-2.5 py-1.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 truncate text-xs font-bold text-purple-200">
                        <span>{sp.name}</span>
                        <span className="rounded bg-purple-950/80 px-1 py-0.5 font-mono text-[9px] text-gold-300">
                          {sp.level === 0 ? '戏法' : `${sp.level}环`} · DC{st.saveDc}/+{st.attackBonus}
                        </span>
                      </div>
                      <RichTooltip content={sp.summary}>
                        <div className="line-clamp-1 text-[10px] text-slate-400">{sp.summary}</div>
                      </RichTooltip>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const scrollItem = createSpellScrollItem5e(sp, 1);
                        addInventoryItem({ ...scrollItem, equipped: false, attuned: false });
                        pushToast(`📜 已放入背包：【${scrollItem.name}】`, 'gold');
                      }}
                      className="shrink-0 rounded-md bg-purple-500/25 px-2 py-1 text-[10px] font-bold text-purple-100 hover:bg-purple-500/40"
                    >
                      + 加入
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Custom Item Creator */}
        {customOpen && (
          <div className="animate-fade-in grid grid-cols-1 gap-2 rounded-xl border border-obsidian-700 bg-obsidian-950/90 p-2.5 sm:grid-cols-4">
            <input
              type="text"
              placeholder="物品名（如 秘银护符 / 秘药）"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              className="rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1 text-xs text-slate-100"
            />
            <select
              value={customKind}
              onChange={(e) => setCustomKind(e.target.value as ItemKind)}
              className="rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1 text-xs text-slate-100"
            >
              <option value="consumable">治疗药水/消耗品</option>
              <option value="wondrous">护符/奇物 (装备栏)</option>
              <option value="gear">普通杂物/工具</option>
            </select>
            {customKind === 'consumable' ? (
              <input
                type="text"
                placeholder="回复骰公式 如 2d4+2"
                value={customDice}
                onChange={(e) => setCustomDice(e.target.value)}
                className="rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1 font-mono text-xs text-emerald-200"
              />
            ) : (
              <input
                type="number"
                min={0}
                max={10}
                placeholder="AC加值"
                value={customAcBonus}
                onChange={(e) => setCustomAcBonus(Number(e.target.value) || 0)}
                className="rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1 font-mono text-xs text-sky-200"
              />
            )}
            <div className="flex gap-1.5">
              <input
                type="text"
                placeholder="效果简述"
                value={customSummary}
                onChange={(e) => setCustomSummary(e.target.value)}
                className="min-w-0 flex-1 rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1 text-xs text-slate-100"
              />
              <button
                type="button"
                onClick={handleAddCustom}
                className="shrink-0 rounded-lg bg-gold-500 px-2.5 py-1 text-xs font-bold text-obsidian-950 hover:bg-gold-400"
              >
                确认
              </button>
            </div>
          </div>
        )}

        {/* Backpack List */}
        {backpackItems.length === 0 ? (
          <div className="rounded-xl border border-dashed border-obsidian-700 py-4 text-center text-xs text-slate-500">
            背包暂无消耗品或杂物，点击「添加药水 / 消耗品」补充补给。
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {backpackItems.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-obsidian-700/80 bg-obsidian-950/75 p-2.5"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-bold text-emerald-200">{item.name}</span>
                    <span className="rounded bg-obsidian-900 px-1.5 py-0.5 text-[9px] text-slate-400">
                      {KIND_LABELS[item.kind]}
                    </span>
                  </div>
                  <RichTooltip content={item.summary}>
                    <div className="line-clamp-1 text-[10px] text-slate-400">{item.summary}</div>
                  </RichTooltip>
                  {item.spellScroll && (() => {
                    const evalRes = evaluateSpellScrollUsability5e(
                      character,
                      item.spellScroll,
                      Boolean(houseRules.anyClassCanUseScrolls)
                    );
                    return (
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        <span className="rounded bg-purple-950/80 px-1.5 py-0.5 font-mono text-[9px] font-bold text-purple-200">
                          📜 DC {item.spellScroll.saveDc} · 法攻 +{item.spellScroll.attackBonus}
                        </span>
                        {evalRes.needsAbilityCheck && (
                          <span className="rounded bg-amber-950/70 px-1.5 py-0.5 text-[9px] text-amber-300">
                            高环须检定 DC {evalRes.checkDc}
                          </span>
                        )}
                        {evalRes.canCopyToSpellbook && (
                          <button
                            type="button"
                            onClick={() => void handleCopyScrollToSpellbook(item)}
                            className="inline-flex items-center gap-0.5 rounded bg-sky-500/25 px-1.5 py-0.5 text-[10px] font-bold text-sky-200 hover:bg-sky-500/40"
                          >
                            <BookOpen className="h-2.5 w-2.5" />
                            抄录进法术书 (奥秘 DC {evalRes.copyArcanaDc})
                          </button>
                        )}
                      </div>
                    );
                  })()}
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <div className="inline-flex items-center rounded-md border border-obsidian-700 bg-obsidian-900 font-mono text-[10px]">
                    <button
                      type="button"
                      onClick={() =>
                        updateCharacter((p) => ({
                          ...p,
                          inventory: (p.inventory || [])
                            .map((x) => (x.id === item.id ? { ...x, quantity: x.quantity - 1 } : x))
                            .filter((x) => x.quantity > 0),
                        }))
                      }
                      className="px-1.5 py-0.5 text-slate-300 hover:text-white"
                    >
                      -
                    </button>
                    <span className="px-1.5 font-bold text-gold-300">{item.quantity}</span>
                    {freeEditAllowed && (
                      <button
                        type="button"
                        onClick={() =>
                          updateCharacter((p) => ({
                            ...p,
                            inventory: (p.inventory || []).map((x) =>
                              x.id === item.id ? { ...x, quantity: x.quantity + 1 } : x
                            ),
                          }))
                        }
                        className="px-1.5 py-0.5 text-slate-300 hover:text-white"
                      >
                        +
                      </button>
                    )}
                  </div>
                  {freeEditAllowed && (
                    <button
                      type="button"
                      onClick={() => removeInventoryItem(item.id)}
                      title="移除物品"
                      className="rounded p-1 text-slate-500 hover:bg-crimson-900/40 hover:text-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
