// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import Table from './Table.jsx';

const card = (id, rank) => ({ id, rank, suit: 'S', joker: false });
const stateWith = hand => ({
  hand, youId: 'a', currentPlayerId: 'a', hasDrawn: true, canMeldNow: false, roundNumber: 1, lap: 1,
  config: { meldDelayTurn: 4 }, melds: [], drawCount: 50, discardTop: null, closingCard: null,
  players: [{ id: 'a', name: 'A', handCount: 3 }, { id: 'b', name: 'B', handCount: 3 }]
});

it('keeps the chosen order while cards are drawn and discarded', () => {
  const [x, y, z, drawn] = [card('x', 2), card('y', 3), card('z', 4), card('new', 5)];
  const { container, rerender } = render(<Table state={stateWith([x, y, z])} send={vi.fn()} />);
  const buttons = () => [...container.querySelectorAll('.card-btn')];
  const shown = () => buttons().map(b => b.dataset.id);

  fireEvent.dragStart(buttons()[0], { dataTransfer: {} });
  fireEvent.drop(buttons()[1], { dataTransfer: {} });
  expect(shown()).toEqual(['y', 'x', 'z']);

  rerender(<Table state={stateWith([x, y, z, drawn])} send={vi.fn()} />);
  expect(shown()).toEqual(['y', 'x', 'z', 'new']);

  rerender(<Table state={stateWith([y, z, drawn])} send={vi.fn()} />);
  expect(shown()).toEqual(['y', 'z', 'new']);
});
