export interface MapToken {
  id: string;
  name: string;
  kind: 'PC' | 'NPC' | 'Monster';
  ownerClientId?: string;
  entityId?: string;
  /** Optional SRD monster/NPC preset ID so DM right-click "Join Initiative" loads real 5e stats */
  monsterPresetId?: string;
  x: number;
  y: number;
  sizeInCells: number;
  color: string;
  avatarUrl?: string;
  isHidden: boolean;
  label?: string;
}

export interface BattleMapState {
  id: string;
  name: string;
  imageUrl: string;
  gridSize: number;
  showGrid: boolean;
  gridOpacity: number;
  tokens: MapToken[];
}
