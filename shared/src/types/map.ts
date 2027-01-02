import type { FactionType } from './combat.js';

export interface MapToken {
  id: string;
  name: string;
  kind: 'PC' | 'NPC' | 'Monster' | 'Companion';
  /** V27: Dynamic Faction / Attitude synced with Combatant */
  faction?: FactionType;
  /** V27: Optional faction group label for group hostility */
  factionGroup?: string;
  ownerClientId?: string;
  entityId?: string;
  /** Optional SRD monster/NPC preset ID so DM right-click "Join Initiative" loads real 5e stats */
  monsterPresetId?: string;
  x: number;
  y: number;
  /** V26 Tier-3: Elevation in feet (0 = ground, >0 = flying/climbing; triggers fall damage on drop) */
  elevationFt?: number;
  /** V26 Tier-3: Companion/Familiar/Mount/Summon/Spiritual Weapon subtype */
  companionKind?: 'familiar' | 'mount' | 'summon' | 'spiritual_weapon';
  /** V28: Mounted Combat (PHB p.198) — ID of the mount token this rider is currently riding */
  mountedOnTokenId?: string;
  sizeInCells: number;
  color: string;
  avatarUrl?: string;
  isHidden: boolean;
  label?: string;
}

export interface MapFogState {
  enabled: boolean;
  /** Grid cell keys "gx,gy" revealed to players */
  revealedCells: string[];
}

export interface MapDrawingStroke {
  id: string;
  authorId: string;
  authorName: string;
  color: string;
  width: number;
  points: Array<{ x: number; y: number }>;
}

export type AmbientLightLevel = 'bright' | 'dim' | 'darkness';

export interface MapLightSource {
  id: string;
  name: string;
  x: number;
  y: number;
  /** Bright light radius in feet (e.g. Torch = 20ft) */
  brightRadiusFt: number;
  /** Additional dim light radius beyond bright (total radius = brightRadiusFt + dimRadiusFt, e.g. Torch = 20+20 = 40ft) */
  dimRadiusFt: number;
  /** Optional token ID this light moves with (e.g. player holding torch / Light cantrip) */
  attachedTokenId?: string;
  color?: string;
  /** Optional gameClock totalMinutes when this light expires (e.g. +60 min for Torch/Light) */
  expiresAtGameMin?: number;
}

export interface MapLightingState {
  ambient: AmbientLightLevel;
  sources: MapLightSource[];
}

export interface MapHazardZone {
  id: string;
  name: string;
  kind:
    | 'spirit_guardians'
    | 'darkness'
    | 'web'
    | 'grease'
    | 'silence'
    | 'wall_of_fire'
    | 'hunger_of_hadar'
    | 'custom';
  shape: 'sphere' | 'cube' | 'line' | 'aura';
  /** Center (sphere/cube/aura) or start (line) in canvas pixels */
  x: number;
  y: number;
  /** Radius (sphere/aura) or side/length (cube/line) in feet */
  sizeFt: number;
  /** Width in feet for line/wall zones (default 5ft) */
  widthFt?: number;
  /** Direction in degrees for line/cone zones */
  angleDeg?: number;
  /** If attached to a moving combatant (e.g. Spirit Guardians aura) */
  attachedToCombatantId?: string;
  /** Caster combatant ID (used to auto-remove on concentration drop & exclude allies where applicable) */
  casterCombatantId?: string;
  casterName?: string;
  casterSide?: 'party' | 'monster';
  color: string;
  saveAbility?: 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha';
  saveDc?: number;
  damageExpr?: string;
  damageType?: string;
  saveHalfOnSuccess?: boolean;
  applyConditionOnFail?: string;
  difficultTerrain?: boolean;
  silences?: boolean;
  blocksSight?: boolean;
  remainingRounds?: number;
}

/** V27: DM-placed secret map trap / trigger zone */
export interface MapTrap {
  id: string;
  name: string;
  /** Center X/Y in canvas pixels */
  x: number;
  y: number;
  /** Trigger radius in grid cells (default 0.7 = single 5ft square) */
  radiusCells: number;
  /** Passive/Active Perception DC to spot */
  detectDc: number;
  /** Thieves' Tools / Sleight of Hand DC to disarm */
  disarmDc: number;
  saveAbility?: 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha';
  saveDc?: number;
  damageExpr?: string;
  damageType?: string;
  saveHalfOnSuccess?: boolean;
  applyConditionOnFail?: string;
  description?: string;
  /** Hidden from PLs until revealed or triggered */
  revealed: boolean;
  disarmed?: boolean;
  triggered?: boolean;
  oneShot?: boolean;
}

/** V27: Lightweight tactical wall / door segment blocking line-of-sight & movement */
export type MapWallKind = 'wall' | 'door' | 'locked_door' | 'secret_door';

export interface MapWallSegment {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  kind: MapWallKind;
  /** Doors / secret doors allow passage & vision when isOpen === true */
  isOpen?: boolean;
  /** V28: Spell-created magical barrier (Wall of Force / Forcecage) */
  isForceWall?: boolean;
  casterCombatantId?: string;
}

export interface BattleMapState {
  id: string;
  name: string;
  imageUrl: string;
  gridSize: number;
  showGrid: boolean;
  gridOpacity: number;
  tokens: MapToken[];
  /** V25: Persistent map hazard zones & spell auras (Spirit Guardians, Web, Grease, Darkness, Silence, Wall of Fire, etc.) */
  hazardZones?: MapHazardZone[];
  /** V26 Tier-3: Fog of War (DM reveals grid cells; unrevealed enemies hidden from PLs) */
  fog?: MapFogState;
  /** V26 Tier-3: Painted Difficult Terrain grid cell keys "gx,gy" (costs 2x movement) */
  difficultTerrainCells?: string[];
  /** V26 Tier-3: Freehand tactical annotations & drawings */
  drawings?: MapDrawingStroke[];
  /** V26 Tier-3: Ambient lighting & dynamic light sources (Torches, Light spell, Lanterns) */
  lighting?: MapLightingState;
  /** V27: Secret map traps & triggers (unrevealed traps stripped for PLs) */
  traps?: MapTrap[];
  /** V27: Tactical wall & door segments (closed secret doors stripped for PLs) */
  walls?: MapWallSegment[];
  /** V27: Auto-reveal Fog of War cells around PC tokens as they move (blocked by closed walls/doors) */
  autoFogVision?: boolean;
}
