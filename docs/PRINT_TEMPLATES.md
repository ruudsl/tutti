# Print Templates

This document describes the printable components and templates available in Tutti.

## Overview

Tutti includes several components designed for printing physical materials for concerts and events. These use CSS `@media print` rules to format content appropriately for paper output.

## Available Print Components

### 1. Seat Card Printer (`SeatCardPrinter.tsx`)

Generates printable seat cards for orchestra members at concerts.

**Location:** `/frontend/src/components/SeatCardPrinter.tsx`

**Features:**

- Multiple card sizes (small: 65x40mm, medium: 85x54mm, large: 100x60mm)
- Configurable cards per row
- Concert information header
- Member name, instrument, and seat position
- Print-optimized CSS

**Usage:** Integrated in `/frontend/src/pages/ConcertStageSetup.tsx`; the data comes from `usePrintableSeatCards(concertId)`.

```tsx
import SeatCardPrinter from '../components/SeatCardPrinter';

<SeatCardPrinter
  concertName="Nieuwjaarsconcert 2024"
  concertDate="2024-01-01"
  concertLocation="Concertgebouw"
  layoutName="Symfonie Opstelling"
  seatCards={seatCards}
  cardsPerRow={3}
  cardSize="medium"
  showConcertInfo={true}
/>;
```

**Card Data Structure:**

```typescript
// frontend/src/types/podium.ts
interface SeatCard {
  positionId: string;
  label: string;
  section: string;
  sectionColor: string;
  musicianName: string;
  instrument: string;
  standNumber: number;
}
```

### 2. Concert Poster Generator (`ConcertPosterGenerator.tsx`)

Creates customizable concert posters for download and print.

**Location:** `/frontend/src/components/ConcertPosterGenerator.tsx`

**Features:**

- Multiple templates (Classic, Modern, Minimal)
- Built-in color themes, extendable with the `customThemes` prop
- Logo and background image support
- Program listing
- Export to PNG (the PDF button currently downloads a PNG as well)
- Real-time preview

**Usage:** Integrated in `/frontend/src/pages/Concerts/PosterGeneratorTab.tsx`.

**Templates:**

| Template | Style               | Best For           |
| -------- | ------------------- | ------------------ |
| Classic  | Traditional, formal | Symphonic concerts |
| Modern   | Bold, contemporary  | Pop/jazz events    |
| Minimal  | Clean, simple       | Chamber music      |

**Color Themes:**

- Elegant (navy)
- Midnight (dark)
- Royal (purple)
- Forest (green)
- Sunset (warm brown/orange)
- Ocean (blue)

**Poster Data Structure:**

```typescript
interface PosterData {
  title: string;
  subtitle?: string;
  date: string;
  time: string;
  location: string;
  address?: string;
  orchestraName: string;
  program: string[];
  ticketInfo?: string;
  logoUrl?: string;
  backgroundImageUrl?: string;
}
```

### 3. Ticket Display (`TicketDisplay.tsx`)

Displays and prints ticket QR codes for concert admission.

**Location:** `/frontend/src/components/TicketDisplay.tsx`

**Features:**

- QR code for scanning
- Ticket details (event, seat, ticket type, buyer; the price only on screen)
- Prints and downloads through a separate print window with its own layout
- Mobile-friendly display

### 4. Loan Receipt Printer (`LoanReceiptPrinter.tsx`)

Generates a printable loan receipt ("uitleenbon") for music title loans, with signature lines for issue and return.

**Location:** `/frontend/src/components/LoanReceiptPrinter.tsx`

**Features:**

- Association name header and receipt title
- Borrower details (name, organization, email)
- Item details (title, arranger) and reference number
- Loan date and expected return date
- Condition/notes box
- Signature blocks for issue and return (signature + date lines)
- A4 print layout; renders as an overlay, only the receipt is printed

**Props:**

```typescript
interface LoanReceiptPrinterProps {
  loan: Loan; // Loan from src/api (snake_case fields incl. title_name, borrower_name, ...)
  onClose: () => void; // Closes the print overlay
}
```

**Usage:** Integrated in the Loans page (`/frontend/src/pages/Loans.tsx`). Each loan row has a "Print bon" button that opens the overlay:

```tsx
import LoanReceiptPrinter from '../components/LoanReceiptPrinter';

{
  printLoan && <LoanReceiptPrinter loan={printLoan} onClose={() => setPrintLoan(null)} />;
}
```

**Labels:** i18n keys under `printTemplates.loanReceipt.*` (nl/en/de).

### 5. Invoice Printer (`InvoicePrinter.tsx`)

Printable invoice view for the accounting module.

**Location:** `/frontend/src/components/InvoicePrinter.tsx`

**Features:**

