import { signal } from '@preact/signals';
import { type Pact, type TechniqueId, type ShapeTable, validatePact, upgradePact, type Validation } from './schema';
import { type AbilitySlot, EXTRA_SLOTS } from './slots';
import { estimateResolve, countedBefore, freshTelemetry, upgradeTelemetry, type Telemetry, type ResolveEstimate } from './resolve';

const KEY = 'zenko.pacts.v3';
const LEGACY_KEY = 'zenko.pacts.v2';

// Per Technique, what each key is bound to: an inscribed Pact's id, or null
// for the raw Technique after the player unbinds. A missing entry has never
// been set, so the catalogue may still claim it.
type Bindings = Partial<Record<TechniqueId, Partial<Record<AbilitySlot, string | null>>>>;
// `claimed` lists the catalogue Abilities that have had their turn at a slot,
// so one the player unbinds stays unbound after a reload.
interface Saved { inscribed: Pact[]; drafts: Pact[]; bindings: Bindings; claimed: string[]; telemetry: Telemetry; encounters: number }

// The player's Pacts. Inscribed Pacts are permanent. Each key binds to one
// inscribed Pact of the current Technique or to nothing, which is the raw
// Technique. Every catalogue Ability arrives inscribed and bound (issue #3):
// on its own slot, or on the first free extra slot when another Ability holds it (issue #41).
export class PactBook {
  readonly inscribed = signal<Pact[]>([]);
  readonly drafts = signal<Pact[]>([]);
  readonly bindings = signal<Bindings>({});
  readonly preview = signal<Pact | null>(null);
  private claimed = new Set<string>();
  telemetry: Telemetry = freshTelemetry();
  technique: TechniqueId = 'recoil';
  encounters = 0;
  private catalogue = new Map<TechniqueId, Pact[]>();
  private shapes = new Map<TechniqueId, ReadonlySet<string>>();

  constructor() { this.load(); }

  registerCatalogue(id: TechniqueId, pacts: Pact[], shapes: readonly string[]): void { this.catalogue.set(id, pacts); this.shapes.set(id, new Set(shapes)); this.seed(); }
  setTechnique(id: TechniqueId): void { this.technique = id; this.preview.value = null; this.seed(); }

  isCatalogue(id: string): boolean { return [...this.catalogue.values()].some((list) => list.some((p) => p.id === id)); }
  forTechnique(list: Pact[]): Pact[] { return list.filter((p) => p.technique === this.technique); }

  private seed(): void {
    const cat = this.catalogue.get(this.technique) ?? [];
    if (!cat.length) return;
    this.retire();
    const have = new Set(this.inscribed.value.map((p) => p.id));
    const add = cat.filter((p) => !have.has(p.id)).map((p) => ({ ...structuredClone(p), inscribed: true, inscribedAt: this.encounters }));
    if (add.length) this.inscribed.value = [...this.inscribed.value, ...add];
    const catalogueIds = new Set(cat.map((p) => p.id));
    if (this.drafts.value.some((d) => catalogueIds.has(d.id))) this.drafts.value = this.drafts.value.filter((d) => !catalogueIds.has(d.id));
    for (const p of cat) {
      if (p.slot === 'passive' || this.claimed.has(p.id)) continue;
      this.claimed.add(p.id);
      if (this.slotOf(p.id)) continue;
      const home = this.binding(p.slot) === undefined ? p.slot : EXTRA_SLOTS.find((s) => this.binding(s) === undefined);
      if (home) this.bind(home, p.id);
    }
    this.persist();
  }

  // A Pact whose shape its Technique no longer has (Friction's Railstep and
  // Absolute Traction) leaves the book, and its key with it.
  private retire(): void {
    const shapes = this.shapes.get(this.technique);
    if (!shapes) return;
    const gone = (p: Pact) => p.technique === this.technique && !shapes.has(p.grant.shape);
    const ids = new Set([...this.inscribed.value, ...this.drafts.value].filter(gone).map((p) => p.id));
    if (!ids.size) return;
    this.inscribed.value = this.inscribed.value.filter((p) => !ids.has(p.id));
    this.drafts.value = this.drafts.value.filter((p) => !ids.has(p.id));
    const row = Object.fromEntries(Object.entries(this.bindings.value[this.technique] ?? {}).filter(([, id]) => !id || !ids.has(id)));
    this.bindings.value = { ...this.bindings.value, [this.technique]: row };
  }

