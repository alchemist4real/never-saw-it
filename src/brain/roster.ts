import type { Brain, Look, Opponent } from '../contracts';
import type { Body, MindSpec } from '../sim';
import { Fighter, type Plan, type Temper } from './brain';
import { Archive, Author, Clock, Echo, Fresh, Honest, Ledger, Pads, Raconteur } from './plans';

const body = (o: Partial<Body> = {}): Body => ({ power: 1, speed: 1, chin: 1, tank: 1, southpaw: false, ...o });
const mind = (o: Partial<MindSpec> = {}): MindSpec => ({
  prior: [0.5, 0.5, 0.5, 0.5, 0.5], back1: 1.2, back2: 1, keep: 0.9, learn: 1, learnFeint: 0.5, readAt: 0.5, halfAt: 0.28, ...o,
});
export const temper = (o: Partial<Temper> = {}): Temper => ({
  react: 20, jitter: 3, tempo: [34, 62], evade: 0.3, err: 0.15, guard: 0.3, guess: 0.1, counter: 0.6, counterLag: 8,
  discipline: 0, stubborn: 0.5, reserve: 30, memory: 0.6, recall: 46, ...o,
});
const look = (o: Partial<Look>): Look => ({
  skin: 0.5, mass: 0, height: 0, cut: 0.5, frame: 'm', hair: 'crop', hairTone: 0.08, beard: 0, brow: 0.5, nose: 0.3,
  trunks: { tone: 0.9, trim: 0.1, pattern: 'plain' }, gloveTone: 0.2, bootTone: 0.1, tattoo: 'none', ...o,
});
const make = (t: Partial<Temper>, plan: () => Plan, fuzz = 0.3) => (seed: number): Brain => {
  const f = new Fighter(seed, temper(t), plan());
  f.fuzz = fuzz;
  return f;
};

