export interface MapToken {
  id: string;
  name: string;
  kind: 'PC' | 'NPC' | 'Monster';
  ownerClientId?: string;
  entityId?: string;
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
