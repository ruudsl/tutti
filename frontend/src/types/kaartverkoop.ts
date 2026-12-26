// =============================================================================
// TICKETING SYSTEM
// =============================================================================

/**
 * A type of ticket available for sale.
 * @property id - Unique identifier
 * @property name - Ticket type name (e.g., "Regular", "Student", "VIP")
 * @property price - Price per ticket in cents
 * @property quantity - Total quantity available
 * @property available - Current remaining quantity
 * @property description - Description of this ticket type
 * @property maxPerOrder - Maximum tickets of this type per order
 * @property onSale - Whether tickets are currently on sale
 * @property saleStart - Sale start datetime
 * @property saleEnd - Sale end datetime
 * @property serviceFee - Service fee per ticket in cents
 * @property showServiceFeeSeparate - Whether to display fee separately
 */
export interface TicketType {
  id: string;
  name: string;
  price: number;
  quantity: number;
  available: number;
  description: string | null;
  maxPerOrder: number;
  onSale: boolean;
  saleStart: string | null;
  saleEnd: string | null;
  serviceFee: number;
  showServiceFeeSeparate: boolean;
}

/**
 * Public ticket information for a concert.
 * @property concert - Basic concert details
 * @property ticketTypes - Available ticket types
 * @property paymentMethods - Available payment methods
 * @property captcha - CAPTCHA configuration for bot protection
 */
export interface ConcertTicketInfo {
  concert: {
    id: string;
    name: string;
    date: string;
    endDate: string | null;
    location: string | null;
    description: string | null;
    concertType: string | null;
    associationId: string;
  };
  ticketTypes: TicketType[];
  paymentMethods: string[];
  /** De toeslag in euro per methode; leeg als de vereniging die niet doorberekent. */
  paymentMethodFees?: Record<string, number>;
  captcha?: {
    enabled: boolean;
    siteKey: string | null;
  };
}

/**
 * Line item in a ticket order.
 * @property ticketTypeId - ID of the ticket type
 * @property name - Ticket type name
 * @property quantity - Number of tickets
 * @property unitPrice - Price per ticket
 * @property subtotal - Total for this line item
 */
export interface TicketOrderItem {
  ticketTypeId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
}

/**
 * A complete ticket order.
 * @property id - Unique order ID
 * @property concertId - Concert ID
 * @property concertName - Concert name
 * @property concertDate - Concert date
 * @property concertLocation - Concert venue
 * @property total - Total order amount in cents
 * @property status - Order status
 * @property buyerName - Buyer's name
 * @property buyerEmail - Buyer's email
 * @property buyerPhone - Buyer's phone number
 * @property paymentMethod - Payment method used
 * @property expiresAt - Order expiration (for pending orders)
 * @property paidAt - Payment timestamp
 * @property createdAt - Order creation timestamp
 * @property items - Order line items
 * @property tickets - Individual tickets (when fulfilled)
 */
export interface TicketOrder {
  id: string;
  concertId: string;
  concertName: string;
  concertDate: string;
  concertLocation: string | null;
  /** Wat er te betalen is of was, met korting en toeslag erin. */
  total: number;
  /** De toeslag voor de betaalmethode, al in `total` begrepen. */
  paymentFee?: number;
  /** De korting, al van `total` af. */
  discount?: number;
  refundedAmount?: number;
  /** Alleen zolang er nog betaald moet worden. */
  paymentMethods?: string[];
  paymentMethodFees?: Record<string, number>;
  status: 'pending' | 'paid' | 'cancelled' | 'refunded' | 'expired';
  buyerName: string;
  buyerEmail: string;
  buyerPhone: string | null;
  paymentMethod: string | null;
  expiresAt: string | null;
  paidAt: string | null;
  createdAt: string;
  items: TicketOrderItem[];
  /** Pas gevuld als de bestelling betaald is; `qrCode` is de kaartcode. */
  tickets?: { id: string; qrCode: string; status: string; seatInfo: string | null; ticketTypeName: string }[];
}