/** Eight people, eight ways of being wrong about you. */
export const ROSTER: Opponent[] = [
  {
    // Takes everything at face value, feints included.
    spec: {
      id: 'okoro', body: body({ speed: 0.95, chin: 1.04, power: 1.08 }),
      mind: mind({ prior: [1.1, 0.8, 0.7, 0.5, 0.6], back1: 6, back2: 8, keep: 0.92, learn: 0.45, learnFeint: 0.45, readAt: 0.58, halfAt: 0.34 }),
    },
    look: look({ skin: 0.2, mass: 0.25, height: 0.1, cut: 0.35, hair: 'crop', hairTone: 0.05, beard: 1, brow: 0.35, nose: 0.6, trunks: { tone: 0.92, trim: 0.6, pattern: 'plain' }, gloveTone: 0.3, bootTone: 0.85 }),
    name: 'Abel Okoro', nick: 'Honest', from: 'Enugu, Nigeria', record: '9-14-2',
    tagline: 'He has never told a lie. Ask him what is coming.',
    scouting: 'Jab, jab, cross, hook. He shows it to you and then he throws it. Move when he says so.',
    win: 'He believes every word you say. Say jab again. Then do not throw it.',
    lose: 'He is telling you what is coming and you are standing there. Slip the cross.',
    headlineWin: ['HONEST MAN LIED TO', 'OKORO BELIEVED EVERY WORD', 'TRUTH HURTS, OKORO LEARNS'],
    headlineLose: ['HONESTY PAYS', 'WARNED, THEN FLATTENED', 'HE SAID CROSS. IT WAS A CROSS.'],
    makeBrain: make({ react: 23, tempo: [25, 41], evade: 0.29, err: 0.2, guard: 0.3, guess: 0, counter: 0.6, counterLag: 10, stubborn: 1, memory: 0.62 }, () => new Honest()),
  },
  {
    spec: {
      id: 'varas', body: body({ speed: 1.04, power: 0.98 }),
      mind: mind({ prior: [0.9, 0.7, 0.7, 0.5, 0.6], back1: 5, back2: 5, keep: 0.93, learn: 0.4, learnFeint: 0.28, readAt: 0.52, halfAt: 0.29 }),
    },
    look: look({ skin: 0.52, mass: -0.45, height: -0.35, cut: 0.7, frame: 'f', hair: 'braids', hairTone: 0.06, brow: 0.3, nose: 0.15, trunks: { tone: 0.12, trim: 0.9, pattern: 'split' }, gloveTone: 0.85, bootTone: 0.9 }),
    name: 'Ximena Varas', nick: 'The Echo', from: 'Valparaiso, Chile', record: '17-5-1',
    tagline: 'Careful what you teach her.',
    scouting: 'She has no ideas of her own. She has yours, about one second later.',
    win: 'She throws what you throw. So throw something you know how to duck.',
    lose: 'That was your combination she hit you with. Teach her a worse one.',
    headlineWin: ['ECHO GOES QUIET', 'LAST WORD TO CHALLENGER', 'VARAS LOST FOR WORDS'],
    headlineLose: ['BEATEN BY OWN COMBINATION', 'SAID IT FIRST, HEARD IT LAST', 'ORIGINAL FLOORED BY COPY'],
    makeBrain: make({ react: 21, tempo: [26, 44], evade: 0.28, counter: 0.6, stubborn: 0.9, memory: 0.8 }, () => new Echo()),
  },
  {
    // keep 0: one observation wipes the slate. Only repetition is ever read.
    spec: {
      id: 'drury', body: body({ power: 1.1, speed: 0.97, chin: 1.12, tank: 0.95 }),
      mind: mind({ prior: [0.22, 0.22, 0.22, 0.22, 0.22], back1: 60, back2: 60, keep: 0, learn: 1.2, learnFeint: 1.2, readAt: 0.5, halfAt: 0.3 }),
    },
    look: look({ skin: 0.8, mass: 0.85, height: 0.2, cut: 0.1, hair: 'bald', hairTone: 0.6, beard: 2, brow: 0.8, nose: 0.95, trunks: { tone: 0.1, trim: 0.75, pattern: 'band' }, gloveTone: 0.12, bootTone: 0.08, tattoo: 'chest' }),
    name: 'Tam Drury', nick: 'Fresh', from: 'Hull, England', record: '28-19-6',
    tagline: 'He believes whatever he heard last.',
    scouting: 'Everything before your last punch is gone. If something works for him he does it again, so remember what hit you.',
    win: 'Never the same punch twice. He only ever checks for the last one.',
    lose: 'He hit you with that and now it is all he knows. It is coming again.',
    headlineWin: ['DRURY FORGETS TO DUCK', 'WHAT HOOK, ASKS DRURY', 'A NIGHT DRURY WILL NOT REMEMBER'],
    headlineLose: ['NO MEMORY, NO MERCY', 'DRURY WINS, ASKS WHO WAS FIGHTING', 'FORGETS NAME, FINDS CHIN'],
    makeBrain: make({ react: 20, tempo: [28, 50], evade: 0.42, guard: 0.3, counter: 0.75, reserve: 26, memory: 0.55, recall: 42 }, () => new Fresh()),
  },
  {
    spec: {
      id: 'stanca', body: body({ speed: 1.05, tank: 1.3, power: 1.1, chin: 1.25 }),
      mind: mind({ prior: [0.8, 0.7, 0.7, 0.6, 0.6], back1: 4, back2: 3, keep: 0.92, learn: 0.5, learnFeint: 0.3, readAt: 0.48, halfAt: 0.27 }),
    },
    look: look({ skin: 0.72, mass: -0.15, height: 0.3, cut: 0.9, frame: 'f', hair: 'bun', hairTone: 0.12, brow: 0.55, nose: 0.35, trunks: { tone: 0.85, trim: 0.08, pattern: 'side' }, gloveTone: 0.9, bootTone: 0.92 }),
    name: 'Mirela Stanca', nick: 'The Clock', from: 'Cluj, Romania', record: '24-2-3',
    tagline: 'One punch a second, on the second. Until it is not.',
    scouting: 'She fights by the round clock. Watch it, not her hands. She is deaf just before her own beat, and every twelfth one comes early.',
    win: 'You have her tempo. Throw just before the second turns and she walks onto it.',
    lose: 'Stop watching her hands and read the clock. She is punching on the second.',
    headlineWin: ['CLOCK STOPPED', 'STANCA STRIKES NONE', 'TIME, SAYS REFEREE'],
    headlineLose: ['RIGHT ON TIME', 'COUNTED OUT TO THE SECOND', 'LATE BY HALF A BEAT'],
    makeBrain: make({ react: 17, tempo: [30, 50], evade: 0.62, err: 0.08, guard: 0.35, counter: 0.8, counterLag: 6, stubborn: 1, memory: 0.8 }, () => new Clock(), 0.2),
  },
  {
    // Infinite back-off: order does not exist for him. Low thresholds: any favourite is caught.
    spec: {
      id: 'kesti', body: body({ power: 0.98, speed: 1.02, tank: 1.1 }),
      mind: mind({ prior: [0.5, 0.5, 0.5, 0.5, 0.5], back1: 1e6, back2: 1e6, keep: 0.86, learnFeint: 1, readAt: 0.36, halfAt: 0.23 }),
    },
    look: look({ skin: 0.85, mass: -0.6, height: 0.85, cut: 0.55, hair: 'slick', hairTone: 0.7, brow: 0.45, nose: 0.2, trunks: { tone: 0.95, trim: 0.05, pattern: 'check' }, gloveTone: 0.05, bootTone: 0.05 }),
    name: 'Ilmari Kesti', nick: 'The Ledger', from: 'Tampere, Finland', record: '31-3-0',
    tagline: 'Every punch goes in a column. He never reads across.',
    scouting: 'He knows how many of each you have thrown, to the punch. Overspend and he is waiting. He throws whichever one he owes you.',
    win: 'Keep the books level. All five, round and round, and he cannot find you.',
    lose: 'You have a favourite, and he has it written down. Spread them out.',
    headlineWin: ['BOOKS CLOSED ON KESTI', 'DOES NOT ADD UP, SAYS KESTI FROM FLOOR', 'ACCOUNTANT WRITTEN OFF'],
    headlineLose: ['PAID IN FULL', 'CHALLENGER AUDITED', 'KESTI HAD HIS NUMBER'],
    makeBrain: make({ react: 19, tempo: [30, 52], evade: 0.46, err: 0.1, guard: 0.35, counter: 0.85, counterLag: 5, memory: 0.8 }, () => new Ledger()),
  },
  {
    // keep 1: a lie told once is told for the whole night.
    spec: {
      id: 'achterberg', body: body({ power: 1.04, speed: 0.96, chin: 1.08 }),
      mind: mind({ prior: [1.1, 1.1, 1.1, 1.1, 1.1], back1: 8, back2: 10, keep: 1, learn: 0.5, learnFeint: 0.35, readAt: 0.42, halfAt: 0.26 }),
    },
    look: look({ skin: 0.3, mass: 0.75, height: 0.65, cut: 0.4, hair: 'afro', hairTone: 0.55, beard: 2, brow: 0.7, nose: 0.75, trunks: { tone: 0.35, trim: 0.95, pattern: 'band' }, gloveTone: 0.4, bootTone: 0.2 }),
    name: 'Sefton Achterberg', nick: 'The Archive', from: 'Paramaribo, Suriname', record: '46-11-4',
    tagline: 'He is still thinking about something you did in the first round.',
    scouting: 'Nothing you show him is ever thrown away. That includes the lies. He is patient about his own, too.',
    win: 'He is guarding against a jab you retired long ago. Leave it retired.',
    lose: 'He has been paying in since the first bell. That was him collecting.',
    headlineWin: ['BEATEN BY A JAB FROM ROUND ONE', 'ARCHIVE BURNS', 'REMEMBERED EVERYTHING BUT THE LAST ONE'],
    headlineLose: ['IT WAS ON FILE', 'HE REMEMBERED', 'OLD DEBT COLLECTED'],
    makeBrain: make({ react: 18, tempo: [34, 58], evade: 0.48, err: 0.08, guard: 0.4, guess: 0.15, counter: 0.85, counterLag: 6, discipline: 0.3, memory: 0.95, recall: 48 }, () => new Archive(), 0.2),
  },
  {
    // Tiny back2, heavy everything else: numbers mean nothing, one telling of a sequence means everything.
    spec: {
      id: 'marchetti', body: body({ power: 1.06, speed: 1.06, chin: 1.14, tank: 1.15, southpaw: true }),
      mind: mind({ prior: [1.2, 1.2, 1.2, 1.2, 1.2], back1: 8, back2: 0.8, keep: 0.35, learnFeint: 0, readAt: 0.55, halfAt: 0.3 }),
    },
    look: look({ skin: 0.62, mass: 0.1, height: 0.05, cut: 1, frame: 'f', hair: 'mohawk', hairTone: 0.9, brow: 0.75, nose: 0.6, trunks: { tone: 0.06, trim: 0.5, pattern: 'plain' }, gloveTone: 0.06, bootTone: 0.06, tattoo: 'sleeve' }),
    name: 'Odile Marchetti', nick: 'Tell Me Another', from: 'Marseille, France', record: '29-1-0',
    tagline: 'She will not believe a word. She will believe a story.',
    scouting: 'Feints bore her. But show her a sequence once and she thinks she knows how it ends. Her own stories go the same way twice.',
    win: 'Same beginning, new ending. She stops listening after the second punch.',
    lose: 'Twice is the setup. When she tells it a third time, leave before the ending.',
    headlineWin: ['TWIST ENDING FLOORS MARCHETTI', 'SHE THOUGHT SHE KNEW THIS ONE', 'TOLD HER ANOTHER'],
    headlineLose: ['HEARD THAT ONE BEFORE', 'CRITIC PANS CHALLENGER', 'NOT BUYING IT'],
    makeBrain: make({ react: 17, tempo: [34, 58], evade: 0.62, err: 0.05, guard: 0.45, guess: 0.2, counter: 0.92, counterLag: 2, discipline: 0.7, stubborn: 0.9, memory: 0.86, recall: 36 }, () => new Raconteur(), 0.12),
  },
  {
    spec: {
      id: 'vane', body: body({ power: 1.05, speed: 1.06, chin: 1.08, tank: 1.15 }),
      mind: mind({ prior: [0.9, 0.8, 0.75, 0.6, 0.65], back1: 4, back2: 3.5, keep: 0.92, learn: 0.5, learnFeint: 0.3, readAt: 0.45, halfAt: 0.26 }),
    },
    look: look({ skin: 0.4, mass: 0.2, height: 0.45, cut: 0.85, hair: 'flat', hairTone: 0.04, beard: 0, brow: 0.6, nose: 0.05, trunks: { tone: 0.98, trim: 0.98, pattern: 'plain' }, gloveTone: 0.95, bootTone: 0.98 }),
    name: 'Isidore Vane', nick: 'The Author', from: 'New Orleans, USA', record: '41-0-0',
    tagline: 'Everything you know about him, he told you.',
    scouting: 'I have nothing for you. Every pattern on the films is there because he wanted it on the films.',
    win: 'He is writing for somebody who is not here. Keep it up.',
    lose: 'That was not a mistake he made earlier. That was the setup.',
    headlineWin: ['VANE NEVER SAW IT', 'DEATH OF THE AUTHOR', 'LIAR MEETS BETTER LIAR'],
    headlineLose: ['WRITTEN IN ADVANCE', 'THE END, BY I. VANE', 'CHALLENGER BELIEVED THE FIRST DRAFT'],
    makeBrain: make({ react: 14, jitter: 2, tempo: [26, 46], evade: 0.83, err: 0.05, guard: 0.45, guess: 0.25, counter: 0.92, counterLag: 4, discipline: 0.8, stubborn: 0.7, memory: 0.9, recall: 32 }, () => new Author(), 0.12),
  },
];

