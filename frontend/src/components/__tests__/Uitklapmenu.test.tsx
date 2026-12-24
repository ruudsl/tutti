/** Een uitklapmenu staat dicht tot je erom vraagt, en gaat vanzelf weer dicht. */

import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Uitklapmenu } from '../Uitklapmenu';

const kies = vi.fn();
const knop = () => screen.getByRole('button', { name: 'Acties' });
const lijst = () => screen.queryByRole('list');

beforeEach(() => {
  kies.mockClear();
  render(
    <>
      <Uitklapmenu label="Acties" knop={<span>…</span>}>
        <li className="uitklapmenu-kop">Kop</li>
        <li>
          <button onClick={kies}>Bewerken</button>
        </li>
      </Uitklapmenu>
      <button>Ernaast</button>
    </>,
  );
});

describe('uitklapmenu', () => {
  it('staat dicht tot je op de knop klikt, en een tweede klik sluit het', async () => {
    expect(lijst()).not.toBeInTheDocument();
    expect(knop()).toHaveAttribute('aria-expanded', 'false');

    await userEvent.click(knop());
    expect(lijst()).toBeInTheDocument();
    expect(knop()).toHaveAttribute('aria-expanded', 'true');
    expect(knop()).toHaveAttribute('aria-controls', lijst()!.id);

    await userEvent.click(knop());
    expect(lijst()).not.toBeInTheDocument();
  });

  it('voert de keuze één keer uit, sluit, en zet de focus terug op de knop', async () => {
    await userEvent.click(knop());
    await userEvent.click(screen.getByRole('button', { name: 'Bewerken' }));

    expect(kies).toHaveBeenCalledTimes(1);
    expect(lijst()).not.toBeInTheDocument();
    expect(knop()).toHaveFocus();
  });

  it('blijft open bij een klik op een kopje', async () => {
    await userEvent.click(knop());
    await userEvent.click(screen.getByText('Kop'));
    expect(lijst()).toBeInTheDocument();
  });

  it('sluit bij een klik ernaast', async () => {
    await userEvent.click(knop());
    await userEvent.click(document.body);
    expect(lijst()).not.toBeInTheDocument();
  });

  it('is met het toetsenbord te bedienen en sluit met Escape', async () => {
    await userEvent.tab();
    await userEvent.keyboard('{Enter}');
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'Bewerken' })).toHaveFocus();

    await userEvent.keyboard('{Escape}');
    expect(lijst()).not.toBeInTheDocument();
    expect(knop()).toHaveFocus();
  });

  it('sluit als de focus het menu verlaat', async () => {
    await userEvent.click(knop());
    await userEvent.tab();
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'Ernaast' })).toHaveFocus();
    expect(lijst()).not.toBeInTheDocument();
  });
});
