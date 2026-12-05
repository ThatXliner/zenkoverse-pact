import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { hud, type Game } from '../app/game';
import { turnPage } from '../app/curtain';
import { appState } from '../app/state';
import { EYES, EYE_IDS, EYE_SIDE } from '../eyes/registry';
import { eyeUi } from '../eyes/ui';
import { KITS } from '../techniques/techniques';
import type { TechniqueId } from '../techniques/kit';
import { slotWords } from '../pacts/readback';
import { keyLabel } from '../app/keymap';
import { slotDef } from '../pacts/slots';
import { rooftopUi, type RunResult, type OfferStep } from './rooftop';
import { readFor, type Offer } from './offers';
import { WAVE_COUNT, HEAL_BETWEEN, EYE_AFTER } from './waves';
import './rooftop.css';

const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

// The strip stays under the offer sheet, so neither cuts it away nor back.
export function RooftopLayer({ game }: { game: Game }) {
  const st = appState.value;
  const leaving = rooftopUi.leaving.value;
  if (st.kind === 'rooftop') return <><RunStrip />{leaving && <OfferScreen game={game} step={leaving} leaving />}</>;
  if (st.kind === 'paused' && st.resume.kind === 'rooftop') return <><RunStrip /></>;
  if (st.kind === 'rooftop-offer') return <><RunStrip /><OfferScreen game={game} step={rooftopUi.offer.value} /></>;
  if (st.kind === 'rooftop-end') return <EndScreen game={game} />;
  return null;
}

// Arriving from the title, the strip is one of the HUD's edges: it waits for
// the camera to land and comes in after it. A new wave stamps its number.
function RunStrip() {
  const run = rooftopUi.run.value;
  const eye = eyeUi.id.value;
  const waiting = hud.arriving.value;
  if (!run) return null;
  return (
    <div key={waiting ? 'waiting' : 'in'} class={`rt-strip ${waiting ? 'waiting' : ''} ${hud.ending.value ? 'ending' : ''}`} aria-live="polite">
      <span class="kicker">Rooftop · 屋上</span>
      <span class="rt-wave"><b key={run.wave}>{run.wave}</b> / {run.total}</span>
      <span class="rt-title jp">{run.jp} · {run.title}</span>
      <span class="rt-row"><i>{run.left} left</i><i>Score {run.score}</i></span>
      {eye && <span class="rt-eye" style={{ '--c': hex(EYES[eye].color) } as never}>{EYES[eye].jp} {EYES[eye].name}</span>}
    </div>
  );
}

// 1, 2 and 3 pick a card, so a fight does not end with a hunt for the mouse.
function useDigits(count: number, pick: (i: number) => void, on = true) {
  useLayoutEffect(() => {
    if (!on) return;
    const key = (e: KeyboardEvent) => { const n = Number(e.key); if (n >= 1 && n <= count) pick(n - 1); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [count, pick, on]);
}

// A sheet that is `leaving` was just answered: it lifts off over the
// resumed fight and takes no more keys, clicks or focus.
function OfferScreen({ game, step, leaving = false }: { game: Game; step: OfferStep | null; leaving?: boolean }) {
  if (!step) return null;
  if (step.kind === 'eye') return <EyeStep game={game} vault={step.vault} leaving={leaving} />;
  return <PactStep game={game} offers={step.offers} leaving={leaving} />;
}

function Shell({ kicker, title, jp, note, children, foot, leaving }: { kicker: string; title: string; jp: string; note?: string; children: preact.ComponentChildren; foot?: preact.ComponentChildren; leaving: boolean }) {
  return (
    <div class={`rt-wrap ${leaving ? 'leaving' : ''}`} inert={leaving} aria-hidden={leaving || undefined}>
      <div class="rt-sheet" role="dialog" aria-label={title}>
        <header>
          <div class="kicker">{kicker}</div>
          <h2><span class="jp">{jp}</span> {title}</h2>
          {note && <p class="rt-note">{note}</p>}
        </header>
        {children}
        {foot && <footer>{foot}</footer>}
      </div>
    </div>
  );
}

const cleared = () => { const r = rooftopUi.run.value; return r ? r.wave : 0; };

function PactStep({ game, offers, leaving }: { game: Game; offers: Offer[]; leaving: boolean }) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (!leaving) first.current?.focus(); }, [offers, leaving]);
  const pick = (i: number) => game.rooftop.choose(i);
  useDigits(offers.length, pick, !leaving);
  const keyName = (p: Offer['pact']) => slotWords(p.slot);
  const gain = (o: Offer) => o.replaces ? (o.stronger ? `Stronger than ${o.replaces}, which it replaces.` : `Replaces ${o.replaces}.`) : o.pact.slot !== 'passive' && slotDef(o.pact.slot).raw === null ? `Adds to ${keyLabel(o.pact.slot)}.` : 'Fills an empty key.';
  return (
    <Shell
      kicker={`Wave ${cleared()} of ${WAVE_COUNT} cleared · health restored by ${Math.round(HEAL_BETWEEN * 100)}%`}
      title="Choose a Pact" jp="契約" leaving={leaving}
      note="Each one is a sacrifice the universe reads back to you. The one you take is inscribed on its key and is in force when the next wave begins."
      foot={<><span class="rt-hint"><kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> or click to inscribe</span><button class="btn" onClick={() => game.rooftop.skipPact()}>Take none</button></>}
    >
      <div class="rt-cards">
        {offers.map((o, i) => (
          <button key={o.pact.id} ref={i === 0 ? first : undefined} class="rt-offer" data-tags={o.tags.join(',')} data-pact={o.pact.id} data-slot={o.pact.slot} onClick={() => pick(i)}>
            <span class="rt-top"><span class="rt-key">{keyName(o.pact)}</span><kbd>{i + 1}</kbd></span>
            <h3 class="jp">{o.pact.name}</h3>
            <p class="rt-read">{o.text}</p>
            <span class="rt-foot">
              <b class={o.stronger ? 'up' : ''}>{readFor(o.after.read)}</b>
              <i>{gain(o)}</i>
            </span>
          </button>
        ))}
      </div>
    </Shell>
  );
}

