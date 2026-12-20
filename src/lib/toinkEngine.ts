import type {
  CalcResult,
  DailyReport,
  FuelProduct,
  OilEntry,
  PriceEntry,
  Station,
  StationConfig,
  StationFeed,
  StockEntry,
} from '../types/toink.ts';
import { FUEL_PRODUCTS } from '../types/toink.ts';

export const sum = (arr: (number | undefined | null)[]): number =>
  arr.reduce<number>((acc, val) => acc + (Number(val) || 0), 0);

export const formatNum = (n: number | string | undefined | null, decimals = 2): string =>
  (Number(n) || 0).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

export const dateKey = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const todayKey = (): string => dateKey(new Date());

export const addDays = (str: string, n: number): string => {
  const d = new Date(`${str}T00:00`);
  d.setDate(d.getDate() + n);
  return dateKey(d);
};

export const sundayOf = (str: string): string => {
  const d = new Date(`${str}T00:00`);
  return addDays(str, -d.getDay());
};

export const formatDateShort = (d?: string): string =>
  d
    ? new Date(`${d}T00:00`).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : '';

export const formatDateLong = (d?: string): string =>
  d
    ? new Date(`${d}T00:00`).toLocaleDateString('en-US', {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        year: 'numeric',
      })
    : '';

export const formatAgo = (timestamp?: number): string => {
  if (!timestamp) return 'never';
  const seconds = Math.max(0, (Date.now() - timestamp) / 1000);
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`;
  return `${Math.floor(seconds / 86400)} d ago`;
};

export const osLabel = (v: number): 'Shortage' | 'Overage' | 'Balanced' => {
  if (v < -0.005) return 'Shortage';
  if (v > 0.005) return 'Overage';
  return 'Balanced';
};

export const DEFAULT_PUMP_ORDER: FuelProduct[] = ['Diesel', 'Super', 'Unleaded'];

export function getPumpOrder(order?: FuelProduct[]): FuelProduct[] {
  const valid = (Array.isArray(order) ? order : []).filter(
    (p, idx, arr): p is FuelProduct =>
      FUEL_PRODUCTS.includes(p) && arr.indexOf(p) === idx
  );
  for (const fallback of DEFAULT_PUMP_ORDER) {
    if (!valid.includes(fallback)) valid.push(fallback);
  }
  return valid;
}

export function latestPrices(prices: PriceEntry[]): PriceEntry {
  const sorted = [...(prices || [])].sort((a, b) => a.d.localeCompare(b.d));
  return sorted[sorted.length - 1] || { d: todayKey(), Diesel: 124.9, Unleaded: 90, Super: 91 };
}

export function calcReport(r: DailyReport): CalcResult {
  const pl = (r.pumps || []).map((p) => {
    const q = p.c === '' || p.c == null ? 0 : (Number(p.c) || 0) - (Number(p.o) || 0);
    return {
      l: (Number(p.sl) || 0) + q,
      a: (Number(p.sa) || 0) + q * p.pr,
    };
  });

  const byP: Record<FuelProduct, { l: number; a: number }> = {
    Diesel: { l: 0, a: 0 },
    Unleaded: { l: 0, a: 0 },
    Super: { l: 0, a: 0 },
  };

  (r.pumps || []).forEach((p, idx) => {
    if (byP[p.p]) {
      byP[p.p].l += pl[idx].l;
      byP[p.p].a += pl[idx].a;
    }
  });

  const liters = sum(pl.map((x) => x.l));
  const pump = sum(pl.map((x) => x.a));
  const oil = sum((r.oils || []).map((o) => (Number(o.sa) || 0) + o.q * o.pr));
  const recv = sum(
    [...(r.savedRecv || []), ...(r.recv || [])].map((e) => Number(e.a) || 0)
  );
  const disb =
    sum([...(r.savedDisbL || []), ...(r.disbL || [])].map((e) => Number(e.a) || 0)) +
    (Number(r.disb) || 0);
  const services =
    sum([...(r.savedOther || []), ...(r.other || [])].map((e) => Number(e.a) || 0)) +
    (Number(r.services) || 0);
  const charge = sum((r.chargeL || []).map((e) => Number(e.a) || 0)) + (Number(r.charge) || 0);
  const total = pump + oil + recv + services;
  const ded = charge + disb;
  const due = total - ded;
  const rem = sum(
    [...(r.savedRemit || []), ...(r.remit || [])].map((e) => Number(e.a) || 0)
  );

  return {
    pl,
    byP,
    liters,
    pump,
    oil,
    recv,
    services,
    total,
    charge,
    disb,
    ded,
    due,
    rem,
    os: rem - due,
  };
}

export function calcOilRow(o: OilEntry) {
  const b = o.b0 !== undefined ? o.b0 : o.b;
  const a = (Number(o.aa) || 0) + o.a;
  const q = (Number(o.sq) || 0) + o.q;
  const cq = (Number(o.scq) || 0) + o.cq;
  return {
    b,
    a,
    q,
    e: b + a - q - cq,
    amt: (Number(o.sa) || 0) + o.q * o.pr,
  };
}

export function calcStockRow(s: StockEntry | undefined, dayPumpLiters: number) {
  const safe = s || { b: 0, a: 0, e: 0 };
  const b = safe.b0 !== undefined ? Number(safe.b0) || 0 : Number(safe.b) || 0;
  const a = (Number(safe.aa) || 0) + (Number(safe.a) || 0);
  const e =
    safe.e !== '' && safe.e !== undefined && safe.e !== null
      ? Number(safe.e) || 0
      : safe.se !== undefined
        ? Number(safe.se) || 0
        : Number(safe.b) || 0;
  return {
    b,
    a,
    e,
    diff: b + a - dayPumpLiters - e,
  };
}

export const MAX_REPORTS_PER_DAY = 4;

export function reportDateOfKey(key: string): string {
  const idx = key.indexOf('#');
  return idx === -1 ? key : key.slice(0, idx);
}

export function reportNumberOfKey(key: string, report?: DailyReport): number {
  if (report?.reportNo && Number.isFinite(report.reportNo) && report.reportNo >= 1) {
    return report.reportNo;
  }
  const idx = key.indexOf('#');
  if (idx !== -1) {
    const parsed = Number(key.slice(idx + 1));
    if (Number.isFinite(parsed) && parsed >= 1) return parsed;
  }
  return 1;
}

export function makeReportKey(date: string, reportNo: number): string {
  return reportNo <= 1 ? date : `${date}#${reportNo}`;
}

