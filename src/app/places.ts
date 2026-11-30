import { signal } from '@preact/signals';
import type { Zone } from '../world/region';

// The name of a journey's stage, lettered across the top of the page as the
// player walks into it (the Academy, the valley, the pass road, the
// outskirts, Shinonome). Smaller places keep the caption under the compass.
// `hud.place` is the event: the HUD letters it, and the sound can follow it.
export interface PlaceTitle { id: string; label: string; jp: string; n: number }

// A new stage must hold this long before it is named, so a step back over a
// border does not name anything.
const SETTLE = 0.8;
// A stage named this recently is not named again: walking out of the gate
// and straight back in says nothing the second time.
const REPEAT = 90;
// How long the title stays on the page; the HUD's animation runs as long.
export const PLACE_SECONDS = 5.2;

export const placeTitle = signal<PlaceTitle | null>(null);

export class PlaceTitles {
  private here: string | null = null;
  private next: string | null = null;
  private held = 0;
  private shown = 0;
  private clock = 0;
  private said = new Map<string, number>();
  private n = 0;

  // A new run starts with no stage behind it.
  reset(): void {
    this.here = this.next = null;
    this.held = 0;
    this.said.clear();
    placeTitle.value = null;
  }

  // Counts the stage as already said: the tutorial's own banner names the Academy.
  mark(id: string): void { this.said.set(id, this.clock); this.here = id; }

  // `quiet` holds a name back (a cutscene, a menu, the camera still arriving) until it ends.
  update(raw: number, area: Zone | null, quiet: boolean): void {
    this.clock += raw;
    if (placeTitle.value && (this.shown -= raw) <= 0) placeTitle.value = null;
    const id = area?.id ?? null;
    if (id === this.here) { this.next = null; return; }
    if (id !== this.next) { this.next = id; this.held = 0; }
    this.held += raw;
    if (this.held < SETTLE || quiet) return;
    this.here = id;
    this.next = null;
    if (!area) return;
    const last = this.said.get(area.id);
    this.said.set(area.id, this.clock);
    if (last !== undefined && this.clock - last < REPEAT) return;
    placeTitle.value = { id: area.id, label: area.label, jp: area.jp ?? '', n: ++this.n };
    this.shown = PLACE_SECONDS;
  }
}
