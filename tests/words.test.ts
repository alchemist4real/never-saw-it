import { afterEach, expect, it } from 'vitest';
import { foe, setFoe } from '../src/ui/kit/foe';

afterEach(() => setFoe('m'));

it('writes about the opponent who is actually there', () => {
  const lines = ['He nearly has it.', 'HE BOUGHT IT', 'Now. Hit him.', 'In his head, your next punch is', 'There is a hinge on the chest.'];
  expect(lines.map(foe)).toEqual(lines);
  setFoe('f');
  expect(lines.map(foe)).toEqual(['She nearly has it.', 'SHE BOUGHT IT', 'Now. Hit her.', 'In her head, your next punch is', 'There is a hinge on the chest.']);
});