export function compareReportKeys(a: string, b: string): number {
  const da = reportDateOfKey(a);
  const db = reportDateOfKey(b);
  if (da !== db) return da.localeCompare(db);
  return reportNumberOfKey(a) - reportNumberOfKey(b);
}

export function getReportsForDate(
  days: Record<string, DailyReport> | undefined,
  date: string
): { key: string; reportNo: number; report: DailyReport }[] {
  if (!days || !date) return [];
  return Object.entries(days)
    .filter(([key, report]) => Boolean(report) && (reportDateOfKey(key) === date || report.date === date))
    .map(([key, report]) => ({
      key,
      reportNo: reportNumberOfKey(key, report),
      report,
    }))
    .sort((a, b) => a.reportNo - b.reportNo);
}

export function getNextReportKeyForDate(
  days: Record<string, DailyReport> | undefined,
  date: string
): { key: string; reportNo: number } | null {
  const existing = getReportsForDate(days, date);
  const used = new Set(existing.map((item) => item.reportNo));
  for (let n = 1; n <= MAX_REPORTS_PER_DAY; n++) {
    if (!used.has(n)) {
      return { key: makeReportKey(date, n), reportNo: n };
    }
  }
  return null;
}

export interface ReportCompletionInfo {
  hasUnsavedPumps: boolean;
  unsavedCashCount: number;
  hasUnsavedOils: boolean;
  hasUnsavedStock: boolean;
  hasUnsavedWork: boolean;
  pumpSaved: boolean;
  cashSaved: boolean;
  stockSaved: boolean;
  oilSaved: boolean;
  hasAnyActivity: boolean;
  isFinished: boolean;
  missingLabels: string[];
  recommendedTab: 'pump' | 'cash' | 'oil' | 'stock';
}

