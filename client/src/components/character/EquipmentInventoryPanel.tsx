import React, { useState } from 'react';
import { Backpack, Plus, Shield, Sparkles, Swords, Trash2 } from 'lucide-react';
import {
  computeEquipmentDerivedStats5e,
  SRD_EQUIPMENT_CATALOG,
  type ItemKind,
} from '@dnd-vtt/shared';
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
    addInventoryItem,
    removeInventoryItem,
    toggleEquipItem,
    toggleAttuneItem,
    updateCharacter,
    pushToast,
  } = useVttStore();

  const [equipPickerOpen, setEquipPickerOpen] = useState(false);
  const [equipFilter, setEquipFilter] = useState<'all' | 'armor' | 'weapon' | 'wondrous'>('all');
  const [itemPickerOpen, setItemPickerOpen] = useState(false);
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

          <button
            type="button"
            onClick={() => setEquipPickerOpen((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg border border-gold-500/50 bg-gold-500/15 px-2.5 py-1 text-[11px] font-bold text-gold-200 transition hover:bg-gold-500/30 active:scale-[0.98]"
          >
            <Plus className="h-3.5 w-3.5" />
            添加 SRD 装备
          </button>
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
        {equipPickerOpen && (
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
            暂无可穿戴装备，点击「添加 SRD 装备」或使用「引导车卡向导」自动配发职业起始护甲与武器。
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {equipmentItems.map((item) => (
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
                  <RichTooltip content={item.summary}>
                    <div className="line-clamp-1 text-[10px] text-slate-400">{item.summary}</div>
                  </RichTooltip>
                </div>

                <div className="flex shrink-0 items-center gap-1">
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
                  <button
                    type="button"
                    onClick={() => removeInventoryItem(item.id)}
                    title="移除装备"
                    className="rounded p-1 text-slate-500 hover:bg-crimson-900/40 hover:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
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

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setItemPickerOpen((v) => !v);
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
                setCustomOpen((v) => !v);
                setItemPickerOpen(false);
              }}
              className="rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1 text-[11px] text-slate-300 hover:border-gold-500/40 hover:text-white"
            >
              + 自定义物品
            </button>
          </div>
        </div>

        {/* SRD Consumables Picker */}
        {itemPickerOpen && (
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
                  </div>
                  <button
                    type="button"
                    onClick={() => removeInventoryItem(item.id)}
                    title="移除物品"
                    className="rounded p-1 text-slate-500 hover:bg-crimson-900/40 hover:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
