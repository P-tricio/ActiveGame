import type { GameDurationSec } from '../types';

export function formatCountdown(remainingSec: number): string {
  const total = Math.max(0, Math.ceil(remainingSec));
  if (total < 60) {
    return `${total}s`;
  }
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatDurationLabel(durationSec: GameDurationSec): string {
  if (durationSec === 90) return '90 s';
  return `${durationSec / 60} min`;
}