export function inspectReportCompletion(report: DailyReport): ReportCompletionInfo {
  const hasUnsavedPumps = (report.pumps || []).some(
    (p) => p.c !== '' && p.c !== null && p.c !== undefined
  );
  const unsavedCashCount =
    (report.remit?.length || 0) +
    (report.recv?.length || 0) +
    (report.other?.length || 0) +
    (report.disbL?.length || 0);
  const hasUnsavedOils = (report.oils || []).some(
    (o) =>
      (o.e !== '' && o.e !== undefined && o.e !== null) ||
      (Number(o.a) || 0) > 0 ||
      (Number(o.q) || 0) > 0 ||
      (Number(o.cq) || 0) > 0
  );
  const hasUnsavedStock = FUEL_PRODUCTS.some((p) => {
    const v = report.stock?.[p]?.e;
    return v !== '' && v !== undefined && v !== null;
  });
  const hasUnsavedWork =
    hasUnsavedPumps || unsavedCashCount > 0 || hasUnsavedOils || hasUnsavedStock;

  const pumpSaved =
    (report.pumpH || []).length > 0 ||
    (report.pumps || []).some((p) => (Number(p.sl) || 0) > 0 || p.o0 !== undefined);
  const cashSaved =
    (report.savedRemit?.length || 0) +
      (report.savedRecv?.length || 0) +
      (report.savedOther?.length || 0) +
      (report.savedDisbL?.length || 0) >
    0;
  const stockSaved = Boolean(report.stockSaved);
  const oilSaved =
    (report.oilH || []).length > 0 ||
    (report.oils || []).some((o) => (Number(o.sa) || 0) > 0 || (Number(o.sq) || 0) > 0);

  const hasAnyActivity =
    pumpSaved ||
    cashSaved ||
    stockSaved ||
    oilSaved ||
    hasUnsavedWork ||
    Boolean((report.cashier || '').trim()) ||
    (report.chargeL?.length || 0) > 0;

  const isFinished =
    !hasAnyActivity ||
    (Boolean(report.completed) && !hasUnsavedWork) ||
    (!hasUnsavedWork && pumpSaved && cashSaved && stockSaved);

  const missingLabels: string[] = [];
  if (hasUnsavedPumps) missingLabels.push('Pump Meters (unsaved closing readings)');
  else if (!pumpSaved) missingLabels.push('Pump Meters (not saved yet)');

  if (unsavedCashCount > 0) {
    missingLabels.push(`Cash & Ledger (${unsavedCashCount} unsaved entr${unsavedCashCount === 1 ? 'y' : 'ies'})`);
  } else if (!cashSaved) {
    missingLabels.push('Cash & Ledger (not saved yet)');
  }

  if (hasUnsavedOils) missingLabels.push('Oil & Lubes (unsaved batch)');

  if (hasUnsavedStock) missingLabels.push('Fuel Stock (unsaved Ending Dip)');
  else if (!stockSaved) missingLabels.push('Fuel Stock (not saved yet)');

  let recommendedTab: 'pump' | 'cash' | 'oil' | 'stock' = 'pump';
  if (hasUnsavedPumps || !pumpSaved) recommendedTab = 'pump';
  else if (unsavedCashCount > 0 || !cashSaved) recommendedTab = 'cash';
  else if (hasUnsavedOils) recommendedTab = 'oil';
  else if (hasUnsavedStock || !stockSaved) recommendedTab = 'stock';

  return {
    hasUnsavedPumps,
    unsavedCashCount,
    hasUnsavedOils,
    hasUnsavedStock,
    hasUnsavedWork,
    pumpSaved,
    cashSaved,
    stockSaved,
    oilSaved,
    hasAnyActivity,
    isFinished,
    missingLabels,
    recommendedTab,
  };
}

export interface UnfinishedReportMatch {
  key: string;
  date: string;
  reportNo: number;
  report: DailyReport;
  completion: ReportCompletionInfo;
}

export function findUnfinishedPriorReport(
  days: Record<string, DailyReport> | undefined,
  referenceDate = todayKey()
): UnfinishedReportMatch | null {
  if (!days) return null;
  const minDate = addDays(referenceDate, -7);
  const sortedKeys = Object.keys(days).sort((a, b) => compareReportKeys(b, a));
  for (const key of sortedKeys) {
    const report = days[key];
    if (!report || report.demo) continue;
    const date = reportDateOfKey(key);
    if (date >= referenceDate || date < minDate) continue;
    const completion = inspectReportCompletion(report);
    if (completion.hasAnyActivity && !completion.isFinished) {
      return {
        key,
        date,
        reportNo: reportNumberOfKey(key, report),
        report,
        completion,
      };
    }
  }
  return null;
}

