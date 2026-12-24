import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Screen } from '../kit/Screen';
import { emWidth } from '../kit/measure';
import { sfx } from '../kit/nav';
import { loadFonts } from '../fonts';
import { develop, halftone, type Picture } from '../paper/halftone';
import { layHeadline, layJoke, type HeadlineLayout, type JokeLine } from '../paper/headline';
import { captionFor, writeStory, type Story } from '../paper/story';
import { STUDIO } from '../../app/brand';
import type { PaperProps } from './types';
import './paper.css';

/** Halftoned at the size it is shown, so the dots stay dots. */
function Photo({ picture, missing }: { picture: Picture | null; missing: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!, box = c.parentElement!;
    if (!picture) return;
    let last = '';
    const print = () => {
      const w = box.clientWidth, h = box.clientHeight, dpr = Math.min(2, devicePixelRatio || 1);
      if (!w || !h || last === `${w}x${h}`) return;
      last = `${w}x${h}`;
      const shot = halftone(picture, w * dpr, h * dpr, { pitch: Math.max(3.4, Math.min(5, w / 130)) * dpr, focusY: missing ? 0.9 : undefined });
      c.width = shot.width; c.height = shot.height;
      c.getContext('2d')!.drawImage(shot, 0, 0);
    };
    print();
    const ro = new ResizeObserver(print);
    ro.observe(box);
    return () => ro.disconnect();
  }, [picture, missing]);
  return <canvas ref={ref} aria-hidden="true" />;
}

function Headline({ text }: { text: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  const [lay, setLay] = useState<HeadlineLayout | null>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    const run = () => {
      const w = el.clientWidth, h = el.closest('.nsi')!.clientHeight;
      if (w) setLay(layHeadline(text, w, Math.min(h * 0.27, w * 0.26), emWidth, 2));
    };
    run();
    const ro = new ResizeObserver(run);
    ro.observe(el);
    let live = true;
    void loadFonts().then(() => live && run());
    return () => { live = false; ro.disconnect(); };
  }, [text]);
  return (
    <h1 ref={ref} className="wood pp-head" aria-label={text} style={lay ? { fontSize: lay.size } : { opacity: 0 }}>
      {(lay?.lines ?? [{ text, stretch: 1 }]).map((l, i) => <span key={i} aria-hidden="true" style={{ transform: `scaleX(${l.stretch})` }}>{l.text}</span>)}
    </h1>
  );
}

const Quote = ({ story }: { story: Story }) => (
  <blockquote className="pp-quote"><p>{'\u201c'}{story.quote.text}{'\u201d'}</p><footer>{story.quote.by}</footer></blockquote>
);

/** The joke as a lockup, with the belief printed by a second plate. */
function Joke({ story }: { story: Story }) {
  const ref = useRef<HTMLDivElement>(null);
  const [lay, setLay] = useState<JokeLine[] | null>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    const run = () => { if (el.clientWidth) setLay(layJoke(story.setup, story.punch, el.clientWidth, emWidth)); };
    run();
    const ro = new ResizeObserver(run);
    ro.observe(el);
    let live = true;
    void loadFonts().then(() => live && run());
    return () => { live = false; ro.disconnect(); };
  }, [story]);
  return (
    <div ref={ref} className="pp-joke">
      <p className="sr">{story.setup.map((l) => l.map((r) => r.t).join('')).join(' ')} {story.punch}</p>
      {lay?.map((l, i) => (
        <p key={i} aria-hidden="true" className="wood" style={{ fontSize: l.size, transform: `scaleX(${l.stretch})` }}>
          {l.runs.map((r, k) => (r.belief ? <b key={k}>{r.t}</b> : r.t))}
        </p>
      ))}
    </div>
  );
}