function EyeStep({ game, vault, leaving }: { game: Game; vault: TechniqueId; leaving: boolean }) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (!leaving) first.current?.focus(); }, [leaving]);
  const open = EYE_IDS.filter((id) => !EYES[id].locked);
  const carried = eyeUi.id.value;
  useDigits(open.length, (i) => game.rooftop.chooseEye(open[i]!), !leaving);
  const held = KITS[vault];
  return (
    <Shell
      kicker={`Wave ${EYE_AFTER} cleared · an Eye is on offer`} title="Take an Eye" jp="眼" leaving={leaving}
      note={carried
        ? `You carry the ${EYES[carried].name}. Another would take its place in the same socket, and the ${EYES[carried].name} would come out.`
        : `An Eye is a finite physical artifact. Installing one takes the place of your ${EYE_SIDE} eye, for good. You may carry one.`}
      foot={<>
        <span class="rt-hint">{open.map((_, i) => <kbd key={i}>{i + 1}</kbd>)} or click to install</span>
        {carried && <button class="btn" onClick={() => game.rooftop.chooseEye(carried)}>Keep the {EYES[carried].name}</button>}
      </>}
    >
      <div class="rt-cards five">
        {EYE_IDS.map((id) => {
          const e = EYES[id];
          const i = open.indexOf(id);
          const mine = carried === id && (id !== 'vault' || game.combat.eyes.vault === vault);
          return (
            <button key={id} ref={i === 0 ? first : undefined} class={`rt-offer eye ${e.locked ? 'locked' : ''} ${mine ? 'carried' : ''}`} disabled={!!e.locked} style={{ '--c': hex(e.color) } as never} data-eye={id} onClick={() => game.rooftop.chooseEye(id)}>
              <span class="rt-top"><span class="rt-key jp">{e.jp}</span>{!e.locked && <kbd>{i + 1}</kbd>}</span>
              <h3 class="jp">{e.name}</h3>
              <p class="rt-read">{e.text}{id === 'vault' && <> It holds <b style={{ color: hex(held.color) }}>{held.name}</b>.</>}</p>
              <span class="rt-foot">{mine && <b>Yours</b>}<i>{e.rule}</i></span>
            </button>
          );
        })}
      </div>
    </Shell>
  );
}

function EndScreen({ game }: { game: Game }) {
  const r = rooftopUi.result.value;
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => { first.current?.focus(); }, []);
  if (!r) return null;
  const mm = Math.floor(r.seconds / 60), ss = String(r.seconds % 60).padStart(2, '0');
  return (
    <div class="rt-wrap">
      <div class={`rt-sheet end ${r.victory ? 'win' : 'lose'}`} role="dialog" aria-label={r.victory ? 'Victory' : 'Defeat'}>
        <header>
          <div class="kicker">Rooftop trial · {r.victory ? 'complete' : 'ended'}</div>
          <h2><span class="jp big">{r.victory ? '勝利' : '敗北'}</span></h2>
          <p class="rt-note">{r.victory ? 'Five thousand years, and she still bowed.' : 'You went down on the roof. The Pacts you took here stay up here.'}</p>
        </header>
        <Stats r={r} time={`${mm}:${ss}`} />
        <footer>
          <button ref={first} class="btn primary" onClick={() => turnPage(() => game.rooftop.begin())}>Climb again</button>
          <button class="btn" onClick={() => turnPage(() => game.rooftop.leave('street'))}>Back to the street</button>
          <button class="btn" onClick={() => turnPage(() => game.rooftop.leave('title'))}>Title</button>
        </footer>
      </div>
    </div>
  );
}

function Stats({ r, time }: { r: RunResult; time: string }) {
  return (
    <div class="rt-stats">
      <div class="rt-score"><span class="kicker">Score</span><b data-stat="score">{r.score}</b><i data-stat="best">{r.newBest ? 'New best' : `Best ${r.best}`}</i></div>
      <dl>
        <div><dt>Waves cleared</dt><dd data-stat="waves">{r.wavesCleared} / {WAVE_COUNT}</dd></div>
        <div><dt>Wagers won</dt><dd data-stat="wagers-won">{r.wagersWon}</dd></div>
        <div><dt>Wagers lost</dt><dd data-stat="wagers-lost">{r.wagersLost}</dd></div>
        <div><dt>Defeated</dt><dd>{r.kills}</dd></div>
        <div><dt>Time</dt><dd>{time}</dd></div>
        <div><dt>Eye</dt><dd>{r.eye ? EYES[r.eye].name : 'none'}</dd></div>
      </dl>
      <div class="rt-pacts">
        <span class="kicker">Pacts taken · <span data-stat="pacts">{r.pacts.length}</span></span>
        {r.pacts.length === 0 ? <p class="rt-none">None. You fought on your catalogue Pacts alone.</p> : <ul>{r.pacts.map((p, i) => <li key={i} title={p.text}><b class="jp">{p.name}</b></li>)}</ul>}
      </div>
    </div>
  );
}
