// =============================================================================
// STAGE LAYOUTS (PODIUMPLOT DESIGNER)
// =============================================================================

/**
 * Type of position on a stage layout.
 */
export type StagePositionType = 'chair' | 'stand' | 'conductor' | 'piano' | 'percussion' | 'other';

/**
 * Type of shape element on a stage layout.
 */
export type StageShapeType = 'rect' | 'circle' | 'line' | 'text';

/**
 * A position (seat) on the stage layout.
 * @property id - Position ID
 * @property x - X coordinate on the canvas
 * @property y - Y coordinate on the canvas
 * @property type - Type of position
 * @property rotation - Rotation angle in degrees
 * @property label - Position label
 * @property section - Section this position belongs to
 * @property instrumentId - Instrument assigned to this position
 */
export interface StagePosition {
  id: string;
  x: number;
  y: number;
  type: StagePositionType;
  rotation?: number;
  label?: string;
  section?: string;
  instrumentId?: string;
}

/**
 * A shape element on the stage layout.
 * @property id - Shape ID
 * @property type - Shape type
 * @property x - X coordinate
 * @property y - Y coordinate
 * @property width - Width (for rect)
 * @property height - Height (for rect)
 * @property radius - Radius (for circle)
 * @property label - Text label
 * @property fill - Fill color
 * @property stroke - Stroke color
 * @property fontSize - Font size (for text)
 */
export interface StageShape {
  id: string;
  type: StageShapeType;
  x: number;
  y: number;
  width?: number;
  height?: number;
  radius?: number;
  label?: string;
  fill?: string;
  stroke?: string;
  fontSize?: number;
}

/**
 * A section definition in a stage layout.
 * @property id - Section ID
 * @property name - Section name
 * @property color - Section display color
 * @property instrumentId - Default instrument for section
 */
export interface StageSection {
  id: string;
  name: string;
  color: string;
  instrumentId?: string;
}

/**
 * Complete stage layout data structure.
 * @property positions - All positions on the stage
 * @property shapes - Decorative shapes
 * @property sections - Section definitions
 */
export interface StageLayoutData {
  positions: StagePosition[];
  shapes: StageShape[];
  sections: StageSection[];
}

/**
 * A saved stage layout template.
 * @property id - Layout ID
 * @property name - Layout name
 * @property description - Layout description
 * @property venueName - Venue this layout is for
 * @property stageWidth - Stage width in pixels
 * @property stageDepth - Stage depth in pixels
 * @property isTemplate - Whether this is a reusable template
 * @property isDefault - Whether this is the default layout
 * @property layoutData - Position and shape data
 * @property thumbnailUrl - URL to layout thumbnail
 * @property usageCount - Number of times used
 * @property createdBy - User who created the layout
 * @property createdAt - Creation timestamp
 * @property updatedAt - Last update timestamp
 */
export interface StageLayout {
  id: string;
  name: string;
  description: string | null;
  venueName: string | null;
  stageWidth: number;
  stageDepth: number;
  isTemplate: boolean;
  isDefault: boolean;
  layoutData?: StageLayoutData;
  thumbnailUrl: string | null;
  usageCount?: number;
  createdBy: {
    id: string;
    firstName: string;
    lastName: string;
  } | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * Assignment of a user or instrument to a stage position.
 * @property userId - Assigned user ID
 * @property instrumentId - Assigned instrument ID
 * @property name - Display name override
 */
export interface StageAssignment {
  userId?: string;
  instrumentId?: string;
  name?: string;
}

/**
 * Stage assignments for a specific concert.
 * @property id - Assignment record ID
 * @property layoutId - Stage layout being used
 * @property layoutName - Layout name
 * @property stageWidth - Stage width
 * @property stageDepth - Stage depth
 * @property layoutData - Layout configuration
 * @property assignments - Position-to-user/instrument assignments
 * @property createdAt - Creation timestamp
 * @property updatedAt - Last update timestamp
 */
export interface ConcertStageAssignment {
  id: string;
  layoutId: string;
  layoutName: string;
  stageWidth: number;
  stageDepth: number;
  layoutData: StageLayoutData;
  assignments: Record<string, StageAssignment>;
  createdAt: string;
  updatedAt: string;
}

/**
 * Response for concert stage assignment query.
 * @property concert - Basic concert info
 * @property assignment - Stage assignment (null if not set up)
 */
export interface ConcertStageResponse {
  concert: {
    id: string;
    name: string;
    date: string;
  };
  assignment: ConcertStageAssignment | null;
}

/**
 * Printable seat card for a stage position.
 * @property positionId - Position ID on the stage
 * @property label - Position label
 * @property section - Section name
 * @property sectionColor - Section color for card border
 * @property musicianName - Name of assigned musician
 * @property instrument - Instrument being played
 * @property standNumber - Music stand number
 */
export interface SeatCard {
  positionId: string;
  label: string;
  section: string;
  sectionColor: string;
  musicianName: string;
  instrument: string;
  standNumber: number;
}

/**
 * Response for printable seat cards request.
 * @property concert - Concert details
 * @property layoutName - Name of the stage layout
 * @property seatCards - List of seat cards to print
 */
export interface PrintableSeatCardsResponse {
  concert: {
    id: string;
    name: string;
    date: string;
    location: string | null;
  };
  layoutName: string;
  seatCards: SeatCard[];
}
