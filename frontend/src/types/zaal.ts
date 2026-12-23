// =============================================================================
// VENUE LAYOUT & SEAT HEATMAP
// =============================================================================

/**
 * A section in a venue layout.
 * @property id - Section ID
 * @property name - Section name (e.g., "Orchestra", "Balcony")
 * @property rowNumber - Row number in the venue
 * @property capacity - Total seats in section
 * @property sortOrder - Display order
 */
export interface VenueSection {
  id: string;
  name: string;
  rowNumber: number;
  capacity: number;
  sortOrder: number;
}

/**
 * A row within a venue section.
 * @property id - Row ID
 * @property sectionId - Parent section ID
 * @property rowLabel - Row label (e.g., "A", "B", "1")
 * @property seatCount - Number of seats in row
 * @property sortOrder - Display order
 */
export interface VenueRow {
  id: string;
  sectionId: string;
  rowLabel: string;
  seatCount: number;
  sortOrder: number;
}

/**
 * An individual seat in the venue.
 * @property id - Seat ID
 * @property rowId - Parent row ID
 * @property sectionId - Parent section ID
 * @property seatLabel - Seat label (e.g., "1", "2")
 * @property x - X coordinate for map display
 * @property y - Y coordinate for map display
 */
export interface VenueSeat {
  id: string;
  rowId: string;
  sectionId: string;
  seatLabel: string;
  x: number;
  y: number;
}

/**
 * Complete venue layout with all sections, rows, and seats.
 * @property id - Layout ID
 * @property concertId - Associated concert ID
 * @property name - Layout name
 * @property sections - Venue sections
 * @property rows - All rows
 * @property seats - All seats
 * @property width - Layout width in pixels
 * @property height - Layout height in pixels
 */
export interface VenueLayout {
  id: string;
  concertId: string;
  name: string;
  sections: VenueSection[];
  rows: VenueRow[];
  seats: VenueSeat[];
  width: number;
  height: number;
}

/**
 * Sales heatmap data for a concert venue.
 * @property concertId - Concert ID
 * @property concertName - Concert name
 * @property concertDate - Concert date
 * @property totalCapacity - Total venue capacity
 * @property totalSold - Total tickets sold
 * @property sections - Section-level heatmap data
 * @property seats - Seat-level sales data
 * @property salesPeriodStart - Start of sales period
 * @property salesPeriodEnd - End of sales period
 */
export interface SeatHeatmapData {
  concertId: string;
  concertName: string;
  concertDate: string;
  totalCapacity: number;
  totalSold: number;
  sections: SectionHeatmapData[];
  seats: SeatSalesData[];
  salesPeriodStart: string;
  salesPeriodEnd: string;
}

/**
 * Heatmap data for a venue section.
 * @property sectionId - Section ID
 * @property sectionName - Section name
 * @property capacity - Section capacity
 * @property sold - Tickets sold
 * @property revenue - Section revenue
 * @property averagePrice - Average ticket price
 * @property salesVelocity - Seats sold per day
 * @property timeToSellOut - Hours to sell out (null if not sold out)
 * @property popularityScore - Section popularity (0-100)
 * @property pricePerformanceScore - Price/demand alignment (0-100)
 */
export interface SectionHeatmapData {
  sectionId: string;
  sectionName: string;
  capacity: number;
  sold: number;
  revenue: number;
  averagePrice: number;
  salesVelocity: number;
  timeToSellOut: number | null;
  popularityScore: number;
  pricePerformanceScore: number;
}

/**
 * Sales data for an individual seat.
 * @property seatId - Seat ID
 * @property sectionId - Section ID
 * @property rowLabel - Row label
 * @property seatLabel - Seat label
 * @property x - X coordinate for display
 * @property y - Y coordinate for display
 * @property status - Current seat status
 * @property soldAt - Sale timestamp
 * @property price - Ticket price paid
 * @property ticketTypeId - Ticket type purchased
 * @property ticketTypeName - Ticket type name
 * @property timeToSell - Seconds from sale start to sold
 * @property salesSpeedPercentile - Position in selling order (0-100)
 */
export interface SeatSalesData {
  seatId: string;
  sectionId: string;
  rowLabel: string;
  seatLabel: string;
  x: number;
  y: number;
  status: 'available' | 'sold' | 'reserved' | 'held';
  soldAt: string | null;
  price: number | null;
  ticketTypeId: string | null;
  ticketTypeName: string | null;
  timeToSell: number | null;
  salesSpeedPercentile: number | null;
}