  binding(slot: AbilitySlot): string | null | undefined { return this.bindings.value[this.technique]?.[slot]; }

  bound(slot: AbilitySlot): Pact | null {
    const id = this.binding(slot);
    if (!id) return null;
    const p = this.inscribed.value.find((q) => q.id === id);
    return p && !this.expired(p) ? p : null;
  }

  slotOf(id: string): AbilitySlot | null {
    const row = this.bindings.value[this.technique] ?? {};
    return (Object.keys(row) as AbilitySlot[]).find((s) => row[s] === id) ?? null;
  }

  bind(slot: AbilitySlot, id: string | null): void { this.setSlots({ [slot]: id }); }

  // Moves an inscribed Pact to `slot`. When the Pact is bound and another one
  // holds `slot`, the two trade places; otherwise the one there is unbound.
  place(id: string, slot: AbilitySlot, how: 'replace' | 'swap'): void {
    const from = this.slotOf(id);
    const occupant = this.binding(slot);
    this.setSlots(how === 'swap' && from && occupant ? { [slot]: id, [from]: occupant } : { [slot]: id });
  }

  // One write for any set of slots. A Pact sits on one slot, so binding it
  // empties the slot it left, and each bound Pact learns the slot it now holds.
  private setSlots(changes: Partial<Record<AbilitySlot, string | null>>): void {
    const row: Partial<Record<AbilitySlot, string | null>> = { ...(this.bindings.value[this.technique] ?? {}) };
    const moved = new Set(Object.values(changes).filter((id): id is string => !!id));
    for (const s of Object.keys(row) as AbilitySlot[]) if (!(s in changes) && moved.has(row[s] ?? '')) row[s] = null;
    Object.assign(row, changes);
    this.bindings.value = { ...this.bindings.value, [this.technique]: row };
    const at = new Map((Object.keys(changes) as AbilitySlot[]).filter((s) => changes[s]).map((s) => [changes[s]!, s]));
    if (this.inscribed.value.some((p) => at.has(p.id) && p.slot !== at.get(p.id))) this.inscribed.value = this.inscribed.value.map((p) => (at.has(p.id) ? { ...p, slot: at.get(p.id)! } : p));
    this.persist();
  }

  expired(p: Pact): boolean {
    const s = p.clauses.find((c) => c.kind === 'sunset');
    if (!s || s.kind !== 'sunset' || p.inscribedAt === undefined) return false;
    if ('encounters' in s.term) return this.encounters - p.inscribedAt >= s.term.encounters;
    return false;
  }

  // A sacrifice is paid only while the Pact that names it is in use, so
  // Resolve is judged against the bound Pacts, with `p` standing in for
  // whatever holds its key now (inscribing it would bind it there).
  inEffect(p: Pact): Pact[] {
    const holder = p.slot === 'passive' ? undefined : this.binding(p.slot);
    return this.inscribed.value.filter((q) => q.technique === p.technique && (q.id === p.id || ((q.slot === 'passive' || this.binding(q.slot) === q.id) && q.id !== holder)));
  }
  estimate(p: Pact): ResolveEstimate { return estimateResolve(p, this.inEffect(p), this.telemetry); }
  counted(p: Pact): Map<string, string> { return countedBefore(p, this.inEffect(p)); }

  saveDraft(p: Pact): void {
    this.drafts.value = [...this.drafts.value.filter((d) => d.id !== p.id), p];
    this.persist();
  }