/**
 * An individual ticket.
 * @property id - Unique identifier
 * @property code - Unique ticket code for validation
 * @property buyerName - Name of the ticket holder
 * @property status - Ticket status
 * @property seatInfo - Assigned seat information
 * @property purchaseDate - Purchase timestamp
 * @property usedAt - Scan/validation timestamp
 * @property ticketType - Type of ticket
 * @property price - Ticket price in cents
 * @property concert - Concert details
 * @property qrCodeDataUrl - Base64 QR code for the ticket
 */
export interface Ticket {
  id: string;
  code: string;
  buyerName: string;
  status: 'valid' | 'used' | 'cancelled' | 'refunded';
  seatInfo: string | null;
  purchaseDate: string;
  usedAt: string | null;
  ticketType: string;
  price?: number;
  concert: {
    id: string;
    name: string;
    date: string;
    endDate?: string | null;
    location: string | null;
  };
  qrCodeDataUrl?: string;
}

/**
 * Result of validating a ticket at entry.
 * @property valid - Whether the ticket is valid for entry
 * @property status - Detailed validation status
 * @property ticket - Ticket details if found
 * @property message - Human-readable status message
 */
export interface TicketValidationResult {
  valid: boolean;
  status: 'valid' | 'used' | 'cancelled' | 'refunded' | 'not_found' | 'wrong_concert' | 'expired';
  ticket?: {
    id: string;
    code: string;
    buyerName: string;
    ticketType: string;
    concertName: string;
    concertDate: string;
    usedAt?: string;
    seatInfo?: string;
  };
  message: string;
  /** De vaste code van `message`, voor de vertaling. */
  melding?: { code: string; gegevens?: Record<string, string> };
}

/**
 * Sales statistics for a concert.
 * @property concertId - Concert ID
 * @property concertName - Concert name
 * @property totalCapacity - Total tickets available
 * @property totalSold - Total tickets sold
 * @property totalRevenue - Total revenue in cents
 * @property ticketTypes - Breakdown by ticket type
 */
export interface TicketStats {
  concertId: string;
  concertName: string;
  totalCapacity: number;
  totalSold: number;
  totalRevenue: number;
  ticketTypes: {
    id: string;
    name: string;
    price: number;
    quantity: number;
    sold: number;
    available: number;
    revenue: number;
  }[];
}

/**
 * Attendee information for export.
 * @property ticketCode - Unique ticket code
 * @property buyerName - Ticket holder name
 * @property buyerEmail - Buyer's email
 * @property ticketType - Type of ticket
 * @property seatInfo - Seat assignment
 * @property status - Ticket status
 * @property purchaseDate - Purchase timestamp
 * @property usedAt - Validation timestamp
 */
export interface AttendeeExport {
  ticketCode: string;
  buyerName: string;
  buyerEmail: string;
  ticketType: string;
  seatInfo: string | null;
  status: string;
  purchaseDate: string;
  usedAt: string | null;
}

/**
 * Admin view of a ticket order with full details.
 * @property id - Order ID
 * @property concertId - Concert ID
 * @property concertName - Concert name
 * @property concertDate - Concert date
 * @property concertLocation - Concert location
 * @property total - Total amount in cents
 * @property status - Order status
 * @property paymentId - External payment provider ID
 * @property paymentMethod - Payment method used
 * @property buyerName - Buyer's name
 * @property buyerEmail - Buyer's email
 * @property buyerPhone - Buyer's phone
 * @property expiresAt - Pending order expiration
 * @property paidAt - Payment timestamp
 * @property createdAt - Order creation timestamp
 * @property updatedAt - Last update timestamp
 * @property ticketCount - Total tickets in order
 * @property items - Order line items
 */
export interface TicketSaleOrder {
  id: string;
  concertId: string;
  concertName: string;
  concertDate: string;
  concertLocation: string | null;
  total: number;
  paymentFee?: number;
  refundedAmount?: number;
  status: 'pending' | 'paid' | 'cancelled' | 'refunded' | 'expired';
  paymentId: string | null;
  paymentMethod: string | null;
  buyerName: string;
  buyerEmail: string;
  buyerPhone: string | null;
  expiresAt: string | null;
  paidAt: string | null;
  createdAt: string;
  updatedAt: string;
  ticketCount: number;
  items: {
    ticketTypeId: string;
    name: string;
    quantity: number;
    unitPrice: number;
  }[];
}

