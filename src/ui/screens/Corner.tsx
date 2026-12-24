import { Belief } from '../kit/Belief';
import { Screen } from '../kit/Screen';
import { foe } from '../kit/foe';
import type { CornerProps } from './types';
import './corner.css';

const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

export default function Corner({ round, mySide, cards, insights, aboutHim, belief, picks, picked, waiting, secondsLeft, onPick }: CornerProps) {
  const d = sum(cards[0]) - sum(cards[1]);
  const score = d === 0 ? 'Even on the cards' : d > 0 ? `You are ${d} up` : `You are ${-d} down`;
  return (
    <Screen name="corner" label={`Corner, after round ${round}`} className={`belief-${1 - mySide}`}>
      
      <div className="cn">
        <header className="cn-top">
          <p>End of round {round}. {score}, {cards[0].map((c, i) => `${c}-${cards[1][i]}`).join(', ')}.</p>
          <p className="cn-clock wood" role="timer" aria-label={`${secondsLeft} seconds left`}>{secondsLeft}</p>
        </header>
        <section className="cn-head" aria-label={foe('What he believes')}>
          <h2>{foe('In his head, your next punch is')}</h2>
          <Belief p={belief} />
        </section>
        <section className="cn-talk">
          {insights[0] && <p className="cn-loud">{insights[0]}</p>}
          {insights.slice(1, 2).map((t) => <p key={t}>{t}</p>)}
          {aboutHim.slice(0, 2).map((t) => <p key={t} className="cn-him">{t}</p>)}
        </section>
        <section className="cn-picks" aria-label="One minute, one thing">
          <h2>{waiting ? foe('He is still on his stool.') : picked ? 'Done.' : 'One minute. One thing.'}</h2>
          <ul>
            {picks.map((p, i) => (
              <li key={p.mask}>
                <button className={`act ${picked === p.mask ? 'on' : ''}`} data-primary={i === 0 ? true : undefined} disabled={picked !== 0 && picked !== p.mask}
                  aria-pressed={picked === p.mask} onClick={() => !picked && onPick(p.mask)}>
                  {p.label}<small>{foe(p.line)}</small>
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </Screen>
  );
}
