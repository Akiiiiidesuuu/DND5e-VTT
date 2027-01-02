import React, { memo, useEffect, useState } from 'react';
import { EyeOff } from 'lucide-react';
import {
  FACTION_META,
  getEffectiveFaction,
  HEALTH_TIER_META,
  isCombatantDead,
  type Combatant,
  type MapToken,
  type MemberRole,
} from '@dnd-vtt/shared';

interface MapTokenItemProps {
  token: MapToken;
  posX: number;
  posY: number;
  gridSize: number;
  isDragging: boolean;
  disablePointerEvents: boolean;
  role: MemberRole;
  linkedCombatant?: Combatant;
  isTargeted: boolean;
  isInAoePreview: boolean;
  distFt: number | null;
  onTokenMouseDown: (e: React.MouseEvent, token: MapToken) => void;
}

/**
 * Memoized Battle Map Token node.
 * Avoids re-rendering unchanged tokens during pan/drag/ruler updates and gracefully falls back
 * to colored initials if an avatar image fails to load.
 */
export const MapTokenItem: React.FC<MapTokenItemProps> = memo(
  ({
    token,
    posX,
    posY,
    gridSize,
    isDragging,
    disablePointerEvents,
    role,
    linkedCombatant,
    isTargeted,
    isInAoePreview,
    distFt,
    onTokenMouseDown,
  }) => {
    const [avatarFailed, setAvatarFailed] = useState(false);

    useEffect(() => {
      setAvatarFailed(false);
    }, [token.avatarUrl]);

    const diameter = Math.max(32, token.sizeInCells * gridSize - 8);
    const isDeadMonster = Boolean(
      linkedCombatant && linkedCombatant.type !== 'pc' && isCombatantDead(linkedCombatant)
    );
    const effTokFaction = getEffectiveFaction(linkedCombatant || token);
    const hasFaerieFire = Boolean(linkedCombatant?.conditions?.includes('妖火'));
    const isInvisibleGhost = Boolean(
      linkedCombatant?.conditions?.includes('隐形') && !hasFaerieFire
    );

    const tier = linkedCombatant
      ? HEALTH_TIER_META[linkedCombatant.healthTier] || HEALTH_TIER_META.healthy
      : null;
    const pct =
      linkedCombatant && tier
        ? role !== 'DM' && linkedCombatant.type !== 'pc'
          ? tier.barPercent
          : Math.min(
              100,
              Math.max(
                0,
                ((linkedCombatant.hp ?? 0) / Math.max(1, linkedCombatant.maxHp ?? 1)) * 100
              )
            )
        : 0;

    return (
      <div
        onMouseDown={(e) => onTokenMouseDown(e, token)}
        style={{
          left: posX,
          top: posY,
          width: diameter,
          height: diameter,
          transform: 'translate(-50%, -50%)',
        }}
        className={`group absolute flex cursor-grab items-center justify-center rounded-full border-2 shadow-lg ${
          isDragging ? '' : 'transition-opacity'
        } active:cursor-grabbing ${disablePointerEvents ? 'pointer-events-none' : ''} ${
          isDeadMonster
            ? 'border-slate-600 opacity-45 grayscale'
            : token.isHidden
              ? 'border-dashed border-purple-300 opacity-55'
              : isInvisibleGhost
                ? 'border-dashed border-cyan-300/90 opacity-50 ring-1 ring-cyan-400/55'
                : hasFaerieFire
                  ? 'border-fuchsia-300 ring-2 ring-fuchsia-400/75'
                  : token.kind === 'PC'
                    ? 'border-gold-300 shadow-gold'
                    : token.kind === 'Companion'
                      ? 'border-purple-400'
                      : FACTION_META[effTokFaction].tokenBorderClass
        } ${isDragging ? 'z-30 ring-4 ring-gold-400/50' : 'z-10 hover:z-20'}`}
      >
        <div
          style={{ backgroundColor: token.color }}
          className="flex h-full w-full items-center justify-center overflow-hidden rounded-full"
        >
          {token.avatarUrl && !avatarFailed ? (
            <img
              src={token.avatarUrl}
              alt={token.name}
              loading="lazy"
              draggable={false}
              onError={() => setAvatarFailed(true)}
              className="h-full w-full object-cover"
            />
          ) : (
            <span className="font-bold text-white drop-shadow text-xs">
              {token.label || token.name.slice(0, 2)}
            </span>
          )}
        </div>

        {/* Dead Corpse Overlay Badge */}
        {isDeadMonster && (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-full bg-black/55 text-base font-extrabold text-rose-300">
            💀
          </span>
        )}

        {/* Hidden Badge for DM */}
        {token.isHidden && role === 'DM' && (
          <span className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-purple-700 text-white shadow">
            <EyeOff className="h-3 w-3" />
          </span>
        )}

        {/* Elevation / Flying Badge */}
        {(token.elevationFt || 0) > 0 && (
          <span
            title={`当前高度：${token.elevationFt} 尺（高空/飞行状态，右键可调整高度或结算坠落）`}
            className="pointer-events-none absolute -top-3.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full border border-sky-400/70 bg-sky-950/95 px-1.5 py-0.2 font-mono text-[9px] font-bold text-sky-200 shadow"
          >
            🪽{token.elevationFt}尺
          </span>
        )}

        {/* Mounted Badge */}
        {token.mountedOnTokenId && (
          <span
            title="骑乘状态（移动坐骑将自动携带骑手，右键可下马）"
            className="pointer-events-none absolute -bottom-1.5 -right-1.5 flex h-5 w-5 items-center justify-center rounded-full border border-amber-400/80 bg-amber-950/95 text-[10px] shadow"
          >
            🐴
          </span>
        )}

        {/* Invisible Ghost Badge */}
        {isInvisibleGhost && !isDeadMonster && (
          <span
            title="隐形状态（常规视觉不可见：攻击优势 / 被攻击劣势 / 离开触及免借机）"
            className="pointer-events-none absolute -left-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full border border-cyan-300/70 bg-cyan-950/90 text-[10px] shadow"
          >
            👻
          </span>
        )}

        {/* Linked Combatant Health Bar, Target Reticle Ring & 5e Distance Badge */}
        {linkedCombatant && tier && (
          <>
            {isInAoePreview && (
              <span className="pointer-events-none absolute -inset-2.5 rounded-full border-2 border-amber-300 bg-amber-400/20 shadow-[0_0_20px_rgba(251,191,36,0.85)] animate-pulse" />
            )}
            {isTargeted && !isInAoePreview && (
              <>
                <span className="pointer-events-none absolute -inset-2 rounded-full border-2 border-dashed border-rose-400 shadow-[0_0_16px_rgba(244,63,94,0.65)] animate-pulse" />
                {distFt !== null && (
                  <span className="pointer-events-none absolute -top-7 whitespace-nowrap rounded-md border border-rose-400/70 bg-obsidian-950/95 px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-rose-200 shadow">
                    🎯 {distFt}尺
                  </span>
                )}
              </>
            )}
            <div className="pointer-events-none absolute -top-2.5 h-1.5 w-full overflow-hidden rounded-full border border-obsidian-950 bg-obsidian-950/90">
              <div
                className={`h-full transition-[width] duration-200 ${tier.barClass}`}
                style={{ width: `${pct}%` }}
              />
            </div>
          </>
        )}

        {/* Nameplate */}
        <div className="pointer-events-none absolute -bottom-5 whitespace-nowrap rounded bg-obsidian-950/90 px-1.5 py-0.5 text-[10px] font-semibold text-slate-100 border border-obsidian-700/80 shadow">
          {token.name}
        </div>
      </div>
    );
  }
);

MapTokenItem.displayName = 'MapTokenItem';
