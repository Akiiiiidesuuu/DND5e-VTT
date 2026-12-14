import type { HealthTier } from '../types/combat.js';

export function computeHealthTier(hp: number | undefined, maxHp: number | undefined): HealthTier {
  if (hp === undefined || maxHp === undefined || maxHp <= 0) {
    return 'healthy';
  }
  if (hp <= 0) return 'dead';
  const ratio = hp / maxHp;
  if (ratio >= 0.75) return 'healthy';
  if (ratio >= 0.5) return 'injured';
  if (ratio >= 0.25) return 'bloodied';
  return 'critical';
}

export function computeConcentrationDc(damage: number): number {
  return Math.max(10, Math.floor(Math.abs(damage) / 2));
}
