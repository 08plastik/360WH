export type LanguageCode = 'en' | 'id';

export type UserRole =
  | 'super_admin'
  | 'site_admin'
  | 'warehouse_pic'
  | 'operational_user'
  | 'sales_user'
  | 'management'
  | 'customer_viewer';

export type Point2D = [number, number]; // [xMeters, yMeters]

export type ObjectStatus =
  | 'available'
  | 'occupied'
  | 'reserved'
  | 'operational'
  | 'blocked'
  | 'restricted';

export type GeometryType = 'rectangle' | 'polygon' | 'circle' | 'line' | 'path';

export type LayoutObjectType =
  | 'building_wall'
  | 'door'
  | 'loading_door'
  | 'column_square'
  | 'column_rect'
  | 'column_circle'
  | 'column_polygon'
  | 'office'
  | 'ac_room'
  | 'kantin'
  | 'toilet'
  | 'maintenance'
  | 'spr_rack'
  | 'double_rack'
  | 'rack_array'
  | 'steel_shelving'
  | 'nestainer'
  | 'floor_stacking'
  | 'mezzanine_type1'
  | 'mezzanine_type2'
  | 'stairs'
  | 'pedestrian_path'
  | 'forklift_aisle'
  | 'hand_trolley_aisle'
  | 'hand_pallet_aisle'
  | 'reach_truck_aisle'
  | 'counterbalance_aisle'
  | 'inbound'
  | 'outbound'
  | 'packing_area'
  | 'staging_area'
  | 'loading_area'
  | 'unloading_area'
  | 'parking'
  | 'fire_equipment'
  | 'restricted_area'
  | 'customer_area'
  | 'void_exclusion'
  | 'custom_object';

export type StorageType =
  | 'SPR'
  | 'Floor Stacking'
  | 'Nestainer'
  | 'Steel Shelving'
  | 'AC Room'
  | 'Mezzanine'
  | 'Custom';

export type CargoVisualType =
  | 'carton_box'
  | 'small_carton_box'
  | 'polybox'
  | 'resin_bag'
  | 'drum'
  | 'trolley'
  | 'crate'
  | 'steel_coil';

export type BillingMethod = 'PP' | 'm2' | 'm3' | 'fixed' | 'combination' | 'tiered' | 'custom';
export type BillingPeriod = 'daily' | 'weekly' | 'monthly';

export type MheType =
  | 'Hand Trolley'
  | 'Hand Pallet'
  | 'Reach Truck'
  | 'Richtruck'
  | 'Forklift Counterbalance'
  | 'Forklift Electric'
  | 'Custom MHE';

export interface MhePreset {
  id: string;
  name: MheType;
  defaultAisleWidth: number; // meters
  minTurningRadius: number;
  maxLiftHeight: number;
  notes?: string;
}

export interface Site {
  id: string;
  code: string;
  name: string;
  region: string;
  address: string;
  picName: string;
  picEmail: string;
  status: 'active' | 'inactive';
  settings?: {
    currency?: string;
    defaultEffectiveHeight?: number;
    commercialEligibilityMarginPct?: number;
  };
}

export interface Warehouse {
  id: string;
  siteId: string;
  code: string;
  name: string;
  picName: string;
  status: 'active' | 'inactive';
}

export interface Building {
  id: string;
  siteId: string;
  warehouseId: string;
  code: string;
  name: string;
  roofHeight: number;
  wallThickness: number;
  status: 'active' | 'inactive';
}

export interface Floor {
  id: string;
  siteId: string;
  warehouseId: string;
  buildingId: string;
  name: string;
  level: number;
  elevation: number; // meters (Z)
  height: number; // clear ceiling height in meters
  floorType: 'ground' | 'mezzanine' | 'upper' | 'basement' | 'custom';
  boundary: Point2D[]; // real-world meters polygon
  boundaryLocked?: boolean; // prevents accidental boundary edits/drags
  voids?: Point2D[][]; // internal voids
}

export interface SprRackConfig {
  bays: number;
  levels: number;
  ppPerBayLevel: number;
  bayWidth: number;
  bayDepth: number;
  beamHeight: number;
  palletLength?: number;
  palletWidth?: number;
  rackType: 'single' | 'double' | 'back_to_back' | 'array' | 'custom';
  mheType: MheType;
  aisleWidth: number;
  occupiedPP: number;
  reservedPP: number;
  blockedPP: number;
}

export interface ShelvingConfig {
  shelfCount: number;
  shelfSpacing: number;
  capacityPerShelfKg: number;
  occupiedPct: number;
}

export interface NestainerConfig {
  unitsCount: number;
  stackHeight: number;
  capacityPerFrame: number; // PP per frame
  occupiedPP: number;
}