/** Wat een beheerder van een bestelling kan terugbetalen. */
export interface RefundOptions {
  orderId: string;
  status: string;
  total: number;
  paymentFee: number;
  refundedAmount: number;
  remaining: number;
  /** `amount` is wat de koper voor die kaart betaalde, met korting en servicekosten. */
  tickets: {
    id: string;
    name: string;
    buyerName: string;
    status: string;
    amount: number;
    refundable: boolean;
  }[];
  /** `unknown`: de betaaldienst gaf geen antwoord, dus het geld kan terug zijn. */
  refunds: {
    id: string;
    amount: number;
    status: 'succeeded' | 'unknown';
    ticketCount: number;
    reason: string | null;
    createdAt: string;
  }[];
}

/**
 * Paginated response for ticket sales listing.
 * @property orders - List of orders
 * @property pagination - Pagination metadata
 * @property summary - Sales summary statistics
 */
export interface TicketSalesResponse {
  orders: TicketSaleOrder[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  summary: {
    totalOrders: number;
    paidOrders: number;
    totalRevenue: number;
    pendingOrders: number;
    refundedOrders: number;
  };
}

/**
 * Payment details from the payment provider.
 * @property orderId - Internal order ID
 * @property paymentId - External payment ID
 * @property provider - Payment provider name
 * @property details - Provider-specific payment details
 */
export interface PaymentDetails {
  orderId: string;
  paymentId: string | null;
  provider: 'mollie' | 'stripe' | null;
  details: {
    id: string;
    status: string;
    amount: number;
    method?: string;
    paidAt?: string;
    metadata?: Record<string, string>;
  } | null;
}

// =============================================================================
// GUEST LIST (FREE TICKETS)
// =============================================================================

/**
 * An entry on the guest list for complimentary tickets.
 * @property id - Unique identifier
 * @property concertId - Concert ID
 * @property concertName - Concert name
 * @property concertDate - Concert date
 * @property orderNumber - Associated order number
 * @property organisation - Guest's organization/company
 * @property name - Guest's name
 * @property email - Guest's email
 * @property ticketCount - Number of complimentary tickets
 * @property ticketTypeId - Type of tickets to issue
 * @property ticketTypeName - Ticket type name
 * @property notes - Internal notes
 * @property ticketsSent - Whether tickets have been emailed
 * @property sentAt - Timestamp when tickets were sent
 * @property orderId - Created order ID
 * @property createdBy - User who added the guest
 * @property createdAt - Entry creation timestamp
 * @property updatedAt - Entry update timestamp
 * @property tickets - Issued tickets
 */
export interface GuestListEntry {
  id: string;
  concertId: string;
  concertName?: string;
  concertDate?: string;
  orderNumber: string | null;
  organisation: string | null;
  name: string;
  email: string;
  ticketCount: number;
  ticketTypeId: string | null;
  ticketTypeName?: string;
  notes: string | null;
  ticketsSent: boolean;
  sentAt: string | null;
  orderId: string | null;
  createdBy: {
    id: string;
    firstName: string;
    lastName: string;
  } | null;
  createdAt: string;
  updatedAt: string;
  tickets?: Ticket[];
}

/**
 * Summary statistics for guest list.
 * @property totalGuests - Total number of guest entries
 * @property totalTickets - Total tickets allocated
 * @property ticketsSent - Tickets successfully sent
 * @property ticketsPending - Tickets waiting to be sent
 */
export interface GuestListSummary {
  totalGuests: number;
  totalTickets: number;
  ticketsSent: number;
  ticketsPending: number;
}

/**
 * Paginated guest list response.
 * @property entries - Guest list entries
 * @property pagination - Pagination metadata
 * @property summary - Guest list statistics
 */
export interface GuestListResponse {
  entries: GuestListEntry[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  summary: GuestListSummary;
}

// =============================================================================
// TICKET DASHBOARD
// =============================================================================

/**
 * Ticket type statistics for dashboard.
 * @property id - Ticket type ID
 * @property name - Ticket type name
 * @property price - Price per ticket
 * @property quantity - Total quantity
 * @property sold - Number sold
 * @property available - Number remaining
 * @property revenue - Total revenue from this type
 */
export interface TicketDashboardTicketType {
  id: string;
  name: string;
  price: number;
  quantity: number;
  sold: number;
  available: number;
  revenue: number;
}

/**
 * Recent order for dashboard display.
 * @property id - Order ID
 * @property buyerName - Buyer's name
 * @property buyerEmail - Buyer's email
 * @property total - Order total
 * @property ticketCount - Number of tickets
 * @property status - Order status
 * @property createdAt - Order timestamp
 */
export interface TicketDashboardOrder {
  id: string;
  buyerName: string;
  buyerEmail: string;
  total: number;
  ticketCount: number;
  status: 'pending' | 'paid' | 'cancelled' | 'refunded' | 'expired';
  createdAt: string;
}

/**
 * Daily sales data point for charts.
 * @property date - Date in YYYY-MM-DD format
 * @property ticketsSold - Tickets sold on this date
 * @property revenue - Revenue on this date
 */
export interface TicketDashboardSalesOverTime {
  date: string;
  ticketsSold: number;
  revenue: number;
}

/**
 * Complete ticket dashboard data for a concert.
 * @property concertId - Concert ID
 * @property concertName - Concert name
 * @property concertDate - Concert date
 * @property concertLocation - Concert venue
 * @property totalTicketsSold - Total tickets sold
 * @property totalCapacity - Total ticket capacity
 * @property revenueToday - Today's revenue
 * @property revenueThisWeek - This week's revenue
 * @property revenueAllTime - Total revenue
 * @property ticketTypes - Sales by ticket type
 * @property salesOverTime - Daily sales for chart
 * @property recentOrders - Recent order list
 * @property guestListTickets - Number of guest list tickets
 */
export interface TicketDashboard {
  concertId: string;
  concertName: string;
  concertDate: string;
  concertLocation: string | null;
  totalTicketsSold: number;
  totalCapacity: number;
  revenueToday: number;
  revenueThisWeek: number;
  revenueAllTime: number;
  ticketTypes: TicketDashboardTicketType[];
  salesOverTime: TicketDashboardSalesOverTime[];
  recentOrders: TicketDashboardOrder[];
  guestListTickets: number;
}

// =============================================================================
// SCANNED TICKETS (ATTENDANCE)
// =============================================================================

/**
 * A ticket that has been scanned at entry.
 * @property id - Ticket ID
 * @property buyerName - Ticket holder name
 * @property buyerEmail - Ticket holder email
 * @property scannedAt - Scan timestamp
 * @property seatInfo - Seat assignment
 * @property status - Ticket status
 * @property ticketTypeName - Type of ticket
 * @property ticketPrice - Ticket price
 * @property validatedBy - Staff member who scanned
 */
export interface ScannedTicket {
  id: string;
  buyerName: string;
  buyerEmail: string;
  scannedAt: string;
  seatInfo: string | null;
  status: string;
  ticketTypeName: string;
  ticketPrice: number;
  validatedBy: string | null;
}

/**
 * Summary of scanned tickets.
 * @property totalTickets - Total valid tickets
 * @property scannedCount - Number scanned
 * @property scanPercentage - Percentage scanned
 */
export interface ScannedTicketsSummary {
  totalTickets: number;
  scannedCount: number;
  scanPercentage: number;
}

/**
 * Complete scanned tickets response.
 * @property concert - Concert details
 * @property summary - Scan statistics
 * @property scannedTickets - List of scanned tickets
 */
export interface ScannedTicketsResponse {
  concert: {
    id: string;
    name: string;
    date: string;
  };
  summary: ScannedTicketsSummary;
  scannedTickets: ScannedTicket[];
}

// =============================================================================
// TICKET TRANSFERS
// =============================================================================

/**
 * A pending or completed ticket transfer.
 * @property id - Transfer ID
 * @property ticketId - Ticket being transferred
 * @property ticket - Ticket details
 * @property recipientEmail - New owner's email
 * @property recipientName - New owner's name
 * @property transferCode - Unique transfer code
 * @property status - Transfer status
 * @property createdAt - Transfer initiation timestamp
 * @property expiresAt - Transfer expiration
 * @property acceptedAt - Acceptance timestamp
 * @property cancelledAt - Cancellation timestamp
 */
export interface TicketTransfer {
  id: string;
  ticketId: string;
  ticket: {
    id: string;
    code: string;
    ticketType: string;
    concert: {
      id: string;
      name: string;
      date: string;
      location: string | null;
    };
  };
  recipientEmail: string;
  recipientName: string;
  transferCode: string;
  status: 'pending' | 'accepted' | 'cancelled' | 'expired';
  createdAt: string;
  expiresAt: string;
  acceptedAt: string | null;
  cancelledAt: string | null;
}

/**
 * Historical record of a completed transfer.
 * @property id - Transfer record ID
 * @property ticketId - Ticket ID
 * @property ticket - Ticket details
 * @property fromEmail - Original owner's email
 * @property fromName - Original owner's name
 * @property toEmail - New owner's email
 * @property toName - New owner's name
 * @property status - Final transfer status
 * @property transferredAt - Transfer completion timestamp
 */
export interface TicketTransferHistory {
  id: string;
  ticketId: string;
  ticket: {
    id: string;
    code: string;
    ticketType: string;
    concert: {
      id: string;
      name: string;
      date: string;
    };
  };
  fromEmail: string;
  fromName: string;
  toEmail: string;
  toName: string;
  status: 'pending' | 'accepted' | 'cancelled' | 'expired';
  transferredAt: string;
}

/**
 * A ticket that can be transferred.
 * @property id - Ticket ID
 * @property code - Ticket code
 * @property ticketType - Type of ticket
 * @property buyerName - Current owner name
 * @property status - Must be 'valid' to transfer
 * @property concert - Concert details
 * @property hasPendingTransfer - Whether a transfer is already pending
 */
export interface TransferableTicket {
  id: string;
  code: string;
  ticketType: string;
  buyerName: string;
  status: 'valid';
  concert: {
    id: string;
    name: string;
    date: string;
    location: string | null;
  };
  hasPendingTransfer: boolean;
}

// =============================================================================
// SALES PREDICTIONS
// =============================================================================

/**
 * Predicted ticket sales for a concert.
 * @property predictedTotalSales - Expected total tickets to sell
 * @property predictedRevenue - Expected total revenue
 * @property confidenceLevel - Confidence in the prediction
 * @property factors - Factors influencing the prediction
 * @property dailyPredictions - Predicted daily sales
 */
export interface SalesPrediction {
  predictedTotalSales: number;
  predictedRevenue: number;
  confidenceLevel: 'low' | 'medium' | 'high';
  factors: string[];
  dailyPredictions: { date: string; predictedSales: number }[];
}

/**
 * Dynamic pricing suggestion.
 * @property currentPrice - Current ticket price
 * @property suggestedPrice - Recommended price
 * @property priceRange - Suggested price range
 * @property demandLevel - Current demand assessment
 * @property reasoning - Reasons for the suggestion
 */
export interface PricingSuggestion {
  currentPrice: number;
  suggestedPrice: number;
  priceRange: { min: number; max: number };
  demandLevel: 'low' | 'medium' | 'high';
  reasoning: string[];
}

/**
 * Complete sales prediction response.
 * @property concert - Concert details
 * @property prediction - Sales predictions
 * @property pricing - Pricing suggestions
 * @property currentStats - Current sales statistics
 */
export interface SalesPredictionResponse {
  concert: {
    id: string;
    name: string;
    date: string;
    venueType: string | null;
    concertType: string | null;
  };
  prediction: SalesPrediction;
  pricing: PricingSuggestion;
  currentStats: {
    totalCapacity: number;
    totalSold: number;
    currentRevenue: number;
    fillRate: number;
    daysUntilConcert: number;
  };
}
