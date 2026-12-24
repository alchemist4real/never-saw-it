import type { FightResult } from '../../contracts';
import { STUDIO } from '../../app/brand';
import { TEXT, WOOD, loadFonts } from '../fonts';
import { drawMark, MARK_H, MARK_W } from '../kit/mark';
import { grainTile, wornTile } from '../kit/ink';
import { develop, halftone } from './halftone';
import { layHeadline, layJoke } from './headline';
import { captionFor, writeStory, type Run, type Story } from './story';

export interface PaperImageOptions {
  /** 'post' is 1080x1350, 'story' is 1080x1920. */
  format?: 'post' | 'story';
  siteUrl?: string;
  story?: Story;
  type?: 'image/png' | 'image/jpeg';
}

const PAPER = '#e9e6df', INK = '#0b0b0c', MIND = ['#ff2b1c', '#1f5bff'] as const;
const W = 1080, M = 46, CW = W - M * 2;

type Ctx = CanvasRenderingContext2D;
const wood = (n: number) => `400 ${n}px ${WOOD}`;
const text = (n: number, s = '') => `${s} ${n}px ${TEXT}`.trim();

/** One line of runs in wood type. */
function woodLine(x: Ctx, runs: Run[], left: number, baseline: number, size: number, stretch: number, colour: string): void {
  x.font = wood(size);
  x.save();
  x.translate(left, baseline); x.scale(stretch, 1);
  let dx = 0;
  for (const r of runs) {
    const t = r.t.toUpperCase();
    // The spot colour is a second plate and lands a hair off.
    x.fillStyle = r.belief ? colour : INK;
    x.fillText(t, dx + (r.belief ? 2 : 0), r.belief ? -1.5 : 0);
    dx += x.measureText(t).width;
  }
  x.restore();
}

function rule(x: Ctx, y: number, h: number, left = M, w = CW): void { x.fillStyle = INK; x.fillRect(left, y, w, h); }

/** Justified text. Returns the y after the last line and whatever did not fit. */
function column(x: Ctx, paras: string[], left: number, top: number, w: number, bottom: number, size: number, lead: number): { y: number; rest: string[] } {
  x.font = text(size); x.fillStyle = INK;
  const space = x.measureText(' ').width;
  let y = top;
  for (let i = 0; i < paras.length; i++) {
    const words = paras[i].split(' ');
    let first = true;
    while (words.length) {
      if (y + lead > bottom) return { y, rest: [words.join(' '), ...paras.slice(i + 1)] };
      const ind = first && i > 0 ? size * 1.1 : 0, line: string[] = [];
      let lw = 0;
      while (words.length) {
        const ww = x.measureText(words[0]).width;
        if (line.length && lw + space + ww > w - ind) break;
        lw += (line.length ? space : 0) + ww; line.push(words.shift()!);
      }
      y += lead;
      const slack = words.length && line.length > 1 ? (w - ind - lw) / (line.length - 1) : 0;
      let cx = left + ind;
      for (const s of line) { x.fillText(s, cx, y); cx += x.measureText(s).width + space + (slack < space * 5 ? slack : 0); }
      first = false;
    }
  }
  return { y, rest: [] };
}

/**
 * The front page as a picture. Order of reading is the design: colour first (a number), then the two lines of
 * the joke, the second twice as loud as the first, then the photograph, then everything a newspaper is made of.
 */