export interface FloorStackingConfig {
  palletLength: number;
  palletWidth: number;
  stackLayers: number;
  maxStackHeight: number;
  aisleAccessFactor: number; // 0..1 usable stacking ratio after MHE/clearance
  /** 'ratio' uses aisleAccessFactor directly; 'aisle_layout' computes exact pallet gaps + internal aisle lanes */
  aisleMode?: 'ratio' | 'aisle_layout';
  /** Gap between adjacent pallets in meters (default 0.10m) */
  palletGap?: number;
  /** Width of internal MHE aisle lane between pallet blocks inside this zone (meters, e.g. 0, 1.7, 3.5, 3.8) */
  internalAisleWidth?: number;
  /** Number of pallet rows per block before inserting an internal aisle (default 2) */
  rowsPerBlock?: number;
  /** Direction of internal aisle strips inside the zone */
  aisleOrientation?: 'horizontal' | 'vertical';
  occupiedPP: number;
  mheType: MheType;
}

export interface MezzanineConfig {
  mezzanineType: 1 | 2;
  elevation: number;
  frameHeight: number;
  upperHeight: number;
  underFunction: 'storage' | 'kantin' | 'office' | 'operational' | 'restricted';
  underStorageType: StorageType;
  upperStorageType: StorageType;
  underUsableGround: boolean;
  underPP: number;
  upperPP: number;
  occupiedUnderPP: number;
  occupiedUpperPP: number;
}

export interface ColumnConfig {
  shape: 'square' | 'rectangle' | 'circle' | 'polygon';
  clearance: number; // meters around physical footprint
  exclusionType: 'structural' | 'non_usable';
  notes?: string;
}

export interface RoomConfig {
  usageFunction: 'operational' | 'storage' | 'commercial_office' | 'utility';
  temperatureC?: number;
  storageType?: StorageType;
  occupiedPct?: number;
}

export interface AisleConfig {
  mheType: MheType;
  direction: 'one_way' | 'two_way';
  isPedestrian: boolean;
  isTurningArea: boolean;
  restricted?: boolean;
}

export interface LayoutObjectProperties {
  spr?: SprRackConfig;
  shelving?: ShelvingConfig;
  nestainer?: NestainerConfig;
  floorStacking?: FloorStackingConfig;
  mezzanine?: MezzanineConfig;
  column?: ColumnConfig;
  room?: RoomConfig;
  aisle?: AisleConfig;
  storageType?: StorageType;
  billingMethod?: BillingMethod;
  layer?: string;
  notes?: string;
  color?: string;
  zoneCode?: string;
  /** Visual cargo style rendered in 2D and 3D storage objects */
  cargoVisualType?: CargoVisualType;
  /** Optional parent customer_area object ID when placed visually inside a fixed-lease customer zone */
  parentZoneId?: string;
}

export interface LayoutObject {
  id: string;
  siteId: string;
  warehouseId: string;
  buildingId: string;
  floorId: string;
  objectType: LayoutObjectType;
  name: string;
  x: number; // center X in meters
  y: number; // center Y in meters
  z: number; // base elevation in meters
  length: number; // X-axis size in meters
  width: number; // Y-axis size in meters
  height: number; // Z-axis height in meters
  rotation: number; // degrees
  geometryType: GeometryType;
  polygonPoints?: Point2D[]; // real-world meters (for polygon / path)
  status: ObjectStatus;
  customerId?: string;
  locked?: boolean;
  visible?: boolean;
  groupId?: string;
  properties: LayoutObjectProperties;
}

export interface LayoutVersion {
  id: string;
  siteId: string;
  warehouseId: string;
  floorId: string;
  versionNumber: number;
  label: string;
  status: 'draft' | 'published' | 'archived';
  remarks: string;
  createdBy: string;
  createdAt: string;
  publishedBy?: string;
  publishedAt?: string;
  snapshotBoundary: Point2D[];
  snapshotObjects: LayoutObject[];
  objectCount?: number;
  grossArea: number;
  netUsableArea: number;
}

export type SimulationStatus = 'draft' | 'presented' | 'ready_to_apply' | 'applied' | 'archived';

export interface LayoutSimulation {
  id: string;
  siteId: string;
  warehouseId: string;
  buildingId: string;
  floorId: string;
  name: string;
  prospectName: string;
  targetPeriod: string;
  status: SimulationStatus;
  notes: string;
  linkedOpportunityId?: string;
  linkedCustomerId?: string;
  simulatedBoundary: Point2D[];
  simulatedObjects: LayoutObject[];
  baselineNetUsableArea: number;
  baselineTotalPP: number;
  baselineAvailableSqm: number;
  baselineAvailablePP: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  appliedAt?: string;
  appliedBy?: string;
}

export interface Customer {
  id: string;
  code: string;
  name: string;
  businessType: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  picName: string;
  status: 'active' | 'prospect' | 'inactive';
  notes: string;
}

