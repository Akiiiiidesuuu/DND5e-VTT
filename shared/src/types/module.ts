import type { MonsterStatBlock } from './monster.js';

export type SceneStatus = 'unvisited' | 'active' | 'completed';

export interface ModuleMeta {
  title: string;
  summary: string;
  levelRange: string;
  dmNotes: string;
}

export interface ModuleHandout {
  title: string;
  content: string;
  imageUrl?: string;
}

export interface ModuleSceneBranch {
  label: string;
  targetSceneId: string;
}

export interface ModuleScene {
  id: string;
  chapter: string;
  title: string;
  status: SceneStatus;
  readAloud: string;
  dmSecrets: string;
  linkedMapId?: string;
  linkedEntityIds: string[];
  handouts: ModuleHandout[];
  branches: ModuleSceneBranch[];
}

export interface PresetToken {
  entityId: string;
  label?: string;
  x: number;
  y: number;
  sizeInCells?: number;
  isHidden?: boolean;
}

export interface ModuleMap {
  id: string;
  name: string;
  imageUrl?: string;
  gridSize: number;
  presetTokens: PresetToken[];
}

export interface ModuleEntity {
  id: string;
  name: string;
  role: 'NPC' | 'Monster';
  hp: number;
  ac: number;
  initBonus: number;
  actions: string;
  personality: string;
  avatar?: string;
  statBlock?: MonsterStatBlock;
}

export interface ModulePackage {
  /** Schema version for backwards-compatible module migration (current: 2) */
  schemaVersion?: number;
  meta: ModuleMeta;
  scenes: ModuleScene[];
  maps: ModuleMap[];
  entities: ModuleEntity[];
}
