import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '../lib/queryClient';
import { getMusicTitles, getTitelkeuze } from '../api';

interface MusicTitlesFilters {
  search?: string;
  listId?: string;
  genreId?: string;
}

/**
 * Hook to fetch music titles with optional filters
 */
export function useMusicTitles(filters?: MusicTitlesFilters) {
  return useQuery({
    queryKey: queryKeys.musicTitles(filters as Record<string, string>),
    queryFn: () => getMusicTitles(filters),
  });
}

/** De titels voor een keuzelijst: voor elke rol, zonder de beheergegevens. */
export function useTitelkeuze(search?: string, opties?: { enabled?: boolean }) {
  return useQuery({
    queryKey: ['titelkeuze', search ?? ''],
    queryFn: () => getTitelkeuze(search),
    enabled: opties?.enabled,
    staleTime: 5 * 60 * 1000,
  });
}
