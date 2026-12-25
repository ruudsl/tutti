# Component Library Overview

This document provides an overview of all React components in the Harmonie frontend.

## Directory Structure

```
frontend/src/components/
├── PdfAnnotation/          # PDF annotation system (see separate README)
├── charts/                 # Data visualization charts
├── __tests__/              # Component tests
└── *.tsx                   # Individual components
```

## Components by Category

### Layout Components

| Component     | File                | Description                                                                               |
| ------------- | ------------------- | ----------------------------------------------------------------------------------------- |
| Layout        | `Layout.tsx`        | Main application layout wrapper with navigation                                           |
| BottomSheet   | `BottomSheet.tsx`   | Mobile-friendly bottom sheet modal                                                        |
| Modal         | `Modal.tsx`         | Standard modal dialog container                                                           |
| AdaptiveModal | `AdaptiveModal.tsx` | Responsive modal that adapts to screen size                                               |
| FormModal     | `FormModal.tsx`     | Modal with form handling built-in                                                         |
| ConfirmDialog | `ConfirmDialog.tsx` | Confirmation dialog for destructive actions                                               |
| Breadcrumbs   | `Breadcrumbs.tsx`   | Navigation breadcrumb trail                                                               |
| PageLayout    | `PageLayout.tsx`    | Fixed page order: title, description, actions, toolbar, content. Not used by any page yet |

### Navigation Components

| Component            | File                       | Description                                              |
| -------------------- | -------------------------- | -------------------------------------------------------- |
| GlobalSearch         | `GlobalSearch.tsx`         | Application-wide search functionality                    |
| QuickActionsMenu     | `QuickActionsMenu.tsx`     | Dropdown menu for quick actions                          |
| FloatingActionButton | `FloatingActionButton.tsx` | Mobile FAB for primary actions                           |
| AssociationSwitcher  | `AssociationSwitcher.tsx`  | Switch between different associations                    |
| NotFound             | `NotFound.tsx`             | 404 page component                                       |
| Uitklapmenu          | `Uitklapmenu.tsx`          | Button with a list of choices underneath (dropdown menu) |

### Form Components

| Component        | File                   | Description                                                                     |
| ---------------- | ---------------------- | ------------------------------------------------------------------------------- |
| FileDropzone     | `FileDropzone.tsx`     | Drag-and-drop file upload area                                                  |
| ContactPicker    | `ContactPicker.tsx`    | Contact selection interface                                                     |
| GenrePicker      | `GenrePicker.tsx`      | Genre selection component                                                       |
| InstrumentPicker | `InstrumentPicker.tsx` | Musical instrument selection                                                    |
| CaptchaWidget    | `CaptchaWidget.tsx`    | hCaptcha verification widget                                                    |
| CustomFields     | `CustomFields.tsx`     | Shows and fills in the custom fields of a member, contact, concert or rehearsal |
| BulkSelection    | `BulkSelection.tsx`    | Bulk item selection interface                                                   |
| FormField        | `FormField.tsx`        | Label + control wrapper that links `htmlFor`/`id`                               |

### Data Display Components

| Component           | File                      | Description                                                         |
| ------------------- | ------------------------- | ------------------------------------------------------------------- |
| VirtualizedList     | `VirtualizedList.tsx`     | Virtualized list for large datasets                                 |
| Pagination          | `Pagination.tsx`          | Page navigation controls                                            |
| Stapeltabel         | `Stapeltabel.tsx`         | Plain `<table>` that becomes a block per row on a phone (see below) |
| ResponsiveTable     | `ResponsiveTable.tsx`     | Column-definition table that becomes cards on a phone (see below)   |
| SortDropdown        | `SortDropdown.tsx`        | Sort order selection dropdown                                       |
| SortableList        | `SortableList.tsx`        | Drag-and-drop reorderable list                                      |
| EmptyState          | `EmptyState.tsx`          | Empty state placeholder with CTA                                    |
| RecentItems         | `RecentItems.tsx`         | Recently viewed items in the sidebar                                |
| StreamingLinks      | `StreamingLinks.tsx`      | Music streaming service links                                       |
| StreamingLinkEditor | `StreamingLinkEditor.tsx` | Editor for streaming links                                          |
| TaskSummary         | `TaskSummary.tsx`         | Task overview display                                               |

#### Which table to use

| Use               | When                                                                                                                                                                                                                                    |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Stapeltabel`     | The default for a list on a page. Write an ordinary `<table>` with `<thead>` and `<tbody>`; only the outer tag changes.                                                                                                                 |
| `ResponsiveTable` | When you want to describe the table as `columns` + `data` and need what comes with it: clickable rows, sorting state, column priorities, sticky header, skeleton rows, built-in empty state. Currently only the rehearsal list uses it. |

`Stapeltabel` reads the column names from the table's own header and puts them above the value on screens below 768px (`data-kop`). The first named column (what the row is about), columns without a visible name and the column named `common.actions` get no label and take the full width. On wider screens a table that does not fit scrolls inside its own frame instead of stretching the page. The styling is in `frontend/src/styles/stapeltabel.css`.

```tsx
import { Stapeltabel } from '../components/Stapeltabel';

