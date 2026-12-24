import { JAB, OPEN, PUNCHES, believe, log2, other, topOf, type Mind, type Punch, type Side, type SimState } from '../sim';

/** Pronouns of the opponent. Look.frame fits; 'n' for somebody you have never met. */
export type Who = 'm' | 'f' | 'n';
const HE = { m: 'he', f: 'she', n: 'they' }, HIS = { m: 'his', f: 'her', n: 'their' };
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** you / they ___ ... he / she ___ */
const DO = ['jab', 'throw the cross', 'hook', 'throw the uppercut', 'go to the body'];
const DOES = ['jabs', 'throws the cross', 'hooks', 'throws the uppercut', 'goes to the body'];
const THE = ['the jab', 'the cross', 'the hook', 'the uppercut', 'the body shot'];
const BARE = ['jab', 'cross', 'hook', 'uppercut', 'body shot'];
const TWO = ['two jabs', 'two crosses', 'two hooks', 'two uppercuts', 'two body shots'];

interface Finding { a: number; b: number; x: Punch; p: number; score: number }

/** What this mind is sure of, strongest first. Only contexts it has actually seen. */
function findings(m: Mind): Finding[] {
  const out: Finding[] = [], buf = [0, 0, 0, 0, 0], seen = Math.max(0.3, m.spec.learn);
  for (let a = 0; a <= OPEN; a++) for (let b = 0; b <= OPEN; b++) {
    if (b === OPEN && a !== OPEN) continue;
    let n = 0;
    for (let i = 0; i < 5; i++) n += m.c2[(a * 6 + b) * 5 + i];
    if (n < seen * 0.9) continue;
    believe(m, a, b, buf);
    const x = topOf(buf);
    if (buf[x] >= m.spec.halfAt + 0.06) out.push({ a, b, x, p: buf[x], score: buf[x] * (0.6 + 0.4 * Math.min(1, n / (3 * seen))) });
  }
  return out.sort((u, v) => v.score - u.score);
}

/** The punch it is least ready for, wherever it stands. */
function blindspot(m: Mind): { x: Punch; bits: number } {
  const open = believe(m, OPEN, OPEN), jab = believe(m, OPEN, JAB);
  let x: Punch = JAB, best = 9;
  for (const i of PUNCHES) { const p = Math.max(open[i], jab[i]); if (p < best) { best = p; x = i; } }
  return { x, bits: -log2(best) };
}

const after = (a: number, b: number) => (a === OPEN ? `after ${THE[b]}` : a === b ? `after ${TWO[a]}` : `after ${BARE[a]}, ${BARE[b]}`);
const sure = (p: number) => (p >= 0.7 ? 'certain' : p >= 0.5 ? 'fairly sure' : null);

/** `subject` is whoever holds the belief, `target` whoever it is about. */
function lines(m: Mind, belief: (p: number) => string, target: string, verbs: string[], blind: (x: Punch) => string, whatever: (x: Punch) => string): string[] {
  const f = findings(m), out: string[] = [];
  const opens = `${target} open${verbs === DOES ? 's' : ''} with`;
  const same = f.length >= 3 && f.every((q) => q.x === f[0].x);
  if (f.length) {
    // One idea everywhere is one line, not three.
    if (same || m.spec.back1 >= 40) out.push(whatever(f[0].x));
    else {
      const used = new Set<Punch>();
      for (const q of f) {
        if (used.has(q.x) || used.size === 2) continue;
        used.add(q.x);
        out.push(`${belief(q.p)} ${q.a === OPEN && q.b === OPEN ? `${opens} ${THE[q.x]}` : `${target} ${verbs[q.x]} ${after(q.a, q.b)}`}.`);
      }
    }
  }
  const s = blindspot(m);
  if (s.bits >= 3.1 && f.length) out.splice(1, 0, blind(s.x));
  return out.slice(0, 3);
}

/** What his mind holds about you, from the tables themselves. Best first, three at most. */
export function insight(s: SimState, me: Side, who: Who = 'm'): string[] {
  const m = s.f[other(me)].mind, he = HE[who], is = who === 'n' ? 'are' : 'is', has = who === 'n' ? 'have' : 'has', s3 = who === 'n' ? '' : 's';
  const out = lines(
    m, (p) => { const c = sure(p); return c ? `${cap(he)} ${is} ${c}` : `${cap(he)} suspect${s3}`; }, 'you', DO,
    (x) => `${cap(he)} ${has} no idea about your ${BARE[x]}.`, (x) => `${cap(he)} expect${s3} ${THE[x]}, whatever came before it.`,
  );
  return out.length ? out : [`${cap(he)} ${has} nothing on you yet. Show ${who === 'm' ? 'him' : who === 'f' ? 'her' : 'them'} something.`];
}

/** What your own reflexes hold about him. True or planted, they cannot tell. */
export function insightAboutHim(s: SimState, me: Side, who: Who = 'm'): string[] {
  const m = s.f[me].mind, he = HE[who];
  const out = lines(
    m, (p) => { const c = sure(p); return c ? `Your body is ${c}` : 'Your body suspects'; }, he, who === 'n' ? DO : DOES,
    (x) => `Your body has no answer for ${HIS[who]} ${BARE[x]}.`, (x) => `Your body expects ${THE[x]}, whatever came before it.`,
  );
  return out.length ? out : [`Your body has not made its mind up about ${who === 'm' ? 'him' : who === 'f' ? 'her' : 'them'}.`];
}
