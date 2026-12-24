import type { FightResult, FightStats } from '../../contracts';
import { other, type Punch, type Side } from '../../sim';
import { rng } from '../kit/ink';

/** A run of text. `belief` runs are printed in the colour of the head they came from. */
export interface Run { t: string; belief?: boolean }
export interface Story {
  name: string;
  motto: string;
  date: string;
  edition: string;
  ears: [string, string];
  headline: string;
  deck: string;
  /** The joke, setup then punchline. Reality is black and white; only what somebody believed has colour. */
  setup: Run[][];
  punch: string;
  /** Whose mind the coloured words came from. */
  mind: Side;
  caption: string;
  paras: string[];
  quote: { text: string; by: string };
  /** [label, me, him] */
  box: [string, string, string][];
  cards: [number[], number[]];
  who: [string, string];
  sides: { head: string; body: string }[];
  /** One line for the share sheet. */
  share: string;
}

const A = ['a jab', 'a cross', 'a hook', 'an uppercut', 'a body shot'];
const N = ['jab', 'cross', 'hook', 'uppercut', 'body shot'];
const PL = ['jabs', 'crosses', 'hooks', 'uppercuts', 'body shots'];
const NUM = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const ORD = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth'];
const num = (n: number) => NUM[n] ?? String(n);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const times = (n: number) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${num(n)} times`);
/** Straight quotes in, typographer's quotes out. */
const curl = (s: string) => s.replace(/(^|[\s(])"/g, '$1\u201c').replace(/"/g, '\u201d').replace(/'/g, '\u2019');

/** "ABEL OKORO" -> "Abel Okoro", and the player who never gave a name gets the one papers used. */
export function printed(name: string): string {
  const n = name.trim();
  if (!n || /^you$/i.test(n)) return 'The Challenger';
  return n === n.toUpperCase() && n.length > 3 ? n.toLowerCase().replace(/(^|[\s'-])\p{L}/gu, (c) => c.toUpperCase()) : n;
}
const surname = (full: string) => (/^the /i.test(full) ? full : full.split(/\s+/).at(-1)!);
/** Mid-sentence form: "the Challenger", "Okoro". */
const mid = (s: string) => s.replace(/^The /, 'the ');

/** "two jabs, then a cross" */
export function sequence(seq: Punch[]): string {
  const g: [Punch, number][] = [];
  for (const p of seq) { const l = g.at(-1); if (l && l[0] === p) l[1]++; else g.push([p, 1]); }
  return g.map(([p, n]) => (n === 1 ? A[p] : `${num(n)} ${PL[p]}`)).join(', then ');
}
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.max(0, Math.round(s)) % 60).padStart(2, '0')}`;
const inWords = (s: number) => (s < 60 ? `${s} seconds into` : 'at the end of');