<Stapeltabel className="table mb-0">
  <thead>…</thead>
  <tbody>…</tbody>
</Stapeltabel>;
```

A few pages (`Users`, `MusicPieces`, `Loans`) put the class `stapeltabel` on their own `<table>` and set `data-kop` themselves.

### Feedback Components

| Component            | File                       | Description                                                   |
| -------------------- | -------------------------- | ------------------------------------------------------------- |
| ProgressBar          | `ProgressBar.tsx`          | Progress indicator bar                                        |
| LoadingOverlay       | `LoadingOverlay.tsx`       | Loading overlay, `LoadingIndicator` and `PageLoadingSkeleton` |
| Skeleton             | `Skeleton.tsx`             | Loading skeleton placeholders                                 |
| ErrorBoundary        | `ErrorBoundary.tsx`        | React error boundary wrapper                                  |
| SectionErrorBoundary | `SectionErrorBoundary.tsx` | Section-level error boundary                                  |
| Tooltip              | `Tooltip.tsx`              | Hover tooltip component                                       |
| NotificationCenter   | `NotificationCenter.tsx`   | Notification display and management                           |
| AriaLiveRegion       | `AriaLiveRegion.tsx`       | Accessibility live region announcements                       |

### User Interface Components

| Component        | File                   | Description                        |
| ---------------- | ---------------------- | ---------------------------------- |
| Icon             | `Icon.tsx`             | Icon component with icon library   |
| Avatar           | `Avatar.tsx`           | User avatar display                |
| DarkModeToggle   | `DarkModeToggle.tsx`   | Dark/light theme toggle            |
| LanguageSwitcher | `LanguageSwitcher.tsx` | Language selection dropdown        |
| FavoriteButton   | `FavoriteButton.tsx`   | Favorite/bookmark toggle button    |
| SwipeContainer   | `SwipeContainer.tsx`   | Touch swipe gesture container      |
| LazyImage        | `LazyImage.tsx`        | Lazy-loaded image with placeholder |
| MarkdownPreview  | `MarkdownPreview.tsx`  | Markdown content renderer          |

### PDF and Document Components

| Component      | File                 | Description                    |
| -------------- | -------------------- | ------------------------------ |
| PdfViewer      | `PdfViewer.tsx`      | PDF document viewer            |
| PdfThumbnail   | `PdfThumbnail.tsx`   | PDF thumbnail preview          |
| PdfPagePreview | `PdfPagePreview.tsx` | Single PDF page preview        |
| PdfAnnotation/ | `PdfAnnotation/`     | PDF annotation system (folder) |

### Music and Audio Components

| Component               | File                          | Description                                                            |
| ----------------------- | ----------------------------- | ---------------------------------------------------------------------- |
| AudioRecorder           | `AudioRecorder.tsx`           | Audio recording interface                                              |
| Metronome               | `Metronome.tsx`               | Metronome tool for practice                                            |
| PitchPipe               | `PitchPipe.tsx`               | Pitch reference tool                                                   |
| Tuner                   | `Tuner.tsx`                   | Instrument tuner                                                       |
| PracticeTimer           | `PracticeTimer.tsx`           | Practice session timer                                                 |
| PracticeLogModal        | `PracticeLogModal.tsx`        | Practice session logging modal                                         |
| MusicTools              | `MusicTools.tsx`              | Combined music tools panel                                             |
| MusicXMLUpload          | `MusicXMLUpload.tsx`          | MusicXML file upload handler                                           |
| ImslpSearch             | `ImslpSearch.tsx`             | IMSLP sheet music search                                               |
| SwipeableMusicList      | `SwipeableMusicList.tsx`      | Swipeable music piece list                                             |
| TitleMetadataModal      | `TitleMetadataModal.tsx`      | Music title metadata editor                                            |
| SetlistBuilder          | `SetlistBuilder.tsx`          | Concert setlist builder                                                |
| SetlistMode             | `SetlistMode.tsx`             | Setlist presentation mode                                              |
| BluetoothPedalIndicator | `BluetoothPedalIndicator.tsx` | Bluetooth page-turn pedal status                                       |
| Mp3Speler               | `Mp3Speler.tsx`               | Audio player for the mp3 of a title, with a short-lived download token |
| MijnUitleningen         | `MijnUitleningen.tsx`         | Sheet music the member has on loan (profile page)                      |

### Event and Planning Components

| Component              | File                         | Description                                                              |
| ---------------------- | ---------------------------- | ------------------------------------------------------------------------ |
| AttendanceDashboard    | `AttendanceDashboard.tsx`    | Attendance tracking dashboard                                            |
| CalendarSync           | `CalendarSync.tsx`           | Calendar synchronization settings                                        |
| MijnAanmelding         | `MijnAanmelding.tsx`         | Attend/decline buttons for a rehearsal, in the list and on the dashboard |
| ProjectEventsSection   | `ProjectEventsSection.tsx`   | Project events listing                                                   |
| ProjectSetlistSection  | `ProjectSetlistSection.tsx`  | Project setlist management                                               |
| TaskTemplatesDialog    | `TaskTemplatesDialog.tsx`    | Task template management                                                 |
| TourDayPlanningSection | `TourDayPlanningSection.tsx` | Tour day planning interface                                              |
| TourTransportSection   | `TourTransportSection.tsx`   | Tour transportation management                                           |
| ReplacementFinder      | `ReplacementFinder.tsx`      | Find replacement members                                                 |

### Seating and Venue Components

| Component                   | File                              | Description                  |
| --------------------------- | --------------------------------- | ---------------------------- |
| SeatingEditor               | `SeatingEditor.tsx`               | Seating arrangement editor   |
| SeatingChartVisualization   | `SeatingChartVisualization.tsx`   | Seating chart display        |
| SeatSelector                | `SeatSelector.tsx`                | Individual seat selection    |
| SeatHeatmap                 | `SeatHeatmap.tsx`                 | Seat availability heatmap    |
| SeatingNotificationSettings | `SeatingNotificationSettings.tsx` | Seating change notifications |
| StageCanvas                 | `StageCanvas.tsx`                 | Stage layout canvas          |
| SeatCardPrinter             | `SeatCardPrinter.tsx`             | Print seat assignment cards  |

### Ticket and Sales Components

| Component            | File                       | Description                                                   |
| -------------------- | -------------------------- | ------------------------------------------------------------- |
| TicketPurchase       | `TicketPurchase.tsx`       | Ticket purchasing interface                                   |
| TicketDisplay        | `TicketDisplay.tsx`        | Ticket information display                                    |
| BetaalmethodeKeuze   | `BetaalmethodeKeuze.tsx`   | Payment methods with their surcharge and the resulting amount |
| TerugbetaalVenster   | `TerugbetaalVenster.tsx`   | Refund an order: everything, separate tickets or an amount    |
| SalesPredictionChart | `SalesPredictionChart.tsx` | Sales forecasting chart                                       |

### Settings and Configuration Components

| Component               | File                          | Description                                             |
| ----------------------- | ----------------------------- | ------------------------------------------------------- |
| BackupSettings          | `BackupSettings.tsx`          | Backup and restore interface                            |
| GoogleDriveSettings     | `GoogleDriveSettings.tsx`     | Google Drive integration settings                       |
| MfaSettings             | `MfaSettings.tsx`             | Multi-factor authentication setup                       |
| NotificationPreferences | `NotificationPreferences.tsx` | Notification settings                                   |
| SessionsManager         | `SessionsManager.tsx`         | Active sessions management                              |
| CloudFilePicker         | `CloudFilePicker.tsx`         | Cloud storage file browser                              |
| StripeKoppeling         | `StripeKoppeling.tsx`         | The association's own Stripe account (payment settings) |

### Administration Components

| Component                   | File                              | Description                                                              |
| --------------------------- | --------------------------------- | ------------------------------------------------------------------------ |
| ResourceCategoriesManager   | `ResourceCategoriesManager.tsx`   | Resource category management                                             |
| ResourceAvailabilitySection | `ResourceAvailabilitySection.tsx` | Resource availability display                                            |
| PostCategoriesManager       | `PostCategoriesManager.tsx`       | Post/news category management                                            |
| EquipmentStats              | `EquipmentStats.tsx`              | Equipment statistics display                                             |
| GdprExport                  | `GdprExport.tsx`                  | GDPR data export functionality                                           |
| VerenigingsExport           | `VerenigingsExport.tsx`           | Download a copy of the own association's data                            |
| OpslagGebruik               | `OpslagGebruik.tsx`               | Storage used by the association against its limit                        |
| Startlijst                  | `Startlijst.tsx`                  | First steps for a new administrator, and the warning when no SMTP is set |
| UitnodigingenBeheer         | `UitnodigingenBeheer.tsx`         | Send, share and revoke invitations                                       |
| AchtergrondtakenBeheer      | `AchtergrondtakenBeheer.tsx`      | Background job queue, for super admins                                   |
| InvoicePrinter              | `InvoicePrinter.tsx`              | Printable invoice (see `docs/PRINT_TEMPLATES.md`)                        |
| LoanReceiptPrinter          | `LoanReceiptPrinter.tsx`          | Printable loan receipt (see `docs/PRINT_TEMPLATES.md`)                   |
| ReportIssueModal            | `ReportIssueModal.tsx`            | Report a problem with a music piece                                      |

### PWA and Offline Components

| Component           | File                      | Description                                            |
| ------------------- | ------------------------- | ------------------------------------------------------ |
| InstallPrompt       | `InstallPrompt.tsx`       | PWA installation prompt                                |
| PWAUpdatePrompt     | `PWAUpdatePrompt.tsx`     | PWA update notification                                |
| OfflineIndicator    | `OfflineIndicator.tsx`    | Offline status indicator                               |
| OfflineManager      | `OfflineManager.tsx`      | Offline data management                                |
| OfflineScanner      | `OfflineScanner.tsx`      | Ticket scanner for the door that keeps working offline |
| SyncStatusIndicator | `SyncStatusIndicator.tsx` | Data sync status display                               |

### Onboarding and Help Components

| Component             | File                        | Description                                     |
| --------------------- | --------------------------- | ----------------------------------------------- |
| OnboardingTour        | `OnboardingTour.tsx`        | New user onboarding tour                        |
| KeyboardShortcutsHelp | `KeyboardShortcutsHelp.tsx` | Keyboard shortcuts reference                    |
| AccessibilityInfo     | `AccessibilityInfo.tsx`     | Accessibility information of a concert or venue |
| PrivacyConsentGate    | `PrivacyConsentGate.tsx`    | Privacy consent management                      |

### Social and Authentication Components

| Component          | File                     | Description                                    |
| ------------------ | ------------------------ | ---------------------------------------------- |
| SocialLoginButtons | `SocialLoginButtons.tsx` | Google and Facebook login buttons              |
| SectionChat        | `SectionChat.tsx`        | Section chat, over the REST API (no websocket) |

### Data Visualization Components

| Component              | File                         | Description                  |
| ---------------------- | ---------------------------- | ---------------------------- |
| DashboardWidgets       | `DashboardWidgets.tsx`       | Dashboard widget collection  |
| ConcertPosterGenerator | `ConcertPosterGenerator.tsx` | Concert poster creation tool |

### Chart Components (charts/)

| Component           | File                             | Description                    |
| ------------------- | -------------------------------- | ------------------------------ |
| AttendanceGauge     | `charts/AttendanceGauge.tsx`     | Attendance gauge visualization |
| AttendanceLineChart | `charts/AttendanceLineChart.tsx` | Attendance trends line chart   |
| DayOfWeekHeatmap    | `charts/DayOfWeekHeatmap.tsx`    | Activity by day heatmap        |
| SectionBarChart     | `charts/SectionBarChart.tsx`     | Section comparison bar chart   |

## Component Types

### Reusable Components

These components are designed for reuse across the application:

- `Modal`, `ConfirmDialog`, `BottomSheet` - Dialog containers
- `Tooltip`, `Icon`, `Avatar` - UI primitives
- `Stapeltabel`, `Pagination`, `VirtualizedList`, `SortableList` - Data handling
- `FormField` - Form control with a linked label
- `FileDropzone`, `LazyImage` - File/media handling
- `ErrorBoundary`, `Skeleton`, `ProgressBar` - Feedback
- All chart components

### Page-Specific Components

These components are tied to specific features:

- `AttendanceDashboard` - Dashboard tab of the rehearsals page
- `SeatingEditor`, `SeatingChartVisualization` - Seating management
- `SetlistBuilder`, `SetlistMode` - Setlist functionality
- `TicketPurchase`, `TicketDisplay` - Ticketing system
- `BackupSettings`, `MfaSettings` - Settings pages
- PDF annotation components

### Layout Components

Used for page structure:

- `Layout` - Main app shell
- `Breadcrumbs` - Navigation aid

## Testing

Component tests are located in `__tests__/`. The file name is the component, followed by the behaviour where one component has several files:

- `Pagination.test.tsx`, `Stapeltabel.test.tsx`
- `OfflineScanner.deurbeleid.test.tsx`, `OfflineScanner.voorraad.test.tsx`

## Usage Guidelines

1. **Import components** from their individual files:

   ```tsx
   import { Modal } from '../components/Modal';
   import Pagination from '../components/Pagination';
   ```

2. **Chart components** have a barrel export:

   ```tsx
   import { AttendanceGauge, SectionBarChart } from '../components/charts';
   ```

3. **PDF Annotation** has its own entry point:

   ```tsx
   import { PdfAnnotator } from '../components/PdfAnnotation';
   ```

4. **Texts** come from `frontend/src/locales/{nl,en,de}.json` through `useTranslation()`; a new text needs all three.

5. **Follow existing patterns** for new components - check similar components for conventions