export function allFeedDates(stations: Station[] | undefined, feeds: Record<string, StationFeed> | undefined): string[] {
  const dates = new Set<string>();
  if (!Array.isArray(stations)) return [...dates];
  const safeFeeds = feeds || {};
  stations.forEach((s) => {
    if (!s || !s.code) return;
    const fd = safeFeeds[s.code];
    if (fd && fd.days) {
      Object.keys(fd.days).forEach((k) => dates.add(reportDateOfKey(k)));
    }
  });
  return [...dates].sort();
}

export function nextStationCode(stations: Station[]): string {
  let n = stations.length + 1;
  while (stations.some((s) => s.code === `STN-${n}`)) {
    n++;
  }
  return `STN-${n}`;
}

export function createBlankReport(
  station: Station,
  config: StationConfig,
  date: string
): DailyReport {
  const prices = latestPrices(config.prices);
  return {
    name: station.name,
    addr: station.addr,
    tin: station.tin,
    contact: station.phone || '',
    cashier: '',
    stockCn: '',
    shift: 'First',
    date,
    reportNo: 1,
    prep: station.mgr || config.mgr.name || '',
    pumps: [
      { p: 'Diesel', o: 0, c: '', pr: prices.Diesel, sl: 0 },
      { p: 'Diesel', o: 0, c: '', pr: prices.Diesel, sl: 0 },
      { p: 'Super', o: 0, c: '', pr: prices.Super, sl: 0 },
      { p: 'Super', o: 0, c: '', pr: prices.Super, sl: 0 },
      { p: 'Unleaded', o: 0, c: '', pr: prices.Unleaded, sl: 0 },
      { p: 'Unleaded', o: 0, c: '', pr: prices.Unleaded, sl: 0 },
    ],
    remit: [],
    recv: [],
    other: [],
    disbL: [],
    savedRemit: [],
    savedRecv: [],
    savedOther: [],
    savedDisbL: [],
    chargeL: [],
    pumpH: [],
    oilH: [],
    charge: 0,
    disb: 0,
    services: 0,
    nightOS: 0,
    oils: [
      { n: '2T BIG', b: 0, a: 0, q: 0, cq: 0, pr: 95 },
      { n: '2T SMALL', b: 0, a: 0, q: 0, cq: 0, pr: 54 },
      { n: 'BRAKE/CLUTCH FLUID 250 ml', b: 0, a: 0, q: 0, cq: 0, pr: 141 },
      { n: 'HELIX HX3 40 1LTR', b: 0, a: 0, q: 0, cq: 0, pr: 350 },
      { n: 'RIMULA R1 1LTR', b: 0, a: 0, q: 0, cq: 0, pr: 175 },
      { n: 'SPIRAX ATF', b: 0, a: 0, q: 0, cq: 0, pr: 210 },
    ],
    stock: {
      Diesel: { b: 0, a: 0, e: '' },
      Unleaded: { b: 0, a: 0, e: '' },
      Super: { b: 0, a: 0, e: '' },
    },
    disch: [],
  };
}

