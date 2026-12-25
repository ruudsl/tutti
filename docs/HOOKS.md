# Custom React Hooks

This document describes all custom React hooks available in the Harmonie Muziek application. Hooks are located in `frontend/src/hooks/`.

## Table of Contents

- [Data Fetching Hooks](#data-fetching-hooks)
- [UI State Hooks](#ui-state-hooks)
- [Form Hooks](#form-hooks)
- [Mobile/PWA Hooks](#mobilepwa-hooks)
- [Offline Support Hooks](#offline-support-hooks)
- [Navigation Hooks](#navigation-hooks)
- [Utility Hooks](#utility-hooks)

---

## Data Fetching Hooks

These hooks wrap React Query for data fetching and mutations. Unless noted otherwise a fetching hook returns the React Query result (`data`, `isLoading`, `error`, ...) and a mutation is its own hook, called with `mutate` or `mutateAsync`.

### useUsers

Manage user data with CRUD operations.

```typescript
import {
  useUsers,
  useUsersPaginated,
  useUsersInfinite,
  useCreateUser,
  useUpdateUser,
  useDeleteUser,
} from '../hooks/useUsers';

// Fetch users (filters: page, pageSize, search, role, orchestraId)
const { data: users, isLoading } = useUsers({ role: 'member' });

// Paginated users
const { data } = useUsersPaginated({ page: 1, pageSize: 25 });

// Infinite scroll
const { data, fetchNextPage, hasNextPage } = useUsersInfinite();

// Mutations
const createUser = useCreateUser();
const updateUser = useUpdateUser();
const deleteUser = useDeleteUser();
```

### useConcerts

Concert management with program, media, and attendance.

```typescript
import { useConcerts, useConcert, useCreateConcert } from '../hooks/useConcerts';

// List concerts with filters
const { data: concerts } = useConcerts({ year: '2024', concertType: 'concert' });

// Single concert details
const { data: concert } = useConcert(concertId);

// Concert program management
const addItem = useAddConcertProgramItem();
const reorder = useReorderConcertProgram();

// Attendance tracking
const addAttendance = useAddConcertAttendanceBulk();
```

### useMusicPieces

Music library management (the individual parts).

```typescript
import { useMusicPieces, useMusicPiecesPaginated, useUpdateMusicPiece } from '../hooks/useMusicPieces';

const { data: pieces } = useMusicPieces({ search: 'Mozart' }); // also: instrumentId, listId
```

Also exported: `useDeleteMusicPiece`, `useDeleteMusicPiecesBulk`, `useBulkUpdatePieces` and `useRefreshInstrumentLinks`.

### useMusicTitles

Music titles (a title groups its parts).

```typescript
import { useMusicTitles, useTitelkeuze } from '../hooks/useMusicTitles';

const { data: titles } = useMusicTitles({ search, listId, genreId });

// Titles for a selection list
const { data: options } = useTitelkeuze(search, { enabled: isOpen });
```

### useMusicLists

Manage music lists (setlists, practice lists).

```typescript
import { useMusicLists, useMusicList, useCreateMusicList } from '../hooks/useMusicLists';

const { data: lists } = useMusicLists(orchestraId);
const { data: list } = useMusicList(listId);
```

Also exported: `useMyMusicLists`, `useUpdateMusicList`, `useDeleteMusicList`, `useToggleMusicListActive`, and `useAddPieceToList`, `useRemovePieceFromList`, `useAddTitleToList`, `useRemoveTitleFromList`.

### useOrchestras

Orchestra management.

```typescript
import { useOrchestras, useCreateOrchestra, useUpdateOrchestra, useDeleteOrchestra } from '../hooks/useOrchestras';

const { data: orchestras } = useOrchestras();
```

### useInstruments

Instrument reference data.

```typescript
import { useInstruments } from '../hooks/useInstruments';

const { data: instruments } = useInstruments();

// Including the default instruments the association has hidden (admin screen)
const { data: all } = useInstruments(true);
```

### useGenres

Music genre management.

```typescript
import { useGenres } from '../hooks/useGenres';

const { data: genres } = useGenres();

// Including the default genres the association has hidden (admin screen)
const { data: all } = useGenres(true);
```

### useFavorites

User's favorite music pieces.

```typescript
import { useFavorites, useFavoriteStatus } from '../hooks/useFavorites';

const { favorites, toggleFavorite, isFavorite, isToggling } = useFavorites();
const { isFavorite: isFav } = useFavoriteStatus(musicTitleId);

// Toggle a favorite
await toggleFavorite(musicTitleId, isFavorite(musicTitleId));
```

### useNotifications

User notifications. The list is refetched every 60 seconds, the unread count every 30 seconds.

```typescript
import {
  useNotifications,
  useUnreadNotificationCount,
  useMarkNotificationRead,
  useMarkAllNotificationsRead,
} from '../hooks/useNotifications';

const { data: notifications } = useNotifications({ unreadOnly: true, limit: 20 }); // also: type
const { data: unread } = useUnreadNotificationCount();
const markRead = useMarkNotificationRead();
const markAllRead = useMarkAllNotificationsRead();
```

Preferences and push: `useNotificationPreferences`, `useUpdateNotificationPreferences`, `useVapidPublicKey`, `useRegisterPushSubscription`, `useUnregisterPushSubscription`.

### useTickets

Ticket sales and management. The file has no hook called `useTickets`; it exports one hook per task.

```typescript
import { useConcertTickets, useMyTickets, useTicketStats } from '../hooks/useTickets';

const { data: tickets } = useConcertTickets(concertId);
const { data: myTickets } = useMyTickets();
const { data: stats } = useTicketStats(concertId);
```

### useEquipment

Equipment inventory management.

```typescript
import { useEquipment, useEquipmentTypes } from '../hooks/useEquipment';

const { data: equipment } = useEquipment({ categoryId, loanable: true }); // also: type, status
const { data: types } = useEquipmentTypes();
```

### useUniforms

Uniform inventory and assignments. The file has no hook called `useUniforms`.

```typescript
import { useUniformItems, useUniformSets, useAssignUniformItem } from '../hooks/useUniforms';

const { data: items } = useUniformItems({ search, status, itemType, size });
const { data: sets } = useUniformSets();
```

### useEvents

Event calendar, including schedule, transport, meeting points, packing lists, attendance, weather and locations of an event.

```typescript
import { useEvents, useEvent } from '../hooks/useEvents';

const { data: events } = useEvents({ from: startDate, to: endDate });
const { data: event } = useEvent(eventId);
```

### useRehearsalForm

Local state of the rehearsal form, the default rehearsal day form and the generate dialog. It does not validate or save.

```typescript
import { useRehearsalForm, useRehearsalPieces } from '../hooks/useRehearsalForm';

const { showForm, editingId, form, openNewForm, openEditForm, closeForm, updateForm } = useRehearsalForm();
const { pieces, startEditingPieces, stopEditingPieces, addPiece, removePiece, updatePiece } = useRehearsalPieces();
```

### useAudioRecordings

Audio recording management for practice.

```typescript
import { useAudioRecordings, useCreateRecording, useDeleteRecording } from '../hooks/useAudioRecordings';

const { data: recordings } = useAudioRecordings({ rehearsalId }); // also: orchestraId, musicTitleId, onlyPublic
const createRecording = useCreateRecording();
```

### usePractice

Practice session tracking. The file has no hook called `usePractice`.

```typescript
import { usePracticeLogs, usePracticeStats, useLogPractice } from '../hooks/usePractice';

const { logs } = usePracticeLogs(musicTitleId);
const { stats } = usePracticeStats();
const logPractice = useLogPractice();

logPractice.mutate({ musicTitleId, durationMinutes: 30, notes });
```

### usePracticeSchedules

Practice schedule management, with milestones and progress per section.

```typescript
import { usePracticeSchedules, useCreatePracticeSchedule, useAddMilestone } from '../hooks/usePracticeSchedules';

const { data: schedules } = usePracticeSchedules({ orchestraId, upcoming: true }); // also: musicTitleId
const createSchedule = useCreatePracticeSchedule();
```

### useInstrumentAssets

Instrument asset tracking: valuations, repairs, loans, documents and insurance.

```typescript
import { useInstrumentAssets, useInstrumentAsset } from '../hooks/useInstrumentAssets';

const { data: assets } = useInstrumentAssets(filters);
const { data: asset } = useInstrumentAsset(assetId);
```

### useExternalMusicians

Guest/external musician management.

```typescript
import { useExternalMusicians } from '../hooks/useExternalMusicians';

const { data: externals } = useExternalMusicians(filters);
```

### useReplacementRequests

Replacement/substitute requests.

```typescript
import {
  useReplacementRequests,
  useCreateReplacementRequest,
  useInviteMusician,
} from '../hooks/useReplacementRequests';

const { data: requests } = useReplacementRequests(filters);
const createRequest = useCreateReplacementRequest();
const invite = useInviteMusician(); // invite.mutate({ requestId, data })
```

Also exported: `useReplacementSuggestions(eventId, eventType)`, `useUpdateReplacementRequest`, `useCancelReplacementRequest` and `useUpdateAssignment`.

### useStageLayouts

Stage layout management.

```typescript
import {
  useStageLayouts,
  useCreateStageLayout,
  useConcertStage,
  usePrintableSeatCards,
} from '../hooks/useStageLayouts';

const { data: layouts } = useStageLayouts(); // useStageLayouts(true) includes templates
const createLayout = useCreateStageLayout();

// The layout of one concert, and the seat cards that belong to it
const { data: stage } = useConcertStage(concertId);
const { data: cards } = usePrintableSeatCards(concertId);
```

### useSeasons

Season planning.

```typescript
import { useSeasons, useSeason, useSeasonTemplates } from '../hooks/useSeasons';

const { data: seasons } = useSeasons(status);
const { data: season } = useSeason(seasonId);
```

### useHolidays

Holiday calendar.

```typescript
import { useHolidays, useUpcomingHolidays, useCheckHolidayDate } from '../hooks/useHolidays';

const { data: holidays } = useHolidays({ year }); // or: startDate, endDate
```

### useAttendanceAnalytics

Attendance statistics and reporting. The file has no hook called `useAttendanceAnalytics`; there is one hook per report.

```typescript
import { useAttendanceOverview, useAttendanceTrends, useAttendanceByMember } from '../hooks/useAttendanceAnalytics';

const { data: overview } = useAttendanceOverview(orchestraId);
const { data: trends } = useAttendanceTrends(12, orchestraId); // months
const { data: members } = useAttendanceByMember({ limit: 20, sortBy: 'rate_asc', orchestraId });
```

Also exported: `useAttendanceBySection`, `useAtRiskMembers`, `useAttendancePredictions`, `useAttendanceByDayOfWeek` and `useAttendanceLeaderboard`.

### useVocabulary

The standard vocabularies for instruments and genres, and the metadata of a title that uses them. The file has no hook called `useVocabulary`.

```typescript
import { useInstrumentSearch, useGenreTree, useTitleMetadata, useUpdateTitleMetadata } from '../hooks/useVocabulary';

const { data: matches } = useInstrumentSearch(query);
const { data: metadata } = useTitleMetadata(titleId);
```

This file also exports a `useInstruments` and a `useGenres`. Those return vocabulary concepts, not the association's own lists from `useInstruments.ts` and `useGenres.ts`; mind the import path.

### useDashboardWidgets

Dashboard widget configuration.

```typescript
import { useDashboardWidgets } from '../hooks/useDashboardWidgets';

const { widgets, allWidgets, isEditMode, setIsEditMode, toggleWidget, reorderWidgets, setWidgetSize, resetToDefaults } =
  useDashboardWidgets();
```

### useSectionChat

Section-specific chat, over the REST API. The file has no hook called `useSectionChat`.

```typescript
import { useChatChannels, useChatMessages, useSendMessage } from '../hooks/useSectionChat';

const { data: channels } = useChatChannels(orchestraId);
const { data: messages } = useChatMessages(channelId, { limit: 50 });
const sendMessage = useSendMessage();
```

Also exported: `usePinnedMessages`, `useEditMessage`, `useDeleteMessage`, `usePinMessage` and `useEnsureChatChannels`.

### useMultiAssociation

Multi-association support: switching, invitations, partnerships, members and super admin tasks. The file has no hook called `useMultiAssociation`.

```typescript
import { useMyAssociations, useSwitchAssociation, useIsSuperAdmin } from '../hooks/useMultiAssociation';

const { data: associations } = useMyAssociations();
const switchAssociation = useSwitchAssociation();

switchAssociation.mutate(associationId);
```

### useSpondIntegration

Local state of the Spond setup dialog. It does not call the server.

```typescript
import { useSpondIntegration } from '../hooks/useSpondIntegration';

const { showSetup, openSetup, closeSetup, credentials, updateCredentials, groups, setGroups, isSyncing } =
  useSpondIntegration();
```

### useMusicSharing

Sharing sheet music with other associations: partners and link codes, the shared catalogue, requests for a part and calls for music.

```typescript
import { usePartners, useCatalogus, useVraagPartijAan, useOproepen } from '../hooks/useMusicSharing';

const { data: partners } = usePartners();
const { data: results } = useCatalogus(searchTerm);
```

### useSettings

The association settings (name, logo, theme). Use this hook instead of a separate `useQuery` on the same key; `useVerversSettings()` returns a function that refreshes them after a change.

```typescript
import { useSettings, useVerversSettings } from '../hooks/useSettings';

const { data: settings } = useSettings();
const refresh = useVerversSettings();
```

---

## UI State Hooks

### useDarkMode

Dark mode preference with system detection.

```typescript
import { useDarkMode } from '../hooks/useDarkMode';

const { isDark, mode, toggleDarkMode, setDarkMode } = useDarkMode();

// mode can be: 'light' | 'dark' | 'system'
toggleDarkMode(); // Cycles through: light -> dark -> system -> light
setDarkMode('dark');
```

### useTheme

Applies the theme of the association. Fetches `/api/settings/theme`, sets the values as CSS variables on `<html>` and does so again on the window event `theme-updated`. Saving a theme happens on the page `ThemeSettings.tsx`.

```typescript
import { useTheme } from '../hooks/useTheme';

const { theme, applyTheme } = useTheme();
```

### useIsMobile

Responsive breakpoint detection.

```typescript
import { useIsMobile, useMediaQuery } from '../hooks/useIsMobile';

const isMobile = useIsMobile(); // Default: < 768px
const isMobile = useIsMobile(640); // Custom breakpoint

const isLargeScreen = useMediaQuery('(min-width: 1024px)');
```

### useDocumentTitle

Set document title with i18n support.

```typescript
import { useDocumentTitle } from '../hooks/useDocumentTitle';

useDocumentTitle('pageTitle.concerts'); // Uses i18n key
```

### useLazyLoad

Lazy loading for components/images.

```typescript
import { useLazyLoad } from '../hooks/useLazyLoad';

const { ref, isVisible, hasBeenVisible } = useLazyLoad({ rootMargin: '100px' });

<div ref={ref}>
  {isVisible && <HeavyComponent />}
</div>
```

### useUploadProgress

Keeps track of the progress of several uploads. The hook only holds the state; the caller does the uploading and reports the progress.

```typescript
import { useUploadProgress } from '../hooks/useUploadProgress';

const {
  uploads,
  isUploading,
  totalProgress,
  startUpload,
  updateUpload,
  markComplete,
  markError,
  cancelAll,
  abortSignal,
} = useUploadProgress();

startUpload(files);
```

### useAsyncAction

Async operation state management. Returns a tuple, and shows a toast on success and failure unless `showToast` is `false`.

```typescript
import { useAsyncAction, useSimpleAsyncAction } from '../hooks/useAsyncAction';

const [execute, { isLoading, error, errorMessage, result, reset }] = useAsyncAction(asyncFn, {
  successMessage: t('common.saved'),
});

await execute(params);

// Without the extras
const [run, isRunning] = useSimpleAsyncAction(asyncFn);
```

### useRecentViews

Track recently viewed items on the server. Types: `music_piece`, `music_title`, `music_list`, `rehearsal`, `concert`.

```typescript
import { useRecentViews, useTrackView, useRecordView } from '../hooks/useRecentViews';

const { views } = useRecentViews('concert', 10);

// Record the view when the page opens
useTrackView('concert', concert?.id, concert?.name);

// Or by hand
const recordView = useRecordView();
recordView.mutate({ itemType: 'music_title', itemId, itemTitle });
```

### useRecentItems

The recently viewed items, grouped for display. Builds on the views above.

```typescript
import { useRecentItems } from '../hooks/useRecentItems';

const { items, groupedItems, isLoading } = useRecentItems('music', 10); // 'all' | 'music' | 'lists' | 'rehearsals'
```

### useConfirm

Ask for confirmation with the app's own dialog. Needs `ConfirmProvider`, which `App.tsx` provides.

```typescript
import { useConfirm } from '../hooks/useConfirm';

const confirm = useConfirm();

if (await confirm({ message: t('users.confirmDelete'), variant: 'danger' })) {
  deleteUser.mutate(id);
}
```

A plain string works too. Other options: `title`, `confirmLabel`, `cancelLabel`.

---

## Form Hooks

### useFormValidation

Accessible form validation with focus management.

```typescript
import { useFormValidation } from '../hooks/useFormValidation';

const { focusFirstError, setFieldError, clearErrors, hasError, getError } = useFormValidation({
  announceErrors: true,
  scrollToError: true,
});

const handleSubmit = (e) => {
  e.preventDefault();
  clearErrors();

  const errors = validate(formData);
  if (errors.length > 0) {
    focusFirstError(errors); // Focuses first error field, announces to screen readers
    return;
  }
  // Submit...
};
```

The hook does not redraw the form: keep the errors you show in your own state. To link an error message to its field, use `veldKenmerken(field, message, errorId, helpId?)`, which returns `name`, `aria-invalid` and `aria-describedby`. It is returned by the hook and also exported separately.

### useUnsavedChanges

Warn before losing form input, both when the browser tab closes and when a dialog closes.

```typescript
import { useUnsavedChanges } from '../hooks/useUnsavedChanges';

const { confirmClose, dialog } = useUnsavedChanges(isDirty);

<button onClick={() => confirmClose(onClose)}>{t('common.cancel')}</button>;
{dialog}
```

### useDebounce

Debounce values and callbacks.

```typescript
import { useDebounce, useDebouncedCallback } from '../hooks/useDebounce';

// Debounce a value
const debouncedSearch = useDebounce(searchTerm, 300);

// Debounce a callback
const debouncedSave = useDebouncedCallback((data) => {
  saveData(data);
}, 500);
```

---

## Mobile/PWA Hooks

### usePWAInstall

PWA installation prompt.

```typescript
import { usePWAInstall } from '../hooks/usePWAInstall';

const { canInstall, isInstalled, isDismissed, promptInstall, dismissPrompt } = usePWAInstall();

if (canInstall) {
  return <Button onClick={promptInstall}>Install App</Button>;
}
```

### useSwipeGesture

Touch swipe gesture detection.

```typescript
import { useSwipeGesture } from '../hooks/useSwipeGesture';

const { ref, bind } = useSwipeGesture({
  onSwipeLeft: () => nextPage(),
  onSwipeRight: () => prevPage(),
  onSwipeMove: (deltaX, deltaY, velocity) => {
    // Update UI during swipe
  },
}, {
  threshold: 50,
  preventScrollOnHorizontalSwipe: true,
});

<div ref={ref}>
  {/* Swipeable content */}
</div>
```

### usePullToRefresh

Pull-to-refresh for mobile.

```typescript
import { usePullToRefresh } from '../hooks/usePullToRefresh';

const { ref, isPulling, isRefreshing, progress, pullDistance } = usePullToRefresh({
  onRefresh: async () => {
    await refetch();
  },
  threshold: 80,
  maxPull: 150,
});

<div ref={ref}>
  {isRefreshing && <Spinner />}
  {isPulling && <PullIndicator progress={progress} />}
  <Content />
</div>
```

### useHapticFeedback

Haptic feedback for touch interactions.

```typescript
import { useHapticFeedback } from '../hooks/useHapticFeedback';

const { haptic, hapticOnClick, isSupported } = useHapticFeedback();

// Trigger haptic manually
haptic('success');  // Patterns: 'light', 'medium', 'heavy', 'success', 'warning', 'error', 'selection'

// Add to click handler
<Button onClick={hapticOnClick('light')}>Tap me</Button>
```

### useBluetoothPedal

Bluetooth foot pedal support for page turning.

```typescript
import { useBluetoothPedal } from '../hooks/useBluetoothPedal';

const { isSupported, isConnected, deviceName, batteryLevel, connect, disconnect } = useBluetoothPedal({
  onPageNext: nextPage,
  onPagePrevious: prevPage,
});
```

---

## Offline Support Hooks

### useOfflineData

De stand van de offline synchronisatie. Telt wat er nog naar de server moet en verstuurt dat bij het openen en zodra de verbinding terugkomt.

```typescript
import { useOfflineData, useSyncStatus } from '../hooks/useOfflineData';

const { syncState, syncAll, syncEntity, clearOfflineData } = useOfflineData();

// Alleen de stand, voor een melder in beeld
const { isOnline, isSyncing, pendingMutations, lastSyncAt, error } = useSyncStatus();
```

`pendingMutations` is het aantal wijzigingen van de ingelogde gebruiker in de wachtrij. `clearOfflineData` wist alles, ook wat nog niet is verstuurd.

De opslag staat in `lib/offlineStorage.ts`, de wachtrij en de annotaties in `lib/offlineDb.ts`. Tekeningen gaan de wachtrij in met `bewaarVerschil(vorige, volgende)`: die vergelijkt twee lijsten en legt per verschil een wijziging vast. Uitloggen op verzoek van de gebruiker gaat met `useUitloggen()`, niet rechtstreeks met `logout()`; die verstuurt eerst wat er wacht en vraagt het als dat niet lukt.

### useOnlineStatus

Of de browser denkt online te zijn. Staat in een eigen bestand, zodat de opslaglaag niet meekomt.

```typescript
import { useOnlineStatus } from '../hooks/useOnlineStatus';

const isOnline = useOnlineStatus();
```

---

## Navigation Hooks

### useKeyboardShortcuts

Global keyboard shortcuts.

```typescript
import { useKeyboardShortcuts, useShortcutEvent } from '../hooks/useKeyboardShortcuts';

// Register shortcuts (includes default navigation shortcuts)
const shortcuts = useKeyboardShortcuts([
  {
    key: 'd',
    ctrl: true,
    action: () => toggleDebug(),
    description: 'Toggle debug mode',
    category: 'general',
  },
]);

// Listen for shortcut events: 'openSearch', 'close', 'newItem', 'save'
useShortcutEvent('save', () => {
  handleSave();
});

// Default shortcuts:
// ? - Show help
// Escape - Close modal
// Ctrl+K - Open search
// Ctrl+N - Emits 'newItem'
// Ctrl+S - Emits 'save'
// G H - Go to home
// G M - Go to my music
// G S - Go to settings
// etc.
```

`Layout.tsx` listens to `openSearch` and `close`. Nothing listens to `newItem` and `save` yet; a page that wants them uses `useShortcutEvent`. The full list is in `KEYBOARD_SHORTCUTS.md`.

### useSearch

Global search functionality.

```typescript
import { useSearch, useSearchCategoryLabels } from '../hooks/useSearch';

const {
  query,
  setQuery,
  results,
  groupedResults,
  suggestions,
  recentSearches,
  isLoading,
  selectedIndex,
  handleKeyDown,
  getSelectedResult,
  saveRecentSearch,
  deleteRecentSearch,
} = useSearch('', { type: 'music' });
```

### useZoektermUitUrl

Search term that starts from `?search=` in the URL, so a link from the global search opens the list with the term filled in.

```typescript
import { useZoektermUitUrl } from '../hooks/useZoektermUitUrl';

const [search, setSearch] = useZoektermUitUrl();
```

### usePagina

Page number of a list that jumps back to 1 when the filters change.

```typescript
import { usePagina } from '../hooks/usePagina';

const [page, setPage] = usePagina(`${search}|${role}`);
```

### usePrefetch

Prefetch data on hover for faster navigation.

```typescript
import { usePrefetch } from '../hooks/usePrefetch';

const { onMouseEnter, onMouseLeave, onClick, onFocus } = usePrefetch(
  '/music-pieces/123',
  () => queryClient.prefetchQuery({ queryKey: ['musicPiece', 123], queryFn: fetchMusicPiece }),
  { delay: 100 }
);

<a
  href="/music-pieces/123"
  onMouseEnter={onMouseEnter}
  onMouseLeave={onMouseLeave}
  onClick={onClick}
>
  View Music Piece
</a>
```

---

## Utility Hooks

### useAttendance

Local state for an attendance overview and for the own attendance. Neither hook fetches anything.

```typescript
import { useAttendance, useMyAttendance } from '../hooks/useAttendance';

// Overview: members come back sorted by filters.sortBy
const { members, setMembers, filters, updateFilters, resetFilters } = useAttendance();

// Own status: the caller passes the function that saves it
const { status, updating, updateAttendance, canSyncToSpond } = useMyAttendance();
await updateAttendance('present', saveStatus);
```

### useWebSocket

Real-time WebSocket connection. Every component that calls this hook opens its own connection. No page uses it at the moment; see `WEBSOCKET.md`.

```typescript
import { useWebSocket } from '../hooks/useWebSocket';

const {
  isConnected,
  emit,
  subscribe,
  // Chat
  sendChatMessage,
  setTyping,
  onChatMessage,
  onTyping,
  // Seating
  updateSeating,
  onSeatingUpdate,
  // Notifications
  onNotification,
  // Presence
  updatePresence,
} = useWebSocket();

// Subscribe to events
useEffect(() => {
  const unsubscribe = onChatMessage((message) => {
    setMessages((prev) => [...prev, message]);
  });
  return unsubscribe;
}, []);
```

---

## Hook Dependencies

Most data fetching hooks depend on:

- `@tanstack/react-query` for caching and state
- `../lib/queryClient` for query keys and configuration
- `../api` for API calls

UI hooks typically use:

- React's built-in hooks (`useState`, `useEffect`, `useCallback`, etc.)
- `react-router-dom` for navigation
- `react-i18next` for translations

---

## Creating New Hooks

When creating new hooks, follow these patterns:

1. **Data Fetching**: Use React Query with proper query keys
2. **State Management**: Use `useState` with `useCallback` for stability
3. **Side Effects**: Clean up in `useEffect` return function
4. **TypeScript**: Export proper types for return values

Example template:

```typescript
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../lib/queryClient';
import { fetchData, mutateData } from '../api';
import { showSuccess, showError } from '../utils/toast';
import { getErrorMessage } from '../utils/errors';

export function useMyHook(id: string) {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: queryKeys.myData(id),
    queryFn: () => fetchData(id),
    enabled: !!id,
  });

  const mutation = useMutation({
    mutationFn: mutateData,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.myData(id) });
      showSuccess('Success');
    },
    onError: (error) => {
      showError(getErrorMessage(error));
    },
  });

  return {
    data: query.data,
    isLoading: query.isLoading,
    error: query.error,
    mutate: mutation.mutateAsync,
    isMutating: mutation.isPending,
  };
}
```
