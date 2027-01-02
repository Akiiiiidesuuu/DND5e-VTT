import React, { useState } from 'react';
import { Dices, EyeOff, Flame, Heart, MapPin, Shield, Skull, Sparkles, Swords, X, Zap } from 'lucide-react';
import {
  ABILITY_LIST,
  buildStatBlockFromEntity,
  calcAbilityMod,
  formatSigned,
  inferMonsterSizeInCells,
  type ModuleEntity,
} from '@dnd-vtt/shared';
import { getSocket } from '../../stores/socket';
import { useVttStore } from '../../stores/useVttStore';

interface EntityStatBlockModalProps {
  entity: ModuleEntity | null;
  onClose: () => void;
}

export const EntityStatBlockModal: React.FC<EntityStatBlockModalProps> = ({ entity, onClose }) => {
  const pushToast = useVttStore((s) => s.pushToast);
  const rollDice = useVttStore((s) => s.rollDice);
  const [secretRoll, setSecretRoll] = useState(false);
  const socket = getSocket();

  if (!entity) return null;

  const sb = buildStatBlockFromEntity(entity);
  const sizeCells = inferMonsterSizeInCells(sb.sizeAndType, sb.sizeInCells);

  const handleSpawn = (opts: { addToMap: boolean; addToInitiative: boolean }) => {
    socket.emit(
      'combat:spawn-from-bestiary',
      {
        name: entity.name,
        kind: entity.role === 'NPC' ? 'NPC' : 'Monster',
        statBlock: sb,
        count: 1,
        hp: entity.hp,
        ac: entity.ac,
        initBonus: entity.initBonus,
        sizeInCells: sizeCells,
        isHidden: entity.role === 'Monster',
        addToMap: opts.addToMap,
        addToInitiative: opts.addToInitiative,
        rollInitiative: opts.addToInitiative,
      },
      (res: { ok: boolean }) => {
        if (res?.ok) {
          const dest =
            opts.addToMap && opts.addToInitiative
              ? '战棋地图与先攻表'
              : opts.addToMap
                ? '战棋地图'
                : '先攻表';
          pushToast(`✅ 已将【${entity.name}】加入${dest}`, 'gold');
          onClose();
        }
      }
    );
  };

  const costLabel = (cost: string) =>
    cost === 'bonus' ? '附赠' : cost === 'reaction' ? '反应' : cost === 'free' ? '免费' : '动作';

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[86vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-gold-500/50 bg-obsidian-900 shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-obsidian-700 bg-obsidian-950/90 px-4 py-3">
          <div className="flex items-center gap-3 min-w-0">
            {entity.avatar ? (
              <img
                src={entity.avatar}
                alt={entity.name}
                className="h-12 w-12 shrink-0 rounded-xl border border-gold-500/40 object-cover"
              />
            ) : (
              <div
                className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border ${
                  entity.role === 'Monster'
                    ? 'border-crimson-500/50 bg-crimson-900/50 text-rose-300'
                    : 'border-sky-500/50 bg-sky-900/40 text-sky-300'
                }`}
              >
                {entity.role === 'Monster' ? (
                  <Skull className="h-6 w-6" />
                ) : (
                  <Shield className="h-6 w-6" />
                )}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="truncate font-fantasy text-lg font-bold text-gold-300">
                  {entity.name}
                </h3>
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                    entity.role === 'Monster'
                      ? 'bg-crimson-900/70 text-rose-200'
                      : 'bg-sky-900/60 text-sky-200'
                  }`}
                >
                  {entity.role === 'Monster' ? '怪物' : 'NPC'}
                </span>
                {sb.cr && (
                  <span className="rounded bg-obsidian-800 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-300">
                    CR {sb.cr}
                  </span>
                )}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-400">
                {sb.sizeAndType} · 速度 {sb.speed} 尺 · 占格 {sizeCells}×{sizeCells}
                {sb.senses ? ` · ${sb.senses}` : ''}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSecretRoll((v) => !v)}
              title="开启后从数据卡快捷掷出的检定与伤害仅 DM 可见"
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-bold transition ${
                secretRoll
                  ? 'border-purple-400 bg-purple-500/25 text-purple-200'
                  : 'border-obsidian-700 bg-obsidian-900 text-slate-400 hover:text-slate-200'
              }`}
            >
              <EyeOff className="h-3 w-3" />
              {secretRoll ? '暗骰：开' : '暗骰'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-obsidian-700 bg-obsidian-900 p-1.5 text-slate-400 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Statblock Content */}
        <div className="flex-1 space-y-3.5 overflow-y-auto p-4 text-xs">
          {/* Core Combat Numbers */}
          <div className="grid grid-cols-3 gap-2 font-mono">
            <div className="flex items-center justify-center gap-1.5 rounded-xl border border-rose-500/35 bg-crimson-950/40 py-2 text-rose-200">
              <Heart className="h-4 w-4 text-rose-400" />
              <span className="font-bold">HP {entity.hp}</span>
            </div>
            <div className="flex items-center justify-center gap-1.5 rounded-xl border border-sky-500/35 bg-sky-950/40 py-2 text-sky-200">
              <Shield className="h-4 w-4 text-sky-400" />
              <span className="font-bold">AC {entity.ac}</span>
            </div>
            <div className="flex items-center justify-center gap-1.5 rounded-xl border border-gold-500/35 bg-obsidian-950 py-2 text-gold-300">
              <Zap className="h-4 w-4 text-gold-400" />
              <span className="font-bold">先攻 {formatSigned(entity.initBonus)}</span>
            </div>
          </div>

          {/* 6 Abilities */}
          <div className="grid grid-cols-6 gap-1.5 text-center">
            {ABILITY_LIST.map((ab) => {
              const score = sb.abilities[ab.key] ?? 10;
              const mod = calcAbilityMod(score);
              return (
                <div
                  key={ab.key}
                  className="rounded-xl border border-obsidian-700 bg-obsidian-950/80 py-1.5"
                >
                  <div className="text-[10px] text-slate-400">{ab.label}</div>
                  <div className="mt-0.5 font-mono text-xs font-bold text-slate-100">
                    {score}{' '}
                    <span className="text-[10px] text-gold-300">({formatSigned(mod)})</span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Saving Throws / Skills / Defenses / Spell Slots */}
          {(sb.savingThrows ||
            sb.skills?.length ||
            sb.resistances?.length ||
            sb.immunities?.length ||
            sb.vulnerabilities?.length ||
            sb.conditionImmunities?.length ||
            sb.spellSlots) && (
            <div className="space-y-1.5 rounded-xl border border-obsidian-700/80 bg-obsidian-950/60 p-3 text-[11px]">
              {sb.savingThrows && Object.keys(sb.savingThrows).length > 0 && (
                <div className="text-slate-300">
                  <strong className="text-gold-300">豁免熟练：</strong>
                  {Object.entries(sb.savingThrows)
                    .map(([k, v]) => {
                      const label = ABILITY_LIST.find((a) => a.key === k)?.label || k;
                      return `${label} ${formatSigned(v as number)}`;
                    })
                    .join(' · ')}
                </div>
              )}
              {sb.skills && sb.skills.length > 0 && (
                <div className="text-slate-300">
                  <strong className="text-gold-300">技能熟练：</strong>
                  {sb.skills.map((s) => `${s.label} ${formatSigned(s.bonus)}`).join(' · ')}
                </div>
              )}
              {sb.immunities && sb.immunities.length > 0 && (
                <div className="text-purple-200">
                  <strong className="text-purple-300">伤害免疫：</strong>
                  {sb.immunities.join('、')}
                </div>
              )}
              {sb.resistances && sb.resistances.length > 0 && (
                <div className="text-sky-200">
                  <strong className="text-sky-300">伤害抗性：</strong>
                  {sb.resistances.join('、')}
                </div>
              )}
              {sb.vulnerabilities && sb.vulnerabilities.length > 0 && (
                <div className="text-rose-200">
                  <strong className="text-rose-300">伤害易伤：</strong>
                  {sb.vulnerabilities.join('、')}
                </div>
              )}
              {sb.conditionImmunities && sb.conditionImmunities.length > 0 && (
                <div className="text-emerald-200">
                  <strong className="text-emerald-300">状态免疫：</strong>
                  {sb.conditionImmunities.join('、')}
                </div>
              )}
              {sb.spellSlots && Object.keys(sb.spellSlots).length > 0 && (
                <div className="text-amber-200">
                  <strong className="text-amber-300">
                    法术位{sb.spellSaveDc ? `（DC ${sb.spellSaveDc}）` : ''}：
                  </strong>
                  {Object.entries(sb.spellSlots)
                    .map(([lv, cnt]) => `${lv}环×${cnt}`)
                    .join(' / ')}
                </div>
              )}
            </div>
          )}

          {/* Personality / Roleplay */}
          {entity.personality && (
            <div className="rounded-xl border border-amber-500/25 bg-amber-950/15 p-3 text-[11px] leading-relaxed text-amber-100/90">
              <strong className="text-amber-300">性格与扮演：</strong>
              {entity.personality}
            </div>
          )}

          {/* Traits */}
          {sb.traits && sb.traits.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 font-bold text-gold-300">
                <Sparkles className="h-3.5 w-3.5" />
                特性与被动 ({sb.traits.length})
              </div>
              <div className="space-y-1.5">
                {sb.traits.map((t, idx) => (
                  <div
                    key={`${t.name}-${idx}`}
                    className="rounded-xl border border-obsidian-800 bg-obsidian-950/75 p-2.5 text-[11px] leading-relaxed text-slate-300"
                  >
                    <strong className="text-gold-200">{t.name}：</strong>
                    {t.description}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Structured Actions & Spells */}
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 font-bold text-rose-300">
              <Swords className="h-3.5 w-3.5" />
              行动选项与法术 ({sb.actions.length})
            </div>
            <div className="space-y-2">
              {sb.actions.map((act) => (
                <div
                  key={act.id}
                  className="rounded-xl border border-obsidian-700/80 bg-obsidian-950/85 p-3 space-y-1"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-bold text-slate-100">
                      {act.spellLevel !== undefined ? (
                        <Flame className="h-3.5 w-3.5 text-purple-300" />
                      ) : (
                        <Swords className="h-3.5 w-3.5 text-rose-300" />
                      )}
                      <span>{act.name}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1 font-mono text-[10px]">
                      <span className="rounded border border-emerald-500/40 bg-emerald-950/50 px-1.5 py-0.5 text-emerald-200">
                        {costLabel(act.actionCost)}
                      </span>
                      {act.range && (
                        <span className="rounded border border-obsidian-700 bg-obsidian-900 px-1.5 py-0.5 text-slate-300">
                          {act.range}
                        </span>
                      )}
                      {act.attackBonus !== undefined && (
                        <button
                          type="button"
                          onClick={() =>
                            rollDice({
                              expression: `1d20${formatSigned(act.attackBonus!)}`,
                              label: `${act.name} · 命中检定`,
                              senderOverride: entity.name,
                              isSecret: secretRoll,
                              consumeInspiration: false,
                              meta: { isAttack: true },
                            })
                          }
                          title="一键掷出该动作命中检定"
                          className="inline-flex items-center gap-1 rounded border border-sky-400/60 bg-sky-950/70 px-1.5 py-0.5 font-bold text-sky-200 hover:bg-sky-800/70"
                        >
                          <Dices className="h-2.5 w-2.5" />
                          命中 {formatSigned(act.attackBonus)}
                        </button>
                      )}
                      {act.saveDc && (
                        <span className="rounded border border-purple-500/40 bg-purple-950/50 px-1.5 py-0.5 text-purple-200">
                          DC {act.saveDc}
                        </span>
                      )}
                      {act.damageExpr && (
                        <button
                          type="button"
                          onClick={async () => {
                            await rollDice({
                              expression: act.damageExpr!,
                              label: `${act.name} · ${act.damageType || '物理'}伤害`,
                              advantage: 'normal',
                              senderOverride: entity.name,
                              isSecret: secretRoll,
                              consumeInspiration: false,
                              meta: { damageType: act.damageType || '物理' },
                            });
                            if (act.bonusDamageExpr) {
                              await rollDice({
                                expression: act.bonusDamageExpr,
                                label: `${act.name} · 附加${act.bonusDamageType || ''}伤害`,
                                advantage: 'normal',
                                senderOverride: entity.name,
                                isSecret: secretRoll,
                                consumeInspiration: false,
                                meta: { damageType: act.bonusDamageType },
                              });
                            }
                          }}
                          title="一键掷出该动作伤害"
                          className="inline-flex items-center gap-1 rounded border border-rose-400/60 bg-crimson-950/70 px-1.5 py-0.5 font-bold text-rose-200 hover:bg-crimson-800/70"
                        >
                          <Dices className="h-2.5 w-2.5" />
                          {act.damageExpr}
                          {act.bonusDamageExpr ? `+${act.bonusDamageExpr}` : ''} {act.damageType || ''}
                        </button>
                      )}
                    </div>
                  </div>
                  {act.description && (
                    <p className="whitespace-pre-wrap text-[11px] leading-relaxed text-slate-300">
                      {act.description}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Footer Quick Spawn Controls */}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-obsidian-800 bg-obsidian-950/90 px-4 py-3 text-xs">
          <button
            type="button"
            onClick={() => handleSpawn({ addToMap: true, addToInitiative: false })}
            className="inline-flex items-center gap-1.5 rounded-xl border border-obsidian-700 bg-obsidian-900 px-3 py-1.5 font-semibold text-slate-200 hover:border-gold-500/50 hover:text-gold-200"
          >
            <MapPin className="h-3.5 w-3.5 text-emerald-400" />
            放到战棋地图
          </button>
          <button
            type="button"
            onClick={() => handleSpawn({ addToMap: true, addToInitiative: true })}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-gold-600 to-gold-500 px-4 py-1.5 font-extrabold text-obsidian-950 shadow-gold hover:brightness-110"
          >
            <Swords className="h-3.5 w-3.5" />
            放到地图并拉入先攻
          </button>
        </div>
      </div>
    </div>
  );
};