export function createNextDayReport(
  targetKeyOrDate: string,
  days: Record<string, DailyReport>,
  station: Station,
  config: StationConfig
): DailyReport {
  const targetDate = reportDateOfKey(targetKeyOrDate);
  const reportNo = reportNumberOfKey(targetKeyOrDate);
  const keys = Object.keys(days).sort(compareReportKeys);
  const prevKey =
    keys.filter((k) => compareReportKeys(k, targetKeyOrDate) < 0).pop() || keys[0];
  if (!prevKey) {
    return {
      ...createBlankReport(station, config, targetDate),
      reportNo,
    };
  }

  const prev = JSON.parse(JSON.stringify(days[prevKey])) as DailyReport;
  const prices = latestPrices(config.prices);

  prev.date = targetDate;
  prev.reportNo = reportNo;
  prev.shift = reportNo === 2 ? 'Second' : reportNo === 3 ? 'Night' : 'First';
  prev.name = station.name;
  prev.addr = station.addr;
  prev.tin = station.tin;
  prev.cashier = '';
  prev.stockCn = '';
  delete prev.demo;
  delete prev.completed;
  delete prev.completedAt;

  prev.pumps = (prev.pumps || []).map((x) => ({
    p: x.p,
    o: x.c === '' || x.c == null ? Number(x.o) || 0 : Number(x.c) || 0,
    c: '',
    pr: prices[x.p] || x.pr,
    sl: 0,
  }));

  prev.remit = [];
  prev.recv = [];
  prev.other = [];
  prev.disbL = [];
  prev.savedRemit = [];
  prev.savedRecv = [];
  prev.savedOther = [];
  prev.savedDisbL = [];
  prev.chargeL = [];
  prev.pumpH = [];
  prev.oilH = [];
  prev.charge = 0;
  prev.disb = 0;
  prev.services = 0;
  prev.nightOS = 0;
  prev.disch = [];
  prev.stockSaved = false;

  prev.oils = (prev.oils || []).map((o) => {
    const closing = calcOilRow(o).e;
    return {
      n: o.n,
      b: closing,
      a: 0,
      q: 0,
      cq: 0,
      pr: o.pr,
    };
  });

  FUEL_PRODUCTS.forEach((p) => {
    const closing = calcStockRow(prev.stock?.[p], 0).e;
    prev.stock[p] = { b: closing, a: 0, e: '' };
  });

  return prev;
}

export function createSampleReport(station: Station, config: StationConfig, date = todayKey()): DailyReport {
  return {
    name: station.name,
    addr: station.addr,
    tin: station.tin,
    contact: station.phone || '(000)-000-0000',
    cashier: config.cashiers[0] || station.mgr || 'Analyn D Dela Cruz',
    shift: 'First',
    date,
    prep: station.mgr || config.mgr.name || 'Ariel D. Canoy',
    pumps: (
      [
        ['Diesel', 223515.52, 223097.67, 124.9],
        ['Diesel', 93177.51, 93034.89, 124.9],
        ['Super', 151830.25, 151714.48, 91],
        ['Super', 81105.88, 81043.72, 91],
        ['Super', 263399.17, 263184.14, 91],
        ['Super', 110663.74, 110567.82, 91],
        ['Unleaded', 178707.2, 178526.89, 90],
        ['Unleaded', 92284.15, 92191.94, 90],
        ['Unleaded', 315337.82, 314996.36, 90],
        ['Unleaded', 117592.48, 117471.63, 90],
      ] as [FuelProduct, number, number, number][]
    ).map((p) => ({ p: p[0], c: p[1], o: p[2], pr: p[3], sl: 0 })),
    remit: [42897, 32000, 14336, 22000, 27000, 42805, 320, 1055, 5110].map((a) => ({
      a,
      cn: config.cashiers[0] || 'Analyn D Dela Cruz',
      m: '',
      t: '',
      d: date,
    })),
    recv: [320, 1055, 5110].map((a) => ({
      a,
      cn: config.cashiers[0] || 'Analyn D Dela Cruz',
      m: '',
      t: '',
      d: date,
    })),
    other: [],
    disbL: [],
    chargeL: [],
    pumpH: [],
    oilH: [],
    charge: 0,
    disb: 0,
    services: 0,
    nightOS: -279.55,
    oils: (
      [
        ['2T BIG', 0, 0, 0, 0, 95],
        ['2T SMALL', 54, 0, 0, 0, 54],
        ['BRAKE/CLUTCH FLUID 250 ml', 50, 0, 1, 0, 141],
        ['HELIX HX3 40 1LTR', 14, 0, 0, 0, 350],
        ['HELIX HX3-20-50 1LTR', 18, 0, 0, 0, 280],
        ['RIMULA R1 1LTR', 65, 0, 3, 0, 175],
        ['SPIRAX ATF', 21, 0, 0, 0, 210],
      ] as [string, number, number, number, number, number][]
    ).map((o) => ({ n: o[0], b: o[1], a: o[2], q: o[3], cq: o[4], pr: o[5] })),
    stock: {
      Diesel: { b: 3719, a: 0, e: 3242 },
      Unleaded: { b: 2890, a: 2000, e: 4309 },
      Super: { b: 2882, a: 2000, e: 4494 },
    },
    disch: [
      { p: 'Unleaded', q: 2000, c: 30 },
      { p: 'Super', q: 2000, c: 30 },
    ],
  };
}