- Association name header with the sender's address, KvK number and VAT number, and the invoice/credit note title. These details come from `GET /api/settings/factuurgegevens` and are entered on the settings page (`/frontend/src/pages/Settings/FactuurgegevensSectie.tsx`); empty fields are left out, and a purchase invoice does not show them
- Invoice number, invoice date, due date, reference
- Addressee (relation name and email)
- Line items table (description, quantity, unit price, VAT rate, line total)
- Totals block: subtotal, VAT amount, total, and amount paid/due when partially paid
- Invoice without VAT: no VAT column, subtotal or VAT row, but a line with the reason (small businesses scheme, exemption, or not a VAT entrepreneur) from `vatScheme`
- Payment instructions (with amount due, due date, invoice number, and payment reference) shown while an amount is outstanding, except on a credit note
- Notes
- Fetches the invoice detail (including lines) on open via `getInvoice(id)`
- A4 print layout; renders as an overlay, only the invoice is printed

**Props:**

```typescript
interface InvoicePrinterProps {
  invoice: Invoice; // Invoice from src/api/accounting (list item is enough; lines are fetched)
  onClose: () => void; // Closes the print overlay
}
```

**Usage:** Integrated in the Accounting page. Each row on the invoices tab (`/frontend/src/pages/Accounting/FacturenTab.tsx`) has a small print button; `/frontend/src/pages/Accounting/index.tsx` shows the overlay:

```tsx
import InvoicePrinter from '../components/InvoicePrinter';

{
  printInvoice && <InvoicePrinter invoice={printInvoice} onClose={() => setPrintInvoice(null)} />;
}
```

**Labels:** i18n keys under `printTemplates.invoice.*` and `settings.factuurgegevens.*` (nl/en/de).

### 6. Setlist / Concert Program

Concert program as a PDF, generated from a music list. The backend builds the file (`GET /api/music-lists/:id/program-pdf`); the button "PDF" on the page downloads it.

**Location:** `/frontend/src/pages/MusicListManager.tsx`, `/backend/src/routes/music-lists.ts`

**Contents:**

- Title page with the association, list name, orchestra, concert date and location
- Titles in program order, with arranger and duration
- Total duration

## Print CSS Guidelines

The seat cards, loan receipt and invoice have their own stylesheet next to the component. Stylesheets are bundled for the whole app, so a rule that hides the rest of the page must only apply while the print overlay is open. The invoice and the loan receipt put a class on `<body>` for that:

```css
@media print {
  body.invoice-printing > *:not(.invoice-printer) {
    display: none;
  }
}
```

The invoice is also rendered directly in `document.body` with `createPortal`; otherwise the space of the menu shifts the print. Other key patterns:

### Hide on Print

```css
.no-print {
  display: none !important;
}

@media print {
  .print-controls,
  .app-header,
  .app-sidebar {
    display: none !important;
  }
}
```

### Page Breaks

```css
@media print {
  .page-break-before {
    page-break-before: always;
  }

  .avoid-break {
    page-break-inside: avoid;
  }
}
```

### Print Sizing

```css
@media print {
  @page {
    size: A4;
    margin: 10mm;
  }

  body {
    print-color-adjust: exact;
    -webkit-print-color-adjust: exact;
  }
}
```

## Adding New Print Templates

### 1. Create the component

```tsx
// components/MyPrintTemplate.tsx
import './MyPrintTemplate.css';

export default function MyPrintTemplate({ data }) {
  const handlePrint = () => window.print();

  return (
    <div className="my-print-template">
      <div className="no-print">
        <button onClick={handlePrint}>Print</button>
      </div>
      <div className="print-content">{/* Printable content */}</div>
    </div>
  );
}
```

### 2. Create print styles

```css
/* components/MyPrintTemplate.css */
.my-print-template .print-content {
  /* Screen styles */
}

@media print {
  .my-print-template {
    width: 100%;
  }

  .my-print-template .no-print {
    display: none;
  }

  .my-print-template .print-content {
    /* Print-specific styles */
  }
}
```

### 3. Best practices

- **Test actual printing:** Browser preview differs from physical print
- **Use mm/cm units:** More predictable than pixels for print
- **Include page breaks:** Prevent awkward content splitting
- **Consider paper sizes:** A4 (Europe) vs Letter (US)
- **Test grayscale:** Some users print in black & white
- **Mind the margins:** Printers have unprintable areas

## Future Templates to Add

- [ ] Member directory cards
- [ ] Rehearsal schedule printout
- [ ] Annual calendar overview
- [x] Equipment loan receipts (`LoanReceiptPrinter.tsx`)
- [x] Invoice printouts (`InvoicePrinter.tsx`)
- [ ] Certificate templates (participation, awards)
