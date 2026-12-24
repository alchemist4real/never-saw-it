import { useMemo, useRef, useState, type CSSProperties } from 'react';
import type { Opponent } from '../../contracts';
import { rng } from '../kit/ink';
import { Fit } from '../kit/Fit';
import { Screen } from '../kit/Screen';
import { STUDIO } from '../../app/brand';
import type { CardProps, Progress } from './types';
import './card.css';

/** One pass of a loaded brush over a name: nearly straight along the stroke, ragged where the bristles leave the paper. */
function brush(seed: number): string {
  const r = rng(seed), pt = (x: number, y: number) => `${x.toFixed(1)}% ${y.toFixed(1)}%`;
  const top = Array.from({ length: 9 }, (_, i) => pt(3 + i * 11.4, r() * 7));
  const right = Array.from({ length: 13 }, (_, i) => pt(100 - (i % 2 ? r() * 5 + 0.6 : r() * 1.6), 6 + i * 7));
  const bot = Array.from({ length: 9 }, (_, i) => pt(95 - i * 11.4, 100 - r() * 7));
  const left = Array.from({ length: 9 }, (_, i) => pt(i % 2 ? r() * 3.4 : r() * 0.8, 94 - i * 11));
  return `polygon(${[...top, ...right, ...bot, ...left].join(',')})`;
}

const surname = (o: Opponent) => o.name.split(' ').slice(1).join(' ') || o.name;
const first = (o: Opponent) => o.name.split(' ')[0];
const feet = (o: Opponent) => { const i = Math.round((o.look.frame === 'f' ? 67 : 71) + o.look.height * 5); return `${Math.floor(i / 12)} ft ${i % 12}`; };
const pounds = (o: Opponent) => `${Math.round((o.look.frame === 'f' ? 140 : 162) + o.look.mass * 40 + o.look.height * 10)} lb`;

function Tally({ n }: { n: number }) {
  const m = Math.min(n, 10);
  return (
    <svg className="cd-tally" viewBox={`0 0 ${Math.ceil(m / 5) * 40} 24`} height="20" aria-hidden="true">
      {Array.from({ length: m }, (_, i) => {
        const x = Math.floor(i / 5) * 40 + 4 + (i % 5) * 7;
        return i % 5 === 4 ? <path key={i} d={`M${x - 31} 19L${x + 1} 5`} /> : <path key={i} d={`M${x} ${2 + (i % 3)}L${x - 1} ${22 - (i % 2)}`} />;
      })}
    </svg>
  );
}

/** One quantity on a tailor's tape. The middle mark is you. */
function Tape({ label, at, low, high }: { label: string; at: number; low: string; high: string }) {
  const u = Math.min(0.97, Math.max(0.03, at)), word = u < 0.4 ? low : u > 0.6 ? high : 'the same as you';
  return (
    <div className="cd-tape">
      <dt>{label}</dt>
      <dd>
        <span className="sr">{word}</span>
        <svg viewBox="0 0 200 22" preserveAspectRatio="none" aria-hidden="true">
          {Array.from({ length: 41 }, (_, i) => <path key={i} d={`M${i * 5} 22V${i === 20 ? 2 : i % 10 === 0 ? 9 : i % 5 === 0 ? 13 : 17}`} />)}
        </svg>
        <i style={{ left: `${u * 100}%` }} aria-hidden="true" />
      </dd>
    </div>
  );
}