  // A name is only a label: an inscribed Pact's terms never change, but what the player calls it may.
  rename(id: string, name: string): void {
    const n = name.trim().slice(0, 48);
    if (!n) return;
    if (this.inscribed.value.some((p) => p.id === id)) this.inscribed.value = this.inscribed.value.map((p) => (p.id === id ? { ...p, name: n } : p));
    else if (this.drafts.value.some((p) => p.id === id)) this.drafts.value = this.drafts.value.map((p) => (p.id === id ? { ...p, name: n } : p));
    else return;
    this.persist();
  }

  deleteDraft(id: string): void {
    this.drafts.value = this.drafts.value.filter((d) => d.id !== id);
    if (this.preview.value?.id === id) this.preview.value = null;
    this.persist();
  }

  inscribe(p: Pact, shapes: ShapeTable): Validation {
    const v = validatePact(p, shapes);
    if (!v.ok) return v;
    const sealed: Pact = { ...structuredClone(p), inscribed: true, inscribedAt: this.encounters };
    this.inscribed.value = [...this.inscribed.value.filter((q) => q.id !== sealed.id), sealed];
    this.drafts.value = this.drafts.value.filter((d) => d.id !== p.id);
    this.preview.value = null;
    if (sealed.slot !== 'passive') this.bind(sealed.slot, sealed.id);
    this.persist();
    return v;
  }

  endEncounter(): void { this.encounters++; this.persist(); }

  // Telemetry nudges: each is an exponential moving average toward observed play.
  observe(key: Exclude<keyof Telemetry, 'odds'>, value: number, rate = 0.04): void {
    this.telemetry[key] += (value - this.telemetry[key]) * rate;
  }

  resetAll(): void {
    this.inscribed.value = [];
    this.drafts.value = [];
    this.bindings.value = {};
    this.claimed.clear();
    this.preview.value = null;
    this.telemetry = freshTelemetry();
    this.encounters = 0;
    this.seed();
    this.persist();
  }

  // The whole book as one string, and back. The rooftop trial inscribes Pacts
  // that must not outlive it, so it exports the book first and imports it after.
  export(): string { return JSON.stringify(this.saved()); }

  import(raw: string): void {
    try { this.apply(JSON.parse(raw) as Partial<Saved>); } catch { return; }
    this.seed();
    this.persist();
  }

  private saved(): Saved {
    return { inscribed: this.inscribed.value, drafts: this.drafts.value, bindings: this.bindings.value, claimed: [...this.claimed], telemetry: this.telemetry, encounters: this.encounters };
  }

  private persist(): void {
    try { localStorage.setItem(KEY, JSON.stringify(this.saved())); } catch { /* storage unavailable */ }
  }

  private apply(s: Partial<Saved>): void {
    this.inscribed.value = (s.inscribed ?? []).map(upgradePact).filter((p) => validatePact(p).ok);
    this.drafts.value = (s.drafts ?? []).map(upgradePact).filter((p) => validatePact(p).ok);
    this.bindings.value = s.bindings ?? {};
    this.claimed = new Set(s.claimed ?? this.settled());
    this.telemetry = upgradeTelemetry(s.telemetry);
    this.encounters = s.encounters ?? 0;
  }

  private load(): void {
    try {
      const raw = localStorage.getItem(KEY);
      const s = raw ? (JSON.parse(raw) as Partial<Saved>) : this.legacy();
      if (s) this.apply(s);
    } catch { /* corrupt save: start fresh */ }
  }

  // A save from before extra slots has no `claimed` list. An Ability counts as
  // placed when it holds its own slot or the player emptied that slot; one whose
  // slot another Ability took has not had a slot yet, so it moves to a free one.
  private settled(): string[] {
    return this.inscribed.value.filter((p) => { const at = this.bindings.value[p.technique]?.[p.slot]; return at === p.id || at === null; }).map((p) => p.id);
  }

  // A v2 save bound each key to the last Pact inscribed for it.
  private legacy(): Partial<Saved> | null {
    const raw = localStorage.getItem(LEGACY_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Partial<Saved>;
    const bindings: Bindings = {};
    for (const p of s.inscribed ?? []) if (p.slot !== 'passive') bindings[p.technique] = { ...(bindings[p.technique] ?? {}), [p.slot]: p.id };
    return { ...s, bindings };
  }
}
