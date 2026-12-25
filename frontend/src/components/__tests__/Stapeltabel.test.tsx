/** Stapeltabel - de kolomnamen die een telefoon boven de waarden zet. */

import { render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Stapeltabel } from '../Stapeltabel';

const kop = (tekst: string) => screen.getByText(tekst).closest('td')!.getAttribute('data-kop');

function Voorbeeld({ beheer = true }: { beheer?: boolean }) {
  return (
    <Stapeltabel className="table">
      <thead>
        <tr>
          <th></th>
          <th>Naam</th>
          {beheer && <th>Rol</th>}
          <th>Plaats</th>
          <th>
            <span className="sr-only">Acties</span>
          </th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>open</td>
          <td>Bea</td>
          {beheer && <td>Bestuur</td>}
          <td>Breda</td>
          <td>wissen</td>
        </tr>
        <tr>
          <td colSpan={5}>uitleg</td>
        </tr>
      </tbody>
    </Stapeltabel>
  );
}

describe('Stapeltabel', () => {
  it('zet de kolomnaam bij de waarde, maar niet bij de naam van de rij en de knoppen', () => {
    render(<Voorbeeld />);

    expect(kop('Bestuur')).toBe('Rol');
    expect(kop('Breda')).toBe('Plaats');
    expect(kop('Bea')).toBeNull();
    expect(kop('wissen')).toBeNull();
    expect(kop('uitleg')).toBeNull();
  });

  it('herkent een eerste kolom zonder naam als de knop van de rij', () => {
    render(<Voorbeeld />);

    expect(screen.getByText('open')).toHaveAttribute('data-kies');
    expect(screen.getByText('Bea')).not.toHaveAttribute('data-kies');
    expect(screen.getByText('uitleg')).not.toHaveAttribute('data-kies');
  });

  it('houdt de namen goed als een kolom wegvalt', async () => {
    const { rerender } = render(<Voorbeeld />);
    rerender(<Voorbeeld beheer={false} />);

    await waitFor(() => expect(kop('Breda')).toBe('Plaats'));
    expect(kop('wissen')).toBeNull();
  });

  it('geeft ook een rij die er later bij komt een kolomnaam', async () => {
    function Rijen() {
      const [meer, setMeer] = useState(false);
      return (
        <>
          <tr>
            <td>
              <button onClick={() => setMeer(true)}>meer</button>
            </td>
            <td>een</td>
          </tr>
          {meer && (
            <tr>
              <td>nieuw</td>
              <td>twee</td>
            </tr>
          )}
        </>
      );
    }
    render(
      <Stapeltabel>
        <thead>
          <tr>
            <th>Naam</th>
            <th>Aantal</th>
          </tr>
        </thead>
        <tbody>
          <Rijen />
        </tbody>
      </Stapeltabel>,
    );

    await userEvent.setup({ delay: null }).click(screen.getByRole('button', { name: 'meer' }));

    await waitFor(() => expect(kop('twee')).toBe('Aantal'));
  });
});