function Tale({ o, i, total, p, onFight, onBack }: { o: Opponent; i: number; total: number; p?: Progress; onFight(): void; onBack(): void }) {
  const b = o.spec.body, k = o.spec.mind.keep, him = o.look.frame === 'f' ? 'her' : 'him';
  const span = (v: number) => 0.5 + (v - 1) * 1.5;
  const past = p?.won ? `You beat ${him}${p.best ? `, ${p.best.replace(/ (\d+)$/, ' in $1')}` : ''}.` : p?.losses ? `You have lost to ${him} ${p.losses === 1 ? 'once' : p.losses === 2 ? 'twice' : `${p.losses} times`}.` : '';
  return (
    <div className="cd-tale" key={o.spec.id}>
      <div className="cd-who">
        <p className="cd-nick">{first(o)} {'\u201c'}{o.nick}{'\u201d'}</p>
        <Fit as="h2" max={190}>{surname(o)}</Fit>
      </div>
      <p className="cd-tag">{o.tagline}</p>
      <div className="cd-facts">
        <dl className="cd-list">
          <div><dt>From</dt><dd>{o.from}</dd></div>
          <div><dt>Record</dt><dd>{o.record}</dd></div>
          <div><dt>Stands</dt><dd>{b.southpaw ? 'Southpaw' : 'Orthodox'}</dd></div>
          <div><dt>Height</dt><dd>{feet(o)}</dd></div>
          <div><dt>Weight</dt><dd>{pounds(o)}</dd></div>
        </dl>
        <dl className="cd-tapes">
          <Tape label="Power" at={span(b.power)} low="less than you" high="more than you" />
          <Tape label="Speed" at={span(b.speed)} low="slower than you" high="faster than you" />
          <Tape label="Chin" at={span(b.chin)} low="softer than yours" high="harder than yours" />
          <Tape label="Memory" at={k < 0.9 ? (0.5 * Math.max(0, k - 0.4)) / 0.5 : 0.5 + (k - 0.9) * 5} low="shorter than yours" high="longer than yours" />
          <p aria-hidden="true">you</p>
        </dl>
      </div>
      <p className="cd-scout"><b>Your corner says</b> {o.scouting}</p>
      <div className="cd-go">
        <button className="act solid cd-fight" onClick={onFight}>Fight</button>
        <span className="cd-past">{past || `Bout ${i + 1} of ${total}`}</span>
        <button className="lnk cd-close" onClick={onBack}>Menu</button>
      </div>
    </div>
  );
}

export default function Card({ roster, progress, onPick, onBack }: CardProps) {
  // You climb the bill: a name can be read once the one below it has been beaten.
  const open = (i: number) => i === 0 || !!progress[roster[i].spec.id]?.won || !!progress[roster[i - 1].spec.id]?.won;
  const nextUp = useMemo(() => { const i = roster.findIndex((o) => !progress[o.spec.id]?.won); return i < 0 ? roster.length - 1 : i; }, [roster, progress]);
  const [sel, setSel] = useState<number | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const i = sel ?? nextUp, o = roster[i];

  const choose = (n: number) => { setSel(n); requestAnimationFrame(() => wrap.current?.querySelector<HTMLElement>('.cd-fight')?.focus({ preventScroll: true })); };
  const champion = roster.length > 0 && roster.every((x) => progress[x.spec.id]?.won);

  return (
    <Screen name="card" label="The card" onBack={onBack}>
      <div className="cd" ref={wrap}>
        <div className="cd-bill newsprint onpaper">
          <header>
            <h1 className="wood">{champion ? 'All eight' : 'Tonight'}</h1>
            <p>{champion ? 'Nobody left to lie to. They would all like another go.' : 'Eight bouts. Start at the bottom, like everybody.'}</p>
          </header>
          <ol reversed>
            {roster.map((_, k) => roster.length - 1 - k).map((n) => {
              const x = roster[n], p = progress[x.spec.id], can = open(n);
              return (
                <li key={x.spec.id} style={{ '--n': n } as CSSProperties} className={`${n === nextUp && !champion ? 'next' : ''} ${can ? '' : 'shut'}`}>
                  <button disabled={!can} data-primary={n === nextUp ? true : undefined} aria-current={n === i ? 'true' : undefined}
                    aria-label={can ? `Bout ${n + 1}, ${x.name}${p?.won ? `, beaten ${p.best ?? ''}` : p?.losses ? `, lost ${p.losses}` : ''}` : `Bout ${n + 1}, name withheld`}
                    onFocus={() => can && setSel(n)} onPointerEnter={(e) => e.pointerType === 'mouse' && can && setSel(n)} onClick={() => choose(n)}>
                    <span className="cd-name wood">{x.name}
                      {!can && <i className="cd-ink" style={{ clipPath: brush(n * 91 + 5) }} />}
                    </span>
                    {can && !p?.won && <span className="cd-sub">{'\u201c'}{x.nick}{'\u201d'}{p?.losses ? <Tally n={p.losses} /> : null}</span>}
                    {p?.won && <span className="cd-stamp wood" style={{ rotate: `${((n * 37) % 11) - 7}deg` }}>{p.best ?? 'Beaten'}</span>}
                    {!can && n === roster.length - 1 && <span className="cd-sub">Main event. Name to follow.</span>}
                  </button>
                </li>
              );
            })}
          </ol>
          <p className="cd-printer">Promoted and printed by {STUDIO}</p>
        </div>
        <div className="cd-side">{o && <Tale o={o} i={i} total={roster.length} p={progress[o.spec.id]} onFight={() => onPick(i)} onBack={onBack} />}</div>
      </div>
    </Screen>
  );
}