export interface CustomerAllocation {
  id: string;
  customerId: string;
  projectName: string;
  siteId: string;
  warehouseId: string;
  buildingId: string;
  floorId: string;
  zoneName: string;
  storageType: StorageType;
  handlingMethod: MheType;
  billingMethod: BillingMethod;
  billingPeriod: BillingPeriod;
  contractRate: number;
  minimumCharge?: number;
  freeDays?: number;
  contractedCapacity: number; // PP, m2, or m3 depending on billingMethod
  actualCapacity: number;
  reservedCapacity: number;
  effectiveHeight: number; // m for m3 billing
  polygonPoints: Point2D[];
  status: 'proposed' | 'reserved' | 'active' | 'completed';
  startDate: string;
  endDate: string;
  picName: string;
  notes?: string;
  /** Optional 2D LayoutObject ID this commercial allocation was synced from */
  sourceObjectId?: string;
  /** When true, commercial billing stays strictly locked to contractedCapacity (e.g. fixed 500 m² lease) regardless of internal visual arrangement */
  fixedBilling?: boolean;
}

export type OpportunityStage =
  | 'lead'
  | 'prospecting'
  | 'proposal'
  | 'negotiation'
  | 'reserved'
  | 'won'
  | 'lost';

export interface SalesOpportunity {
  id: string;
  prospectName: string;
  customerId?: string;
  siteId: string;
  warehouseId: string;
  storageType: StorageType;
  proposedCapacity: number;
  billingMethod: BillingMethod;
  estimatedRate: number;
  estimatedMonthlyRevenue: number;
  stage: OpportunityStage;
  salesPic: string;
  targetStart: string;
  notes: string;
}

export interface KaizenProject {
  id: string;
  code: string;
  siteId: string;
  warehouseId: string;
  title: string;
  problem: string;
  currentLayoutNote: string;
  proposedLayoutNote: string;
  improvement: string;
  capacityImpactPP: number;
  areaImpactSqm: number;
  revenueImpactMonthly: number;
  picName: string;
  status: 'proposed' | 'in_progress' | 'implemented' | 'verified';
  date: string;
}

export interface OperationalUpdate {
  id: string;
  siteId: string;
  warehouseId: string;
  floorId: string;
  date: string;
  occupiedPP: number;
  occupiedSqm: number;
  occupiedCbm: number;
  inboundPallets: number;
  outboundPallets: number;
  updatedBy: string;
  notes: string;
}

export interface CustomerPresentation {
  id: string;
  title: string;
  customerId: string;
  viewerEmail: string;
  siteId: string;
  warehouseId: string;
  floorId: string;
  proposedAllocationIds: string[];
  show2D: boolean;
  show3D: boolean;
  approved: boolean;
  approvedBy?: string;
  createdAt: string;
  notes: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  userId: string;
  userName: string;
  siteId?: string;
  warehouseId?: string;
  floorId?: string;
  objectId?: string;
  entityType: string;
  action: string;
  previousValue: string;
  newValue: string;
  remarks: string;
}

export interface AppUser {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  assignedSiteIds: string[];
  assignedCustomerId?: string;
  status: 'active' | 'inactive';
}

export type WarningSeverity = 'error' | 'warning' | 'info';

export interface GeometryWarning {
  id: string;
  code: string;
  severity: WarningSeverity;
  message: string;
  objectIds: string[];
  floorId: string;
  overridden?: boolean;
  overrideRemarks?: string;
}

export interface AreaBreakdownResult {
  floorId: string;
  grossFloorArea: number;
  boundaryPerimeter: number;
  structuralExclusionArea: number;
  columnClearanceArea: number;
  permanentNonUsableArea: number;
  netUsableFloorArea: number;
  operationalArea: number;
  aisleArea: number;
  storageFootprintArea: number;
  storageUsableArea: number;
  occupiedArea: number;
  reservedArea: number;
  blockedArea: number;
  restrictedArea: number;
  customerAllocatedArea: number;
  commerciallyAvailableArea: number;
  sharedArea: number;
  floorStackingArea: number;
  rackFootprintArea: number;
  shelvingFootprintArea: number;
  nestainerFootprintArea: number;
  acRoomStorageArea: number;
  mezzanineUpperArea: number;
  mezzanineUnderArea: number;
  combinedFloorArea: number;
  storageVolumeCbm: number;
  availableVolumeCbm: number;
  occupiedVolumeCbm: number;
  totalPP: number;
  occupiedPP: number;
  reservedPP: number;
  blockedPP: number;
  availablePP: number;
  sprPP: number;
  floorStackingPP: number;
  nestainerPP: number;
  mezzaninePP: number;
  warnings: GeometryWarning[];
  objectCalculations: Array<{
    objectId: string;
    name: string;
    objectType: LayoutObjectType;
    classification: string;
    footprintArea: number;
    volumeCbm: number;
    totalPP: number;
    availablePP: number;
  }>;
}
