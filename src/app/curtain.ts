import { signal } from '@preact/signals';

// A scene change that moves the player somewhere else (back to the yard,
// up in the plaza, out to the title) happens behind a turned page: ink
// sweeps across, the change is made under it, and the page lifts on the new
// scene. Real time, so it runs the same over a paused world.
export type CurtainPhase = 'clear' | 'closing' | 'closed' | 'opening';

const CLOSE_MS = 280;
const HOLD_MS = 140;
const OPEN_MS = 560;

export const curtain = signal<CurtainPhase>('clear');

export function turnPage(change: () => void): void {
  // A second change asked for while the page is turning is made at once, under it.
  if (curtain.value !== 'clear') { change(); return; }
  curtain.value = 'closing';
  setTimeout(() => {
    curtain.value = 'closed';
    try { change(); } finally {
      setTimeout(() => {
        curtain.value = 'opening';
        setTimeout(() => { curtain.value = 'clear'; }, OPEN_MS);
      }, HOLD_MS);
    }
  }, CLOSE_MS);
}