export function writeStory(r: FightResult, o: { now?: Date; she?: boolean } = {}): Story {
  const now = o.now ?? new Date(), He = o.she ? 'She' : 'He';
  const me = r.mySide, he = other(me), mine = r.stats[me], his = r.stats[he];
  const full: [string, string] = [printed(r.names[me]), printed(r.names[he])];
  const sur: [string, string] = [surname(full[0]), surname(full[1])];
  const seed = mine.thrown * 131 + mine.landed * 17 + his.thrown * 7919 + his.landed * 31 + r.round * 977 + r.time * 13;
  const dice = rng(seed), pick = <T,>(a: readonly T[]): T => a[Math.floor(dice() * a.length)];
  const some = <T,>(a: readonly T[], n: number): T[] => { const b = [...a], o: T[] = []; while (o.length < n && b.length) o.push(b.splice(Math.floor(dice() * b.length), 1)[0]); return o; };

  const W = r.won === false ? 1 : 0, L = 1 - W;
  const w = sur[W], l = sur[L], ws: FightStats = W ? his : mine, ls: FightStats = W ? mine : his;
  const kd = r.kd, stopped = r.method === 'KO' || r.method === 'TKO', draw = r.won === null;
  const rd = ORD[r.round] ?? `${r.round}th`;
  const sum = (c: number[]) => c.reduce((a, b) => a + b, 0);
  const fooled = !!kd && kd.top !== kd.punch;

  /* the joke */
  let setup: Run[][], punch: string, mind: Side = r.won === false ? me : he;
  const loserYou = r.won === false;
  if (kd) {
    const pct = `${Math.round(kd.topP * 100)}%`;
    // Two sentences of the same shape. One is what was believed, the other is what happened.
    setup = [[{ t: loserYou ? 'You were ' : `${He} was ` }, { t: pct, belief: true }, { t: ' sure' }], [{ t: 'it was ' + A[kd.top].split(' ')[0] + ' ' }, { t: N[kd.top], belief: true }, { t: '.' }]];
    punch = fooled ? `It was ${A[kd.punch]}.` : loserYou ? 'You were right.' : `${He} was right.`;
  } else {
    // Nobody fell. The most surprised anybody was all night, as a probability.
    const best = mine.bestBits >= his.bestBits ? 0 : 1, bits = Math.max(mine.bestBits, his.bestBits);
    mind = best === 0 ? he : me;
    if (bits > 0.2) {
      setup = [[{ t: best === 0 ? `${He} gave it a` : 'You gave it a' }], [{ t: `${Math.max(1, Math.round(100 * 2 ** -bits))}%`, belief: true }, { t: ' chance.' }]];
      punch = 'It landed.';
    } else {
      setup = [[{ t: 'Both corners knew' }], [{ t: 'what was coming.' }]];
      punch = 'It came.';
    }
  }

  const headline = (r.headline || (draw ? 'Nobody saw anything' : stopped ? `${l} never saw it` : W ? 'Judges saw it differently' : 'The judges saw it')).replace(/[.]$/, '');

  const mt = [sum(mine.cards), sum(his.cards)];
  const score = `${Math.max(...mt)} to ${Math.min(...mt)}`;
  const deck = draw
    ? `Three rounds, no winner. ${cap(num(mine.thrown + his.thrown))} punches thrown and an argument that will outlive the building.`
    : !stopped
      ? `${w} takes it on the cards, ${score}. ${l} would like to see the cards.`
      : r.method === 'TKO'
        ? `Referee stops it in the ${rd} after the third trip to the floor.`
        : kd && kd.p < 0.12
          ? `${l} counted out ${inWords(r.time)} round ${num(r.round)} by a punch given a ${Math.max(1, Math.round(kd.p * 100))} per cent chance of existing.`
          : `${l} counted out ${inWords(r.time)} round ${num(r.round)}. Doctors describe the feeling as disbelief.`;

  const paras: string[] = [];
  if (draw) {
    paras.push(`${full[0]} and ${mid(full[1])} spent three rounds last night working out what the other was thinking. At the end of it the judges could not say who had been more wrong, and called it even.`);
  } else if (!stopped) {
    paras.push(`${full[W]} beat ${mid(full[L])} over three rounds last night, ${score}, in a fight where nobody went to sleep, ringside or in it.`);
  } else if (kd) {
    paras.push(`${full[W]} ${r.method === 'TKO' ? 'stopped' : 'knocked out'} ${mid(full[L])} at ${clock(r.time)} of the ${rd} round last night with ${A[kd.punch]}${fooled ? ` that ${mid(l)} is still describing as ${A[kd.top]}` : ' that everybody in the building saw coming'}.`);
  } else {
    paras.push(`${full[W]} stopped ${mid(full[L])} at ${clock(r.time)} of the ${rd} round last night. The end was quick and the explanations were not.`);
  }
  if (kd?.setup.length) {
    const s = sequence(kd.setup);
    paras.push(pick([
      `It was built out of ${s}. None of them did much. They were not there to do much.`,
      `First came ${s}. ${cap(mid(l))} read them all correctly, and that was the trouble.`,
      `The sentence went ${s}. The full stop was ${A[kd.punch]}.`,
    ]));
  }
  if (kd && fooled) paras.push(pick([
    `The defence was sound. ${cap(mid(l))} moved early, moved well, and moved out of the way of ${A[kd.top]} that nobody threw.`,
    `${cap(mid(l))} did everything right about ${A[kd.top]}. There was no ${N[kd.top]}.`,
  ]));
  const acc = (s: FightStats) => (s.thrown ? Math.round((100 * s.landed) / s.thrown) : 0);
  paras.push(`${cap(mid(sur[0]))} threw ${num(mine.thrown)} and landed ${num(mine.landed)}, which is ${acc(mine)} in the hundred. ${cap(mid(sur[1]))} threw ${num(his.thrown)} and landed ${num(his.landed)}.`);
  paras.push(ls.read > 0
    ? `${cap(mid(l))} saw ${num(ls.read)} of them coming and made ${mid(w)} pay for ${ls.read === 1 ? 'it' : 'most'}. ${ws.read ? `Going the other way the figure was ${num(ws.read)}.` : 'Going the other way, none.'}`
    : `${cap(mid(l))} did not read a single punch correctly all night, which this paper believes is a record.`);
  if (ws.feints) paras.push(ws.bites
    ? `${cap(mid(w))} pulled ${num(ws.feints)} punch${ws.feints === 1 ? '' : 'es'} halfway. ${cap(mid(l))} went for ${ws.bites === ws.feints ? 'every one' : num(ws.bites)}.`
    : `${cap(mid(w))} feinted ${times(ws.feints)}. ${cap(mid(l))} did not care for any of them.`);
  if (kd) paras.push(`Our man with the slide rule puts the last punch at ${kd.bits.toFixed(1)} bits of surprise. ${kd.bits > 3.2 ? 'A chin is good for about three.' : 'It does not sound like much until it is your chin.'}`);

  const quote = draw
    ? pick([{ text: `I thought he thought I thought it was the jab.`, by: 'Both corners' }, { text: 'Do it again.', by: 'Nobody in either corner' }])
    : pick(stopped ? [
        { text: 'I had it worked out.', by: `${l}, from the floor` },
        { text: 'I would do the same thing again. I believe that is the problem.', by: l },
        { text: fooled ? `Who throws ${A[kd!.punch]} there?` : 'I knew. My legs did not.', by: `${l}, to the ceiling` },
      ] : [
        { text: 'You could hear the thinking. That helped.', by: w },
        { text: 'Those judges want glasses.', by: `${l}, who wants a rematch` },
      ]);

  const box: Story['box'] = [
    ['Thrown', String(mine.thrown), String(his.thrown)],
    ['Landed', String(mine.landed), String(his.landed)],
    ['Saw coming', String(mine.read), String(his.read)],
    ['Feints', String(mine.feints), String(his.feints)],
    ['Bought', String(his.bites), String(mine.bites)],
    ['Best surprise', `${mine.bestBits.toFixed(1)} bits`, `${his.bestBits.toFixed(1)} bits`],
  ];

  const sides = some([
    { head: 'Correction', body: kd && fooled ? `Up to the last second of last night's fight, ${mid(l)} reported ${A[kd.top]}. ${cap(mid(l))} regrets the error.` : 'Yesterday this page said the jab was coming. The jab did not come. We regret the error.' },
    { head: 'Lost', body: 'One mouthpiece, upper, near the blue corner. Sentimental value. Teeth optional.' },
    { head: 'For sale', body: 'Crystal ball. Reads jabs only. Owner has no further use for it.' },
    { head: 'Situation vacant', body: 'Sparring partner. Must be unpredictable. Apply at nine, or not at nine.' },
    { head: 'Chess', body: 'White to move. Black already has an idea what White is thinking.' },
    { head: 'Science', body: 'Professor finds the knee knows about it before the brain does. Declines to say how he found out.' },
    { head: 'Tonight', body: 'Rain, or possibly not. The forecaster was sure last time as well.' },
    { head: 'Letters', body: 'Sir, I was seated in the third row and I did not see it either. Yours, etc.' },
    { head: 'Dining', body: 'The Neutral Corner. Soup, soft bread, straws. Quiet room for the recently beaten.' },
  ], 5);

  const t = new Date(now); t.setDate(t.getDate() + 1);
  const date = t.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const share = kd && fooled
    ? `${loserYou ? 'I was' : `${He} was`} ${Math.round(kd.topP * 100)}% sure it was ${A[kd.top]}. It was ${A[kd.punch]}.`
    : draw ? 'Three rounds, no winner, no idea.' : stopped ? (loserYou ? 'I saw it coming. It came.' : `${He} saw it coming. It came anyway.`) : loserYou ? 'The judges saw it differently.' : 'Won it on the cards.';

  return {
    name: 'The Morning Canvas', motto: 'What hit you, and why you thought it would not', date,
    edition: draw ? 'Undecided Edition' : 'Late Fight Edition',
    ears: [
      pick(['Weather: fog in one corner, lifting by Thursday.', 'Weather: dark at first, then ceiling lights.', 'Weather: stars, visible from one corner only.']),
      pick(['Two cents. More if you guess the punch.', 'Two cents. No refunds on predictions.', 'Two cents. Three if you saw it coming.']),
    ],
    headline: curl(headline), deck: curl(deck), setup, punch: curl(punch), mind,
    caption: '', paras: paras.map(curl), quote: { text: curl(quote.text), by: curl(quote.by) }, box, cards: [mine.cards, his.cards], who: [sur[0].replace(/^the /i, ''), sur[1].replace(/^the /i, '')],
    sides: sides.map((s) => ({ head: s.head, body: curl(s.body) })), share,
  };
}

/** Under the photograph. Depends on whether there is one. */
export const captionFor = (r: FightResult, missing: boolean): string => {
  const l = surname(printed(r.names[r.won === false ? r.mySide : other(r.mySide)]));
  if (missing) return r.kd ? 'The ring, moments after. Our photographer blinked as well.' : 'The ring. Nobody lay down in it, so nobody took a picture.';
  if (r.won === null) return 'Two people who agree on nothing.';
  if (!r.kd) return `${l}, moments before finding out what the judges thought.`;
  return r.kd.top === r.kd.punch ? `${l}, who was right about everything.` : `${l}, still waiting for the other one.`;
};
