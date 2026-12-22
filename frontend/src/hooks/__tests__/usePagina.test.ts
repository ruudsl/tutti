import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { usePagina } from '../usePagina';

describe('usePagina', () => {
  it('springt terug naar de eerste pagina zodra de filters wijzigen', () => {
    const { result, rerender } = renderHook(({ filters }) => usePagina(filters), { initialProps: { filters: 'a' } });
    act(() => result.current[1](4));
    expect(result.current[0]).toBe(4);
    rerender({ filters: 'b' });
    expect(result.current[0]).toBe(1);
    act(() => result.current[1](2));
    expect(result.current[0]).toBe(2);
  });
});
