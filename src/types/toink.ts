export type FuelProduct = 'Diesel' | 'Unleaded' | 'Super';

export const FUEL_PRODUCTS: readonly FuelProduct[] = ['Diesel', 'Unleaded', 'Super'];

export interface PumpReading {
  p: FuelProduct;
  o: number;
  o0?: number;
  c: number | string;
  pr: number;
  sl?: number;
  sa?: number;
}

export interface StockEntry {
  b: number;
  b0?: number;
  a: number;
  aa?: number;
  e: number | '';
  se?: number;
  sp?: number;
}

export interface LedgerEntry {
  d: string;
  t: string;
  cn: string;
  shift?: string;
  a: number;
  m?: string;
}

export interface DisbItem {
  n: string;
  q: number;
  u: string;
  p: number;
  dc: number;
  a: number;
}

export interface DisbEntry {
  d: string;
  t: string;
  cn: string;
  shift?: string;
  items: DisbItem[];
  a: number;
}

export interface OilEntry {
  n: string;
  b: number;
  b0?: number;
  a: number;
  aa?: number;
  q: number;
  sq?: number;
  cq: number;
  scq?: number;
  pr: number;
  sa?: number;
  e?: number | '';
}

export interface ChargeEntry {
  id?: string;
  d: string;
  cu: string;
  inv: string;
  q: number | string;
  pt: string;
  a: number;
  cn?: string;
  t?: string;
  kind?: string;
  prod?: FuelProduct;
  lit?: number;
  pr?: number;
}

export interface DischEntry {
  p: FuelProduct;
  q: number;
  c: number;
  dr?: string;
}

export interface PumpHistoryEntry {
  d: string;
  t: string;
  cn: string;
  l: number;
  a: number;
}

export interface OilHistoryEntry {
  d: string;
  t: string;
  cn: string;
  items: string;
  amt: number;
}

export interface DailyReport {
  name?: string;
  addr?: string;
  tin?: string;
  contact?: string;
  cashier: string;
  shift: string;
  date: string;
  reportNo?: number;
  prep: string;
  pumps: PumpReading[];
  remit?: LedgerEntry[];
  recv?: LedgerEntry[];
  other?: LedgerEntry[];
  disbL?: DisbEntry[];
  savedRemit?: LedgerEntry[];
  savedRecv?: LedgerEntry[];
  savedOther?: LedgerEntry[];
  savedDisbL?: DisbEntry[];
  disb?: number;
  chargeL?: ChargeEntry[];
  charge?: number;
  oils?: OilEntry[];
  stock: Record<FuelProduct, StockEntry>;
  disch?: DischEntry[];
  pumpH?: PumpHistoryEntry[];
  oilH?: OilHistoryEntry[];
  nightOS?: number;
  services?: number;
  stockCn?: string;
  stockSaved?: boolean;
  completed?: boolean;
  completedAt?: number;
  demo?: boolean;
}

export interface SoaEntry {
  c: string;
  d: string;
  r: string;
  ch: number;
  pd: number;
  ref?: string;
}

export interface PriceEntry {
  d: string;
  Diesel: number;
  Unleaded: number;
  Super: number;
}

export interface ConnectionGuardSettings {
  detectLag: boolean;
  detectLogout: boolean;
  idleAutoLogoutMinutes: number;
}

export interface StationConfig {
  code: string;
  cap: number;
  cashiers: string[];
  drivers: string[];
  customers: string[];
  mgr: {
    name: string;
    pos: string;
    phone: string;
    email: string;
  };
  soa: SoaEntry[];
  prices: PriceEntry[];
  pumpOrder?: FuelProduct[];
  guard?: ConnectionGuardSettings;
  linkedGmail?: string;
}

export interface DeveloperMessage {
  id: string;
  subject: string;
  body: string;
  targetMode: 'all' | 'one';
  targetCode?: string;
  targetName?: string;
  targetGmail?: string;
  senderGmail?: string;
  createdAt: number;
}

export interface DeveloperStationSummary {
  id: string;
  code: string;
  name: string;
  mgr: string;
  user?: string;
  linkedGmail: string;
  cashierCount: number;
  driverCount: number;
  reportCount: number;
  demo?: boolean;
  updated?: number;
  gmailUseDatabase?: boolean;
}

export interface DeveloperAdminAccount {
  id: string;
  businessName: string;
  username: string;
  createdAt: number;
  stationIds: string[];
}

export interface DeveloperOverviewPayload {
  counts: {
    admins: number;
    stations: number;
    users: number;
    stationAccounts: number;
    cashiers: number;
    linkedGmails: number;
    reports: number;
  };
  developerGmail: string;
  gmailUseDatabase: boolean;
  stations: DeveloperStationSummary[];
  messages: DeveloperMessage[];
  admins: DeveloperAdminAccount[];
}

export interface Station {
  id: string;
  name: string;
  addr: string;
  tin: string;
  mgr: string;
  phone: string;
  code: string;
  user?: string;
}

export interface StationFeed {
  code: string;
  name?: string;
  addr?: string;
  tin?: string;
  mgr?: {
    name?: string;
    phone?: string;
  };
  cap?: number;
  prices?: PriceEntry[];
  updated?: number;
  days: Record<string, DailyReport>;
  live?: boolean;
  demo?: boolean;
}

export interface AdminProfile {
  id?: string;
  businessName: string;
  username?: string;
  isOwner: boolean;
  stationIds?: string[];
}

export interface AdminStatePayload {
  stations: Station[];
  feeds: Record<string, StationFeed>;
  stationLink: string;
  adminProfile?: AdminProfile;
}

export interface StationWorkspacePayload {
  station: Station;
  config: StationConfig;
  days: Record<string, DailyReport>;
  activeDate: string;
  updated?: number;
  devMessages?: DeveloperMessage[];
  gmailUseDatabase?: boolean;
}

export interface PumpLineCalc {
  l: number;
  a: number;
}

export interface CalcResult {
  pl: PumpLineCalc[];
  byP: Record<FuelProduct, { l: number; a: number }>;
  liters: number;
  pump: number;
  oil: number;
  recv: number;
  services: number;
  total: number;
  charge: number;
  disb: number;
  ded: number;
  due: number;
  rem: number;
  os: number;
}