export async function renderPaperImage(result: FightResult, opts: PaperImageOptions = {}): Promise<Blob> {
  const { format = 'post', siteUrl = 'never-saw-it.vercel.app', type = 'image/png' } = opts;
  const tall = format === 'story', H = tall ? 1920 : 1350;
  const [{ picture, missing }] = await Promise.all([develop(result.photo), loadFonts()]);
  const s = opts.story ?? writeStory(result), colour = MIND[s.mind];
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d')!;
  x.fillStyle = PAPER; x.fillRect(0, 0, W, H);
  x.textBaseline = 'alphabetic';

  // Stories lose their top and bottom to the app's own chrome.
  let y = tall ? 96 : 26;

  /* nameplate */
  x.fillStyle = INK; x.textAlign = 'center';
  const ns = tall ? 92 : 68;
  x.font = text(ns, '700');
  y += ns * 0.76;
  x.fillText(s.name, W / 2, y);
  y += tall ? 24 : 18; rule(x, y, 2); y += 26;
  x.font = text(20);
  x.textAlign = 'left'; x.fillText(s.date, M, y);
  x.textAlign = 'right'; x.fillText(s.edition, W - M, y);
  x.textAlign = 'center'; x.font = text(20, 'italic'); x.fillText(`Published by ${STUDIO}`, W / 2 + 22, y);
  x.textAlign = 'left';
  y += 11; rule(x, y, 2); rule(x, y + 5, 1); y += 20;

  /* footer is fixed, the rest shares what is left */
  const footTop = H - (tall ? 210 : 106);

  /* headline */
  x.font = wood(100);
  const em = (t: string) => x.measureText(t).width / 100;
  const head = layHeadline(s.headline, CW, tall ? 290 : 172, em, tall ? 3 : 2);
  for (const l of head.lines) {
    y += head.size * 0.745;
    x.save(); x.translate(M, y); x.scale(l.stretch, 1); x.font = wood(head.size); x.fillStyle = INK; x.fillText(l.text, 0, 0); x.restore();
    y += head.size * (head.leading - 0.745);
  }
  y += 8;

  /* the joke: measured from the bottom up so the photograph takes the slack */
  x.font = wood(100);
  const joke = layJoke(s.setup, s.punch, CW, em), gapJ = 20;
  const jokeH = 22 + joke.reduce((h, l) => h + l.size * 0.735 + gapJ, 0);

  const textH = tall ? 262 : 0;
  const photoH = footTop - y - jokeH - textH - 30;
  await breathe();
  const photoTop = y;
  const shot = halftone(picture, CW, photoH, { pitch: 7, focusY: missing ? 0.9 : undefined });
  x.drawImage(shot, M, y);
  x.strokeStyle = INK; x.lineWidth = 2; x.strokeRect(M, y, CW, photoH);
  y += photoH + 21;
  x.font = text(18, 'italic'); x.fillStyle = INK;
  x.fillText(captionFor(result, missing), M, y);
  x.textAlign = 'right'; x.fillText(`${s.who[0]} v. ${s.who[1]}`, W - M, y); x.textAlign = 'left';
  y += 9;

  y += 13;
  for (const l of joke) { y += l.size * 0.735; woodLine(x, l.runs, M, y, l.size, l.stretch, colour); y += gapJ; }

  if (tall) {
    rule(x, y, 2); y += 6;
    const gap = 26, cw = (CW - gap * 2) / 3, end = footTop - 14;
    const set = (paras: string[]) => column(x, column(x, paras, M, y, cw, end, 21, 26).rest, M + cw + gap, y, cw, end, 21, 26).rest;
    // Cut from the bottom like a sub-editor, a paragraph at a time, so nothing stops in the middle of a sentence.
    let paras = s.paras;
    x.globalAlpha = 0;
    while (paras.length > 1 && set(paras).length) paras = paras.slice(0, -1);
    x.globalAlpha = 1;
    set(paras);
    x.fillRect(M + cw + gap / 2, y + 8, 1, end - y - 8); x.fillRect(M + cw * 2 + gap * 1.5, y + 8, 1, end - y - 8);
    drawBox(x, s, M + (cw + gap) * 2, y + 12, cw);
  }

  /* imprint */
  y = footTop;
  rule(x, y, 6); y += 22;
  const mh = tall ? 84 : 66, mw = (mh * MARK_W) / MARK_H;
  drawMark(x, M, y, mw, INK);
  x.fillStyle = INK; x.font = text(tall ? 27 : 25, 'italic');
  x.fillText('The boxing game where surprise does the damage.', M + mw + 24, y + mh * 0.4);
  x.font = text(tall ? 31 : 29, '700');
  x.fillText(siteUrl.replace(/^https?:\/\//, '').replace(/\/$/, ''), M + mw + 24, y + mh * 0.94);
  // The studio signs in wood type, in its own small letters.
  x.textAlign = 'right'; x.font = wood(tall ? 44 : 40); x.fillText(STUDIO, W - M, y + mh * 0.94); x.textAlign = 'left';

  await breathe();
  wear(x, W, H, photoTop, photoH);
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('The press jammed.'))), type, 0.92));
}

function drawBox(x: Ctx, s: Story, left: number, top: number, w: number): void {
  let y = top;
  x.fillStyle = INK; x.font = wood(34);
  x.fillText('THE FIGURES', left, y + 26); y += 38;
  const right = left + w, midX = right - 74;
  x.textAlign = 'right'; x.font = text(17, 'italic');
  x.fillText(clip(x, s.who[0], 84), midX, y + 16); x.fillText(clip(x, s.who[1], 70), right, y + 16);
  x.textAlign = 'left'; y += 24;
  for (const [k, a, b] of s.box) {
    x.fillRect(left, y, w, 1); y += 29;
    x.font = text(20); x.fillText(k, left, y - 7);
    x.textAlign = 'right'; x.font = text(20, '700'); x.fillText(a.replace(' bits', ''), midX, y - 7); x.fillText(b.replace(' bits', ''), right, y - 7); x.textAlign = 'left';
  }
  x.fillRect(left, y, w, 1);
}
/** The page is still being read while this draws. Give the frame back between the heavy parts. */
const breathe = () => new Promise((r) => setTimeout(r, 16));
const clip = (x: Ctx, t: string, w: number) => { while (t.length > 3 && x.measureText(t).width > w) t = t.slice(0, -1); return t; };

/** Paper over ink: fibres in the sheet, pinholes in the blacks. */
function wear(x: Ctx, w: number, h: number, skipTop: number, skipH: number): void {
  const holes = wornTile(), g = holes.getContext('2d')!;
  // The mask is opaque where ink holds. Invert it into specks of paper.
  g.globalCompositeOperation = 'source-out'; g.fillStyle = PAPER; g.fillRect(0, 0, holes.width, holes.height);
  x.save();
  x.globalAlpha = 0.42; x.fillStyle = x.createPattern(holes, 'repeat')!;
  // The photograph has its own texture already.
  x.fillRect(0, 0, w, skipTop - 1); x.fillRect(0, skipTop + skipH + 1, w, h);
  x.globalAlpha = 1; x.fillStyle = x.createPattern(grainTile(), 'repeat')!; x.fillRect(0, 0, w, h);
  x.restore();
}
