/**
 * Een treffer in het algemene zoekvenster verwijst naar `/members?search=Jan`.
 * De pagina's keken niet naar die parameter en toonden de volledige lijst.
 */

import { describe, it, expect } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import type { ReactNode } from 'react';
import { useZoektermUitUrl } from '../useZoektermUitUrl';

const open = (adres: string) =>
  renderHook(() => ({ zoek: useZoektermUitUrl(), ga: useNavigate() }), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <MemoryRouter initialEntries={[adres]}>{children}</MemoryRouter>
    ),
  });

describe('useZoektermUitUrl', () => {
  it('begint met de term uit de verwijzing, of leeg', () => {
    expect(open('/members?search=Jan%20de%20Wit').result.current.zoek[0]).toBe('Jan de Wit');
    expect(open('/members').result.current.zoek[0]).toBe('');
  });

  it('volgt een nieuwe verwijzing, ook naar hetzelfde adres na zelf typen', () => {
    const { result } = open('/members?search=Jan');
    act(() => result.current.zoek[1]('iets anders'));
    expect(result.current.zoek[0]).toBe('iets anders');
    act(() => void result.current.ga('/members?search=Jan'));
    expect(result.current.zoek[0]).toBe('Jan');
  });

  it('laat staan wat er getypt is als de URL geen zoekterm heeft', () => {
    const { result } = open('/members');
    act(() => result.current.zoek[1]('fluit'));
    act(() => void result.current.ga('/members?tab=2'));
    expect(result.current.zoek[0]).toBe('fluit');
  });
});
