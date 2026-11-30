import { signal, computed } from '@preact/signals';
import type { TechniqueId } from '../pacts/schema';

// The steps every tutorial shares, a Technique's own steps (`electro.supply`),
// and the bare-hands block's (`hands.combo`).
export type TutorialStepId = 'move' | 'camera' | 'sign' | 'aura' | 'clash' | 'pact' | 'wager' | 'max' | 'done' | `${TechniqueId}.${string}` | `hands.${string}`;
export type PauseTab = 'menu' | 'settings' | 'controls' | 'codex' | 'map';
export type EncounterId = 'sparring' | 'kuroda' | 'ancient' | 'dummy-room' | 'city-alley' | 'city-canal' | 'kuroda-yard' | 'kuroda-house' | 'city-roofs';
export type DrillId = 'recoil-crane' | 'field-reading' | 'striking-posts' | 'heat-quench' | 'tension-lanes' | 'electro-wet-stone' | 'friction-suriashi' | 'dark-kaeshi' | 'fuel-dokasen';

export type AppState =
  | { kind: 'boot'; progress: number; label: string }
  | { kind: 'title' }
  | { kind: 'tutorial'; step: TutorialStepId }
  | { kind: 'explore' }
  | { kind: 'workshop'; resume: AppState }
  | { kind: 'drill'; id: DrillId }
  | { kind: 'encounter'; id: EncounterId }
  | { kind: 'cinematic'; resume: AppState }
  | { kind: 'paused'; resume: AppState; tab: PauseTab }
  | { kind: 'defeat' }
  | { kind: 'rooftop' }
  | { kind: 'rooftop-offer' }
  | { kind: 'rooftop-end' };

export const appState = signal<AppState>({ kind: 'boot', progress: 0, label: 'Preparing' });

export const worldRuns = computed(() => {
  const k = appState.value.kind;
  return k === 'tutorial' || k === 'explore' || k === 'encounter' || k === 'drill' || k === 'cinematic' || k === 'rooftop';
});

export const uiBlocksInput = computed(() => {
  const k = appState.value.kind;
  return k === 'boot' || k === 'title' || k === 'workshop' || k === 'paused' || k === 'defeat' || k === 'rooftop-offer' || k === 'rooftop-end';
});

export function setState(next: AppState): void {
  appState.value = next;
}

// A scene that ends (a fight, a drill) leaves its state wherever that state
// is: the current one, or the one waiting under a cutscene, the pause menu
// or the Workshop to be resumed. A fight won by a Maximum Output ends inside
// its cutscene, which must then hand back to `next`, not to the fight.
export function leaveScene(kind: AppState['kind'], next: AppState): void {
  const swap = (s: AppState): AppState => s.kind === kind ? next : 'resume' in s ? { ...s, resume: swap(s.resume) } as AppState : s;
  appState.value = swap(appState.value);
}

export function pause(tab: PauseTab = 'menu'): void {
  const cur = appState.value;
  if (cur.kind === 'paused') { appState.value = { ...cur, tab }; return; }
  if (!worldRuns.value) return;
  appState.value = { kind: 'paused', resume: cur, tab };
}

export function resume(): void {
  const cur = appState.value;
  if (cur.kind === 'paused' || cur.kind === 'cinematic' || cur.kind === 'workshop') appState.value = cur.resume;
}

// The Workshop pauses the world and returns to the state it opened from, so
// a tutorial in progress is still in progress after the player closes it.
export function openWorkshop(): void {
  const cur = appState.value;
  if (cur.kind === 'workshop') return;
  appState.value = { kind: 'workshop', resume: cur.kind === 'paused' ? cur.resume : cur };
}
