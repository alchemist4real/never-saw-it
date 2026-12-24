import { Screen } from '../kit/Screen';
import type { LoadingProps } from './types';
import './loading.css';

/** Two lids and two words. It has blinked and changed before you noticed, which is the whole game. */
export default function Loading({ line }: LoadingProps) {
  return (
    <Screen name="loading" label={line ?? 'Loading'}>
      <div className="ld" role="status">
        <span className="sr">{line ?? 'Loading'}</span>
        <p className="wood ld-a" aria-hidden="true">Don{'\u2019'}t</p>
        <p className="wood ld-b" aria-hidden="true">Blink</p>
        <i className="ld-lid" /><i className="ld-lid low" />
      </div>
      {line && <p className="ld-line" aria-hidden="true">{line}</p>}
    </Screen>
  );
}