export default function Paper({ result, onRematch, onNext, onMenu, onShare, siteUrl, opponentTagline, opponentFrame }: PaperProps) {
  const story = useMemo(() => writeStory(result, { she: opponentFrame === 'f' }), [result, opponentFrame]);
  const [shot, setShot] = useState<{ picture: Picture; missing: boolean } | null>(null);
  const [dry, setDry] = useState(false);
  const [printing, setPrinting] = useState(false);
  const page = useRef<HTMLDivElement>(null);
  const image = useRef<Promise<Blob> | null>(null);

  useEffect(() => {
    let live = true;
    void develop(result.photo).then((p) => live && setShot(p));
    sfx(page.current, 'press');
    // The picture people send is made while they read, so the share sheet opens on the first tap.
    const print = () => (image.current ??= import('../paper/render').then((m) => m.renderPaperImage(result, { siteUrl, story })));
    const t = setTimeout(() => { sfx(page.current, 'stamp'); setDry(true); }, 1150), u = setTimeout(() => { void print().catch(() => { image.current = null; }); }, 1600);
    return () => { live = false; clearTimeout(t); clearTimeout(u); };
  }, [result, siteUrl, story]);

  const share = async () => {
    if (printing) return;
    setPrinting(true);
    try {
      image.current ??= import('../paper/render').then((m) => m.renderPaperImage(result, { siteUrl, story }));
      onShare(await image.current, story.share);
    } catch { image.current = null; } finally { setPrinting(false); }
  };

  const lost = result.won === false;
  const next = !lost && onNext;
  return (
    <Screen name="paper" label={`${story.name}. ${story.headline}`} onBack={onMenu} onAny={() => setDry(true)} className={`belief-${story.mind} ${dry ? 'dry' : ''}`}>
      <div className="pp-press scroll" data-scroll tabIndex={0} aria-label="Front page" ref={page}>
        <article className="pp-sheet newsprint onpaper">
          <div className="pp-fold">
          <header className="pp-name">
            <p className="pp-ear">{story.ears[0]}</p>
            <h2>{story.name}</h2>
            <p className="pp-ear">{story.ears[1]}</p>
          </header>
          <p className="pp-date"><span>{story.date}</span><i>Published by {STUDIO}</i><span>{story.edition}</span></p>
          <div className="pp-front">
            <Headline text={story.headline} />
            <figure className="pp-fig">
              <div className="pp-photo"><Photo picture={shot?.picture ?? null} missing={!!shot?.missing} /></div>
              <figcaption className="pp-cap"><span>{shot ? captionFor(result, shot.missing) : ' '}</span><span>{story.who[0]} v. {story.who[1]}</span></figcaption>
            </figure>
            <div className="pp-lead">
              <Joke story={story} />
              <p className="pp-deck">{story.deck}</p>
              <Quote story={story} />
            </div>
          </div>
          </div>
          <div className="pp-body" lang="en">
            <div className="pp-story">
              <div className="pp-cols">{story.paras.map((p, i) => <p key={i}>{p}</p>)}</div>
              <Quote story={story} />
            </div>
            <aside className="pp-side">
              <table className="pp-box">
                <caption className="wood">The figures</caption>
                <thead><tr><td /><th scope="col">{story.who[0]}</th><th scope="col">{story.who[1]}</th></tr></thead>
                <tbody>
                  {story.box.map(([k, a, b]) => <tr key={k}><th scope="row">{k}</th><td>{a}</td><td>{b}</td></tr>)}
                  {story.cards[0].length > 0 && <tr><th scope="row">Judges</th><td>{story.cards[0].join(', ')}</td><td>{story.cards[1].join(', ')}</td></tr>}
                </tbody>
              </table>
              {opponentTagline && <p className="pp-tag">{opponentTagline}</p>}
            </aside>
            <div className="pp-small">
              {story.sides.map((s) => <section key={s.head}><h3>{s.head}</h3><p>{s.body}</p></section>)}
            </div>
            <p className="pp-colophon">{story.name}. {story.motto}. Set, printed and argued over by {STUDIO}.</p>
          </div>
        </article>
      </div>
      <nav className="pp-rail" aria-label="After the fight">
        {next && <button className="act solid" data-primary onClick={next}>Next bout</button>}
        <button className={`act ${next ? '' : 'solid'}`} data-primary={next ? undefined : true} onClick={onRematch}>{lost ? 'Rematch' : next ? 'Again' : 'Rematch'}</button>
        <button className="act pp-share" onClick={() => void share()} aria-busy={printing}>{printing ? 'Printing' : 'Send the page'}</button>
        <button className="lnk" onClick={onMenu}>Menu</button>
      </nav>
    </Screen>
  );
}
