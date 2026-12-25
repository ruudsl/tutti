# PDF Annotation System

The PDF Annotation system allows users to add annotations, markings, and stamps to sheet music PDFs within Harmonie.

## Overview

This system provides a rich set of tools for musicians to annotate their sheet music, including:

- Freehand drawing for personal markings
- Highlighting for important passages
- Text annotations for notes and reminders
- Musical stamps (dynamics, tempo, articulation, navigation marks)
- Geometric shapes (rectangles, circles, lines, arrows)
- Eraser tool for corrections
- Undo/redo support

## Components

### PdfAnnotator (`index.tsx`)

The main component that orchestrates the annotation experience.

**Props:**

```tsx
interface PdfAnnotatorProps {
  musicPieceId: string; // ID of the music piece being annotated
  pageNumber: number; // Current page number
  pageWidth: number; // Width of the PDF page
  pageHeight: number; // Height of the PDF page
  scale: number; // Current zoom scale
  alleenKijken?: boolean; // Alleen tonen: geen gereedschap, aanraken gaat naar de pagina
  laagStijl?: React.CSSProperties; // Laat de laag meebewegen met de pagina
  onClose?: () => void; // Accepted, but not used yet
}
```

**Features:**

- Manages annotation state (add, delete); moving or resizing an existing annotation is not built yet
- Handles undo/redo stacks (cleared when the page changes)
- Loads and saves annotations (online and offline)
- Provides a floating toolbar interface
- Includes built-in musical stamps

### AnnotationCanvas (`AnnotationCanvas.tsx`)

The drawing canvas that renders annotations and handles user input.

**Responsibilities:**

- Renders all existing annotations
- Handles pointer/touch events for drawing
- Supports high-DPI displays
- Manages active drawing state
- Text input for text annotations

**Supported Operations:**

- Freehand drawing with smooth bezier curves
- Shape drawing (preview while drawing)
- Stamp placement on click
- Text input at click position
- Eraser for every annotation type (`gum.ts`)

### AnnotationToolbar (`AnnotationToolbar.tsx`)

The user interface for selecting tools and options.

**Features:**

- Tool selection (select, freehand, highlight, text, stamp, shape, eraser)
- Color picker with preset colors
- Stroke width selection
- Opacity slider
- Shape type picker (rectangle, circle, line, arrow)
- Stamp picker with categories and search
- Undo/redo/clear buttons
- Keyboard shortcuts (1-7 for tools, Ctrl+Z/Y for undo/redo)
- Dark mode support

### Types (`types.ts`)

TypeScript definitions for all annotation-related types.

**Key Types:**

```tsx
type AnnotationType = 'freehand' | 'highlight' | 'text' | 'stamp' | 'shape';
type ShapeType = 'rectangle' | 'circle' | 'line' | 'arrow';
type ToolType = AnnotationType | 'eraser' | 'select';

interface Annotation {
  id: string;
  musicPieceId: string;
  pageNumber: number;
  annotationType: AnnotationType;
  data: Stroke | TextAnnotation | StampAnnotation | ShapeAnnotation | HighlightAnnotation;
  color: string;
  strokeWidth: number;
  opacity: number;
  isShared: boolean;
  isOwn?: boolean; // false = shared by someone else
  createdAt: string;
  updatedAt: string;
}
```

## Usage

### Basic Usage

```tsx
import { PdfAnnotator } from '../components/PdfAnnotation';

function MusicViewer() {
  return (
    <div style={{ position: 'relative' }}>
      <PdfPage />
      <PdfAnnotator musicPieceId="piece-123" pageNumber={1} pageWidth={595} pageHeight={842} scale={1.5} />
    </div>
  );
}
```

### With Custom Stamps

The system includes many built-in stamps organized by category:

- **Dynamics**: fff, ff, f, mf, mp, p, pp, ppp, sfz, fp, cresc., decresc., crescendo hairpin, decrescendo hairpin
- **Tempo**: rit., ritard., rall., accel., a tempo, rubato, fermata, breath mark, caesura
- **Articulation**: staccato, accent, marcato, tenuto, trill, mordent, turn, portato
- **Navigation**: coda, segno, repeat, D.C., D.S., Fine
- **General**: check mark, cross, star, question mark, exclamation, circle, arrows, heart, plus

Custom stamps are loaded from the server via the `/annotations/stamps` endpoint. If the server returns any, they replace the built-in stamps.

## Plek op de pagina

Een plek wordt bewaard in beeldpunten van de pagina waarop getekend is. De maat van die pagina gaat mee in `data.pagina`, en `naarPagina` in `paginamaat.ts` rekent bij het tekenen om naar de pagina die nu in beeld is. Wat bewaard is verandert daarbij niet. Aantekeningen zonder `data.pagina` zijn van voor deze afspraak en worden niet omgerekend.

## Data Persistence

Elke wijziging (tekenen, aanpassen, gummen, ongedaan maken, opnieuw, alles wissen) loopt door `pasToe` in `index.tsx`. Die geeft de vorige en de nieuwe lijst aan `bewaarVerschil` uit `lib/offlineDb.ts`, dat elk verschil in de wachtrij zet en verstuurt:

| Wijziging | Verzoek                        |
| --------- | ------------------------------ |
| nieuw     | `POST /annotations/drawing`    |
| aangepast | `PUT /annotations/drawing/:id` |
| weg       | `DELETE /annotations/:id`      |

Een gedeelde annotatie van een ander (`isOwn: false`) wordt nooit gewijzigd of verwijderd.

Bij het laden is het antwoord van de server de basis, met daarover wat er nog in de wachtrij staat.

## Keyboard Shortcuts

| Key                   | Action           |
| --------------------- | ---------------- |
| 1                     | Select tool      |
| 2                     | Freehand drawing |
| 3                     | Highlighter      |
| 4                     | Text annotation  |
| 5                     | Stamp tool       |
| 6                     | Shape tool       |
| 7                     | Eraser           |
| Ctrl+Z                | Undo             |
| Ctrl+Y / Ctrl+Shift+Z | Redo             |

## Styling

The toolbar adapts to dark mode with the `useDarkMode` hook, which chooses between fixed colors.

The toolbar uses inline styles for positioning and appearance, making it easy to customize.

## Exports

```tsx
// index.tsx
export { PdfAnnotator }; // also the default export
export * from './types';

// AnnotationCanvas.tsx and AnnotationToolbar.tsx
export { AnnotationCanvas };
export { AnnotationToolbar };
```