/** The gym. Learns fast enough to watch it happen, throws a slow jab now and then, and falls for everything. */
export const GYM_PARTNER: Opponent = {
  spec: {
    id: 'quill', body: body({ power: 0.45, speed: 0.72, chin: 0.56 }),
    mind: mind({ prior: [0.55, 0.32, 0.32, 0.26, 0.3], back1: 3, back2: 3, keep: 0.92, learn: 0.9, learnFeint: 0.9, readAt: 0.6, halfAt: 0.4 }),
  },
  look: look({ skin: 0.66, mass: 0.5, height: -0.4, cut: 0.05, hair: 'bald', hairTone: 0.85, beard: 1, brow: 0.6, nose: 1, trunks: { tone: 0.45, trim: 0.45, pattern: 'plain' }, gloveTone: 0.5, bootTone: 0.3 }),
  name: 'Barto Quill', nick: 'Pads', from: 'The back room', record: '3-31-7',
  tagline: 'He has been hit by everyone. He will let you know how it was.',
  scouting: 'He expects the jab. Let him.',
  win: 'He never saw it. That is the whole sport.',
  lose: 'You are losing to Barto. We will not speak of it.',
  headlineWin: ['QUILL DOWN, AS USUAL', 'GYM HEARS THUD', 'NOBODY SAW IT, LEAST OF ALL QUILL'],
  headlineLose: ['QUILL WINS ONE', 'GYM IN SHOCK', 'MISPRINT, SAYS CHALLENGER'],
  makeBrain: make({ react: 30, tempo: [150, 230], evade: 0, guard: 0, guess: 0, counter: 0, memory: 0.1, recall: 90 }, () => new Pads()),
};
