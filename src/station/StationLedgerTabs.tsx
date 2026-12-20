import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Download,
  LogOut,
  Mail,
  Printer,
  RefreshCw,
  Save,
  ShieldCheck,
  Unlink,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  addDays,
  calcReport,
  formatDateShort,
  formatNum,
  getPumpOrder,
  getReportsForDate,
  latestPrices,
  sum,
  sundayOf,
  todayKey,
} from '../lib/toinkEngine';
import {
  getLocalStationGmail,
  setLocalStationGmail,
} from '../lib/gmailStorageRule';
import type { ConnectionStatusInfo } from '../lib/sessionGuard';
import type {
  ChargeEntry,
  ConnectionGuardSettings,
  DailyReport,
  FuelProduct,
  PumpReading,
  Station,
  StationConfig,
} from '../types/toink';
import { FUEL_PRODUCTS } from '../types/toink';
import { ButtonThemeSelector } from '../components/ButtonThemeSelector';
import { AnimatedNumber } from './AnimatedNumber';

/* ============================================================================
   1. CHARGE SALES TAB (SYNCED TO SOA)
============================================================================ */
interface StationChargeTabProps {
  config: StationConfig;
  report: DailyReport;
  onUpdateReport: (next: DailyReport) => void;
  onUpdateConfig: (next: StationConfig) => void;
}

export function StationChargeTab({
  config,
  report,
  onUpdateReport,
  onUpdateConfig,
}: StationChargeTabProps) {
  const prices = latestPrices(config.prices);
  const [customer, setCustomer] = useState(config.customers[0] || '');
  const [inv, setInv] = useState('');
  const [prod, setProd] = useState<FuelProduct>('Diesel');
  const [liters, setLiters] = useState('');
  const [amount, setAmount] = useState('');
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [confirmDeleteIdx, setConfirmDeleteIdx] = useState<number | null>(null);

  const unitPrice = prices[prod] || 0;
  const charges = report.chargeL || [];
  const calc = calcReport(report);

  const handleProductChange = (nextProd: FuelProduct) => {
    setProd(nextProd);
    const pr = prices[nextProd] || 0;
    const litVal = Number(liters);
    if (litVal > 0) {
      setAmount((litVal * pr).toFixed(2));
    }
  };

  const handleLitersChange = (val: string) => {
    setLiters(val);
    const num = Number(val);
    if (!Number.isNaN(num) && val !== '') {
      setAmount((num * unitPrice).toFixed(2));
    } else {
      setAmount('');
    }
  };

  const handleAmountChange = (val: string) => {
    setAmount(val);
    const num = Number(val);
    if (!Number.isNaN(num) && val !== '' && unitPrice > 0) {
      setLiters((num / unitPrice).toFixed(3));
    } else {
      setLiters('');
    }
  };

  const handleSaveCharge = (e: React.FormEvent) => {
    e.preventDefault();
    const cu = customer.trim();
    const amt = Number(amount) || 0;
    const lit = Number(liters) || 0;
    if (!cu || amt <= 0) return;

    const existing = editingIdx !== null ? charges[editingIdx] : undefined;
    const entryId = existing?.id || `chg_${Date.now().toString(36)}`;
    const pt = `${prod} @ ${formatNum(unitPrice)}`;
    const entry: ChargeEntry = {
      id: entryId,
      d: report.date,
      cu,
      inv: inv.trim() || 'CHG',
      q: lit > 0 ? lit.toFixed(2) : '',
      pt,
      a: amt,
      cn: report.cashier,
      t: new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
      kind: 'fuel',
      prod,
      lit,
      pr: unitPrice,
    };

    const nextCharges = [...charges];
    if (editingIdx !== null && nextCharges[editingIdx]) {
      nextCharges[editingIdx] = entry;
    } else {
      nextCharges.push(entry);
    }

    const nextCustomers = config.customers.includes(cu)
      ? config.customers
      : [...config.customers, cu];

    const soaList = [...(config.soa || [])];
    const soaIdx = soaList.findIndex((s) => s.ref && s.ref === entryId);
    const soaRecord = {
      c: cu,
      d: report.date,
      r: `INV ${entry.inv} · ${pt}`,
      ch: amt,
      pd: 0,
      ref: entryId,
    };
    if (soaIdx >= 0) soaList[soaIdx] = soaRecord;
    else soaList.push(soaRecord);

    onUpdateConfig({ ...config, customers: nextCustomers, soa: soaList });
    onUpdateReport({ ...report, chargeL: nextCharges });

    setInv('');
    setLiters('');
    setAmount('');
    setEditingIdx(null);
  };

  const handleDelete = (idx: number) => {
    const target = charges[idx];
    const nextCharges = charges.filter((_, i) => i !== idx);
    let nextSoa = config.soa || [];
    if (target?.id) {
      nextSoa = nextSoa.filter((s) => s.ref !== target.id);
    }
    onUpdateConfig({ ...config, soa: nextSoa });
    onUpdateReport({ ...report, chargeL: nextCharges });
    setConfirmDeleteIdx(null);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[360px_1fr] gap-6 items-start">
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <h2 className="text-base font-bold text-[#b91c1c] mb-4">
          {editingIdx !== null ? 'Edit charge invoice' : 'Record fuel charge sale'}
        </h2>
        <form onSubmit={handleSaveCharge} className="space-y-3.5">
          <label className="block text-xs font-medium text-slate-700">
            Customer name
            <input
              type="text"
              list="toink-charge-customers"
              required
              value={customer}
              onChange={(e) => setCustomer(e.target.value)}
              placeholder="Customer or company"
              className="mt-1 w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
            />
            <datalist id="toink-charge-customers">
              {config.customers.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </label>

          <label className="block text-xs font-medium text-slate-700">
            Invoice number
            <input
              type="text"
              value={inv}
              onChange={(e) => setInv(e.target.value)}
              placeholder="e.g. 1045"
              className="mt-1 w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
            />
          </label>

          <label className="block text-xs font-medium text-slate-700">
            Fuel product (₱{formatNum(unitPrice)} / L)
            <select
              value={prod}
              onChange={(e) => handleProductChange(e.target.value as FuelProduct)}
              className="mt-1 w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
            >
              {FUEL_PRODUCTS.map((p) => (
                <option key={p} value={p}>
                  {p} (₱{formatNum(prices[p])})
                </option>
              ))}
            </select>
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs font-medium text-slate-700">
              Liters
              <input
                type="number"
                step="0.001"
                value={liters}
                onChange={(e) => handleLitersChange(e.target.value)}
                placeholder="0.00"
                className="mt-1 w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
              />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Amount (₱)
              <input
                type="number"
                step="0.01"
                required
                value={amount}
                onChange={(e) => handleAmountChange(e.target.value)}
                placeholder="0.00"
                className="mt-1 w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
              />
            </label>
          </div>

          <div className="flex items-center gap-2 pt-1">
            <button
              type="submit"
              className="px-4 py-2 text-sm font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] cursor-pointer"
            >
              {editingIdx !== null ? 'Update charge' : 'Save charge sale'}
            </button>
            {editingIdx !== null && (
              <button
                type="button"
                onClick={() => {
                  setEditingIdx(null);
                  setInv('');
                  setLiters('');
                  setAmount('');
                }}
                className="px-3.5 py-2 text-sm font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
            )}
          </div>
          <p className="text-xs text-slate-500">
            Saving a charge invoice automatically posts it to the customer&apos;s SOA ledger.
          </p>
        </form>
      </section>

      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
          <div>
            <h2 className="text-base font-bold text-[#b91c1c]">Charge Sales Invoices</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Cashier: <strong className="text-slate-800">{report.cashier || '—'}</strong>
            </p>
          </div>
          <span className="text-sm font-bold font-mono text-slate-900">
            Total: <AnimatedNumber value={calc.charge} prefix="₱" />
          </span>
        </div>

        {charges.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[540px] text-sm border-collapse tabular-nums">
              <thead>
                <tr className="border-b-2 border-slate-900 text-xs text-slate-600">
                  <th className="py-2 pr-2 text-left">CUSTOMER</th>
                  <th className="py-2 px-2 text-left">INVOICE</th>
                  <th className="py-2 px-2 text-right">QTY</th>
                  <th className="py-2 px-2 text-left">PARTICULARS</th>
                  <th className="py-2 px-2 text-right">AMOUNT</th>
                  <th className="py-2 pl-2 text-right">ACTIONS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {charges.map((e, idx) => (
                  <tr key={idx}>
                    <td className="py-2 pr-2 font-medium text-slate-900">{e.cu}</td>
                    <td className="py-2 px-2 font-mono">{e.inv}</td>
                    <td className="py-2 px-2 text-right font-mono">
                      {typeof e.q === 'number' ? (
                        <AnimatedNumber value={e.q} decimals={0} />
                      ) : !Number.isNaN(Number(e.q)) && String(e.q).trim() !== '' ? (
                        <AnimatedNumber value={Number(e.q)} decimals={0} />
                      ) : (
                        e.q
                      )}
                    </td>
                    <td className="py-2 px-2 text-slate-600">{e.pt}</td>
                    <td className="py-2 px-2 text-right font-mono font-semibold">
                      <AnimatedNumber value={e.a} prefix="₱" />
                    </td>
                    <td className="py-2 pl-2 text-right whitespace-nowrap">
                      {confirmDeleteIdx === idx ? (
                        <span className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleDelete(idx)}
                            className="px-2 py-1 text-xs font-semibold text-white bg-[#dc2626] rounded cursor-pointer"
                          >
                            Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteIdx(null)}
                            className="px-2 py-1 text-xs font-semibold text-slate-600 border border-slate-300 rounded cursor-pointer"
                          >
                            Cancel
                          </button>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingIdx(idx);
                              setCustomer(e.cu);
                              setInv(e.inv);
                              if (e.prod) setProd(e.prod);
                              setLiters(String(e.lit || e.q || ''));
                              setAmount(String(e.a));
                            }}
                            className="text-xs font-semibold text-[#b91c1c] hover:underline cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteIdx(idx)}
                            className="text-xs font-semibold text-[#b91c1c] hover:underline cursor-pointer"
                          >
                            Remove
                          </button>
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-slate-500">No charge sales invoices recorded today.</p>
        )}
      </section>
    </div>
  );
}

/* ============================================================================
   2. WEEKLY REPORT TAB
============================================================================ */
interface StationWeekTabProps {
  station: Station;
  days: Record<string, DailyReport>;
  activeDate: string;
  onOpenDay: (date: string) => void;
}

export function StationWeekTab({
  station,
  days,
  activeDate,
  onOpenDay,
}: StationWeekTabProps) {
  const [weekStart, setWeekStart] = useState<string>(() => sundayOf(activeDate || todayKey()));
  const weekEnd = addDays(weekStart, 6);

  const weekDays = useMemo(() => {
    return Array.from({ length: 7 }, (_, i) => {
      const k = addDays(weekStart, i);
      const list = getReportsForDate(days, k);
      if (!list.length) {
        return { date: k, report: undefined, reports: [] as DailyReport[], calc: null };
      }
      const calcs = list.map((x) => calcReport(x.report));
      const byP: Record<FuelProduct, { l: number; a: number }> = {
        Diesel: {
          l: sum(calcs.map((c) => c.byP.Diesel.l)),
          a: sum(calcs.map((c) => c.byP.Diesel.a)),
        },
        Unleaded: {
          l: sum(calcs.map((c) => c.byP.Unleaded.l)),
          a: sum(calcs.map((c) => c.byP.Unleaded.a)),
        },
        Super: {
          l: sum(calcs.map((c) => c.byP.Super.l)),
          a: sum(calcs.map((c) => c.byP.Super.a)),
        },
      };
      const firstCalc = calcs[0];
      return {
        date: k,
        report: list[list.length - 1].report,
        reports: list.map((x) => x.report),
        calc: {
          ...firstCalc,
          byP,
          liters: sum(calcs.map((c) => c.liters)),
          total: sum(calcs.map((c) => c.total)),
          due: sum(calcs.map((c) => c.due)),
          rem: sum(calcs.map((c) => c.rem)),
          os: sum(calcs.map((c) => c.os)),
        },
      };
    });
  }, [weekStart, days]);

  const savedDays = weekDays.filter((x) => x.report && x.calc);
  const totalSales = sum(savedDays.map((x) => x.calc!.total));
  const totalLiters = sum(savedDays.map((x) => x.calc!.liters));
  const totalDue = sum(savedDays.map((x) => x.calc!.due));
  const totalOs = sum(savedDays.map((x) => x.calc!.os));

  const byProduct = useMemo(() => {
    const map: Record<FuelProduct, { l: number; a: number }> = {
      Diesel: { l: 0, a: 0 },
      Unleaded: { l: 0, a: 0 },
      Super: { l: 0, a: 0 },
    };
    savedDays.forEach((d) => {
      FUEL_PRODUCTS.forEach((p) => {
        map[p].l += d.calc!.byP[p].l;
        map[p].a += d.calc!.byP[p].a;
      });
    });
    return map;
  }, [savedDays]);

  const weeklyDisch = useMemo(() => {
    return weekDays.flatMap((d) =>
      (d.reports || (d.report ? [d.report] : [])).flatMap((r) =>
        (r.disch || []).map((x) => ({ ...x, date: d.date }))
      )
    );
  }, [weekDays]);

  return (
    <div className="space-y-6">
      <section className="no-print bg-white border border-slate-200 rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-[#b91c1c]">Weekly Summary</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {station.name} · {formatDateShort(weekStart)} to {formatDateShort(weekEnd)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setWeekStart(addDays(weekStart, -7))}
            className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-[#b91c1c] bg-white border border-red-300 rounded-lg hover:bg-red-50 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
            Previous
          </button>
          <button
            type="button"
            onClick={() => setWeekStart(sundayOf(todayKey()))}
            className="px-3 py-2 text-xs font-semibold text-[#b91c1c] bg-white border border-red-300 rounded-lg hover:bg-red-50 cursor-pointer"
          >
            This week
          </button>
          <button
            type="button"
            onClick={() => setWeekStart(addDays(weekStart, 7))}
            className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-[#b91c1c] bg-white border border-red-300 rounded-lg hover:bg-red-50 cursor-pointer"
          >
            Next
            <ChevronRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            Print
          </button>
        </div>
      </section>

      <article className="print-sheet bg-white border border-slate-200 rounded-xl p-6 space-y-6">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pb-4 border-b border-slate-100">
          <div className="station-kpi-widget min-w-0 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
            <div className="text-xs text-slate-500 truncate">Weekly total sales</div>
            <div className="text-lg font-bold text-[#b91c1c] font-mono tabular-nums">
              <AnimatedNumber value={totalSales} prefix="₱" autoFit />
            </div>
          </div>
          <div className="station-kpi-widget min-w-0 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
            <div className="text-xs text-slate-500 truncate">Weekly liters sold</div>
            <div className="text-lg font-bold text-[#b91c1c] font-mono tabular-nums">
              <AnimatedNumber value={totalLiters} decimals={2} suffix=" L" autoFit />
            </div>
          </div>
          <div className="station-kpi-widget min-w-0 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
            <div className="text-xs text-slate-500 truncate">Cash for remittance</div>
            <div className="text-lg font-bold text-slate-900 font-mono tabular-nums">
              <AnimatedNumber value={totalDue} prefix="₱" autoFit />
            </div>
          </div>
          <div className="station-kpi-widget min-w-0 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
            <div className="text-xs text-slate-500 truncate">Weekly over / short</div>
            <div
              className={`text-lg font-bold font-mono tabular-nums ${
                totalOs < -0.005 ? 'text-[#b91c1c]' : 'text-slate-900'
              }`}
            >
              <AnimatedNumber value={totalOs} prefix="₱" autoFit />
            </div>
          </div>
        </div>

        <div>
          <h3 className="text-sm font-bold italic text-[#b91c1c] mb-2">FUEL SALES BY PRODUCT</h3>
          <table className="w-full text-sm border-collapse tabular-nums">
            <thead>
              <tr className="border-b-2 border-slate-900 text-xs text-slate-600">
                <th className="py-2 text-left">PRODUCT</th>
                <th className="py-2 text-right">LITERS SOLD</th>
                <th className="py-2 text-right">TOTAL AMOUNT</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 font-mono text-[13px]">
              {FUEL_PRODUCTS.map((p) => (
                <tr key={p}>
                  <td className="py-2 font-sans font-medium">{p}</td>
                  <td className="py-2 text-right">
                    <AnimatedNumber value={byProduct[p].l} decimals={3} />
                  </td>
                  <td className="py-2 text-right">
                    <AnimatedNumber value={byProduct[p].a} prefix="₱" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div>
          <h3 className="text-sm font-bold italic text-[#b91c1c] mb-2">SALES BY DAY</h3>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-sm border-collapse tabular-nums">
              <thead>
                <tr className="border-b-2 border-slate-900 text-xs text-slate-600">
                  <th className="py-2 text-left">DATE</th>
                  <th className="py-2 text-right">LITERS</th>
                  <th className="py-2 text-right">SALES</th>
                  <th className="py-2 text-right">TO REMIT</th>
                  <th className="py-2 text-right">REMITTED</th>
                  <th className="py-2 text-right">OVER / SHORT</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 font-mono text-[13px]">
                {weekDays.map((d) => (
                  <tr
                    key={d.date}
                    onClick={() => d.report && onOpenDay(d.date)}
                    className={d.report ? 'hover:bg-slate-50 cursor-pointer' : 'opacity-50'}
                  >
                    <td className="py-2 font-sans text-slate-900">{formatDateShort(d.date)}</td>
                    <td className="py-2 text-right">
                      {d.calc ? <AnimatedNumber value={d.calc.liters} decimals={2} /> : '—'}
                    </td>
                    <td className="py-2 text-right">
                      {d.calc ? <AnimatedNumber value={d.calc.total} prefix="₱" /> : 'No report'}
                    </td>
                    <td className="py-2 text-right">
                      {d.calc ? <AnimatedNumber value={d.calc.due} prefix="₱" /> : '—'}
                    </td>
                    <td className="py-2 text-right">
                      {d.calc ? <AnimatedNumber value={d.calc.rem} prefix="₱" /> : '—'}
                    </td>
                    <td
                      className={`py-2 text-right ${
                        d.calc && d.calc.os < -0.005 ? 'text-[#b91c1c]' : ''
                      }`}
                    >
                      {d.calc ? <AnimatedNumber value={d.calc.os} prefix="₱" /> : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div>
          <h3 className="text-sm font-bold italic text-[#b91c1c] mb-2">
            WEEKLY DISCHARGE FUEL DELIVERIES
          </h3>
          {weeklyDisch.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[480px] text-sm border-collapse tabular-nums">
                <thead>
                  <tr className="border-b-2 border-slate-900 text-xs text-slate-600">
                    <th className="py-2 text-left">DATE</th>
                    <th className="py-2 text-left">PRODUCT</th>
                    <th className="py-2 text-right">QTY (L)</th>
                    <th className="py-2 text-right">COST</th>
                    <th className="py-2 text-left">DRIVER</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 font-mono text-[13px]">
                  {weeklyDisch.map((x, idx) => (
                    <tr key={idx}>
                      <td className="py-2 font-sans">{formatDateShort(x.date)}</td>
                      <td className="py-2 font-sans">{x.p}</td>
                      <td className="py-2 text-right">
                        <AnimatedNumber value={x.q} decimals={2} />
                      </td>
                      <td className="py-2 text-right">
                        <AnimatedNumber value={x.q * x.c} prefix="₱" />
                      </td>
                      <td className="py-2 font-sans">{x.dr || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm text-slate-500">No fuel deliveries recorded in this week.</p>
          )}
        </div>
      </article>
    </div>
  );
}

/* ============================================================================
   3. STATEMENT OF ACCOUNT (SOA) TAB
============================================================================ */
interface StationSoaTabProps {
  station: Station;
  config: StationConfig;
  onUpdateConfig: (next: StationConfig) => void;
}

export function StationSoaTab({ station, config, onUpdateConfig }: StationSoaTabProps) {
  const [newCustomer, setNewCustomer] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState(config.customers[0] || '');
  const [soaDate, setSoaDate] = useState(todayKey());
  const [soaRef, setSoaRef] = useState('');
  const [soaType, setSoaType] = useState<'paid' | 'charge'>('paid');
  const [soaAmt, setSoaAmt] = useState('');

  const customerSummary = useMemo(() => {
    const names = [...new Set([...config.customers, ...(config.soa || []).map((x) => x.c)])];
    return names.map((c) => {
      const rows = (config.soa || []).filter((x) => x.c === c);
      const charged = sum(rows.map((x) => x.ch));
      const paid = sum(rows.map((x) => x.pd));
      return { name: c, charged, paid, balance: charged - paid };
    });
  }, [config.customers, config.soa]);

  const activeSoaRows = useMemo(
    () => (config.soa || []).filter((x) => x.c === selectedCustomer),
    [config.soa, selectedCustomer]
  );

  return (
    <div className="space-y-6">
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <h2 className="text-base font-bold text-[#b91c1c]">Customer Accounts (SOA)</h2>
        <form
          data-guide="soa-add-customer"
          onSubmit={(e) => {
            e.preventDefault();
            const name = newCustomer.trim();
            if (!name || config.customers.includes(name)) return;
            onUpdateConfig({ ...config, customers: [...config.customers, name] });
            setSelectedCustomer(name);
            setNewCustomer('');
          }}
          className="flex flex-wrap gap-2"
        >
          <input
            type="text"
            value={newCustomer}
            onChange={(e) => setNewCustomer(e.target.value)}
            placeholder="Register new customer name"
            className="flex-1 min-w-[220px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
          />
          <button
            type="submit"
            className="px-4 py-2 text-sm font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] cursor-pointer"
          >
            Add customer
          </button>
        </form>

        {customerSummary.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[460px] text-sm border-collapse tabular-nums">
              <thead>
                <tr className="border-b-2 border-slate-900 text-xs text-slate-600">
                  <th className="py-2 text-left">CUSTOMER</th>
                  <th className="py-2 text-right">CHARGED</th>
                  <th className="py-2 text-right">PAID</th>
                  <th className="py-2 text-right">BALANCE</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {customerSummary.map((row) => (
                  <tr
                    key={row.name}
                    onClick={() => setSelectedCustomer(row.name)}
                    className={`cursor-pointer ${
                      selectedCustomer === row.name ? 'bg-slate-100 font-semibold' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="py-2 text-slate-900">{row.name}</td>
                    <td className="py-2 text-right font-mono">
                      <AnimatedNumber value={row.charged} prefix="₱" />
                    </td>
                    <td className="py-2 text-right font-mono">
                      <AnimatedNumber value={row.paid} prefix="₱" />
                    </td>
                    <td className="py-2 text-right font-mono font-bold text-[#b91c1c]">
                      <AnimatedNumber value={row.balance} prefix="₱" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-slate-500">No SOA customers registered yet.</p>
        )}
      </section>

      {selectedCustomer && (
        <section className="print-sheet bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-[#b91c1c]">
                Statement of Account — {selectedCustomer}
              </h3>
              <p className="text-xs text-slate-500">{station.name}</p>
            </div>
            <button
              type="button"
              data-guide="soa-print"
              onClick={() => window.print()}
              className="no-print inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Print SOA
            </button>
          </div>

          <form
            data-guide="soa-post-entry"
            onSubmit={(e) => {
              e.preventDefault();
              const val = Number(soaAmt) || 0;
              if (val <= 0) return;
              const entry = {
                c: selectedCustomer,
                d: soaDate,
                r: soaRef.trim() || (soaType === 'paid' ? 'Payment' : 'Charge adjustment'),
                ch: soaType === 'charge' ? val : 0,
                pd: soaType === 'paid' ? val : 0,
              };
              onUpdateConfig({ ...config, soa: [...(config.soa || []), entry] });
              setSoaRef('');
              setSoaAmt('');
            }}
            className="no-print grid grid-cols-1 sm:grid-cols-5 gap-2 items-end bg-slate-50 p-3 rounded-lg"
          >
            <label className="text-xs text-slate-700">
              Date
              <input
                type="date"
                value={soaDate}
                onChange={(e) => setSoaDate(e.target.value)}
                className="mt-1 w-full px-2.5 py-1.5 text-sm bg-white border border-slate-300 rounded-md"
              />
            </label>
            <label className="text-xs text-slate-700">
              Type
              <select
                value={soaType}
                onChange={(e) => setSoaType(e.target.value as 'paid' | 'charge')}
                className="mt-1 w-full px-2.5 py-1.5 text-sm bg-white border border-slate-300 rounded-md"
              >
                <option value="paid">Payment</option>
                <option value="charge">Charge</option>
              </select>
            </label>
            <label className="text-xs text-slate-700">
              Reference
              <input
                type="text"
                value={soaRef}
                onChange={(e) => setSoaRef(e.target.value)}
                placeholder="OR / Invoice #"
                className="mt-1 w-full px-2.5 py-1.5 text-sm bg-white border border-slate-300 rounded-md"
              />
            </label>
            <label className="text-xs text-slate-700">
              Amount (₱)
              <input
                type="number"
                step="0.01"
                required
                value={soaAmt}
                onChange={(e) => setSoaAmt(e.target.value)}
                placeholder="0.00"
                className="mt-1 w-full px-2.5 py-1.5 text-sm font-mono bg-white border border-slate-300 rounded-md"
              />
            </label>
            <button
              type="submit"
              className="px-3 py-2 text-xs font-semibold text-white bg-[#15803d] rounded-md hover:bg-[#166534] cursor-pointer"
            >
              Post to SOA
            </button>
          </form>

          <table className="w-full text-sm border-collapse tabular-nums">
            <thead>
              <tr className="border-b-2 border-slate-900 text-xs text-slate-600">
                <th className="py-2 text-left">DATE</th>
                <th className="py-2 text-left">REFERENCE</th>
                <th className="py-2 text-right">CHARGES</th>
                <th className="py-2 text-right">PAYMENTS</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 font-mono text-[13px]">
              {activeSoaRows.map((x, idx) => (
                <tr key={idx}>
                  <td className="py-2 font-sans">{formatDateShort(x.d)}</td>
                  <td className="py-2 font-sans">{x.r}</td>
                  <td className="py-2 text-right">
                    {x.ch ? <AnimatedNumber value={x.ch} prefix="₱" /> : '—'}
                  </td>
                  <td className="py-2 text-right">
                    {x.pd ? <AnimatedNumber value={x.pd} prefix="₱" /> : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}

/* ============================================================================
   4. SETTINGS TAB (INFO, CASHIERS, DRIVERS, MANAGER, PRICES, PUMPS, OPENING, OILS)
============================================================================ */
type SettingsSub =
  | 'info'
  | 'session'
  | 'cashiers'
  | 'drivers'
  | 'manager'
  | 'prices'
  | 'pumps'
  | 'opening'
  | 'oils';

interface StationSettingsTabProps {
  station: Station;
  config: StationConfig;
  days: Record<string, DailyReport>;
  report: DailyReport;
  activeDate: string;
  hasPriorDays: boolean;
  guardSettings: ConnectionGuardSettings;
  connectionStatus: ConnectionStatusInfo;
  checkingConnection: boolean;
  onTestConnection: () => void;
  onUpdateGuardSettings: (next: ConnectionGuardSettings) => void;
  onSelectDate: (date: string) => void;
  onUpdateReport: (next: DailyReport) => void;
  onUpdateConfig: (next: StationConfig) => void;
  onLogout: () => void;
  requestedSub?: SettingsSub | null;
  developerGmailUseDb: boolean;
  stationGmailPref: boolean;
  onToggleStationGmailPref: (next: boolean) => void;
  onLocalGmailChange: () => void;
}

export function StationSettingsTab({
  station,
  config,
  days,
  report,
  activeDate,
  hasPriorDays,
  guardSettings,
  connectionStatus,
  checkingConnection,
  onTestConnection,
  onUpdateGuardSettings,
  onSelectDate,
  onUpdateReport,
  onUpdateConfig,
  onLogout,
  requestedSub,
  developerGmailUseDb,
  stationGmailPref,
  onToggleStationGmailPref,
  onLocalGmailChange,
}: StationSettingsTabProps) {
  const effectiveGmailUseDb = developerGmailUseDb && stationGmailPref;
  const currentActiveGmail = effectiveGmailUseDb
    ? (config.linkedGmail || '').trim()
    : getLocalStationGmail(station.code);

  const [sub, setSub] = useState<SettingsSub>('info');
  const [newItem, setNewItem] = useState('');
  const [gmailDraft, setGmailDraft] = useState(currentActiveGmail);
  const [gmailNotice, setGmailNotice] = useState('');
  const [gmailError, setGmailError] = useState('');

  useEffect(() => {
    if (requestedSub) {
      setSub(requestedSub);
    }
  }, [requestedSub]);

  useEffect(() => {
    setGmailDraft(
      effectiveGmailUseDb
        ? (config.linkedGmail || '').trim()
        : getLocalStationGmail(station.code)
    );
  }, [config.linkedGmail, effectiveGmailUseDb, station.code]);

  // Prices state
  const latestP = latestPrices(config.prices);
  const [pDiesel, setPDiesel] = useState(String(latestP.Diesel));
  const [pUnleaded, setPUnleaded] = useState(String(latestP.Unleaded));
  const [pSuper, setPSuper] = useState(String(latestP.Super));
  const [priceNotice, setPriceNotice] = useState('');

  // New pump & arrangement state
  const [newPumpProd, setNewPumpProd] = useState<FuelProduct>('Diesel');
  const [newPumpOpen, setNewPumpOpen] = useState('0');
  const [newPumpPrice, setNewPumpPrice] = useState(String(latestP.Diesel));
  const [pumpOrderDraft, setPumpOrderDraft] = useState<FuelProduct[]>(() =>
    getPumpOrder(config.pumpOrder)
  );
  const [pumpNotice, setPumpNotice] = useState('');

  const movePumpOrder = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= pumpOrderDraft.length) return;
    const next = [...pumpOrderDraft];
    const [moved] = next.splice(idx, 1);
    next.splice(target, 0, moved);
    setPumpOrderDraft(next);
    onUpdateConfig({ ...config, pumpOrder: next });
    setPumpNotice('Pump arrangement saved and applied ✓');
  };

  const handleSavePumpOrder = () => {
    onUpdateConfig({ ...config, pumpOrder: pumpOrderDraft });
    setPumpNotice('Pump arrangement saved and applied ✓');
  };

  // Oil quick add
  const [oilName, setOilName] = useState('');
  const [oilBeg, setOilBeg] = useState('0');
  const [oilPrice, setOilPrice] = useState('0');

  const handleDownloadJson = () => {
    const payload = {
      code: station.code,
      name: station.name,
      addr: station.addr,
      tin: station.tin,
      mgr: { name: config.mgr.name, phone: config.mgr.phone },
      cap: config.cap,
      prices: config.prices,
      updated: Date.now(),
      days,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${station.code}-${todayKey()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSavePrices = (e: React.FormEvent) => {
    e.preventDefault();
    const d = Number(pDiesel) || 0;
    const u = Number(pUnleaded) || 0;
    const s = Number(pSuper) || 0;
    const entry = { d: report.date || todayKey(), Diesel: d, Unleaded: u, Super: s };

    const nextPrices = [...(config.prices || []).filter((x) => x.d !== entry.d), entry];
    onUpdateConfig({ ...config, prices: nextPrices });

    const nextPumps = (report.pumps || []).map((pump) => ({
      ...pump,
      pr: pump.p === 'Diesel' ? d : pump.p === 'Unleaded' ? u : s,
    }));
    onUpdateReport({ ...report, pumps: nextPumps });
    setPriceNotice('Fuel prices updated and applied to Pump Meters ✓');
  };

  const handleSaveLinkedGmail = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = gmailDraft.trim();
    setGmailNotice('');
    setGmailError('');
    if (!cleaned) {
      setGmailError('Enter a Gmail address to link this station.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
      setGmailError('Enter a valid email address (for example, station1@gmail.com).');
      return;
    }
    if (effectiveGmailUseDb) {
      onUpdateConfig({ ...config, linkedGmail: cleaned });
      setGmailNotice(
        'Linked Gmail saved to Database ✓ This station is visible in Toink Developer.'
      );
    } else {
      setLocalStationGmail(station.code, station.name, cleaned);
      onLocalGmailChange();
      setGmailNotice(
        'Linked Gmail saved to Local Storage ✓ (Database mode is OFF).'
      );
    }
  };

  const handleUnlinkGmail = () => {
    setGmailDraft('');
    setGmailError('');
    if (effectiveGmailUseDb) {
      onUpdateConfig({ ...config, linkedGmail: '' });
      setGmailNotice('Gmail unlinked from Database for this station.');
    } else {
      setLocalStationGmail(station.code, station.name, '');
      onLocalGmailChange();
      setGmailNotice('Gmail removed from Local Storage for this station.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-wrap gap-2">
        {(
          [
            ['info', 'Station info'],
            ['session', 'Connection & Session'],
            ['cashiers', 'Cashiers'],
            ['drivers', 'Drivers'],
            ['manager', 'Manager'],
            ['prices', 'Price monitoring'],
            ['pumps', 'Pumps'],
            ['opening', 'Opening readings'],
            ['oils', 'Oils catalog'],
          ] as [SettingsSub, string][]
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            data-guide={
              k === 'cashiers'
                ? 'settings-sub-cashiers'
                : k === 'prices'
                  ? 'settings-sub-prices'
                  : undefined
            }
            onClick={() => {
              setSub(k);
              setNewItem('');
            }}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg border cursor-pointer whitespace-nowrap ${
              sub === k
                ? 'bg-[#dc2626] text-white border-[#b91c1c]'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {sub === 'info' && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-lg font-bold text-[#b91c1c]">{station.name}</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Signed in as <strong className="text-slate-900">{station.user}</strong> · Station
                code <span className="font-mono">{station.code}</span>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadJson}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Download data for Admin
              </button>
              <button
                type="button"
                onClick={onLogout}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#b91c1c] bg-white border border-red-300 rounded-lg hover:bg-red-50 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Log out
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 bg-slate-50 border border-slate-200 rounded-lg p-4 text-xs">
            <div>
              <span className="text-slate-500">Station name (set by Admin)</span>
              <div className="font-bold text-slate-900 mt-0.5">{station.name}</div>
            </div>
            <div>
              <span className="text-slate-500">Address (set by Admin)</span>
              <div className="font-semibold text-slate-900 mt-0.5">{station.addr || '—'}</div>
            </div>
            <div>
              <span className="text-slate-500">TIN (set by Admin)</span>
              <div className="font-mono font-semibold text-slate-900 mt-0.5">
                {station.tin || '—'}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <label className="block text-xs font-medium text-slate-700">
              Active Report Date
              <input
                type="date"
                value={activeDate}
                onChange={(e) => {
                  if (e.target.value) onSelectDate(e.target.value);
                }}
                className="mt-1.5 w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
              />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Shift
              <select
                value={report.shift || 'First'}
                onChange={(e) => onUpdateReport({ ...report, shift: e.target.value })}
                className="mt-1.5 w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                <option value="First">First</option>
                <option value="Second">Second</option>
                <option value="Night">Night</option>
              </select>
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Active Cashier
              <input
                type="text"
                list="toink-settings-cashiers"
                value={report.cashier}
                onChange={(e) => onUpdateReport({ ...report, cashier: e.target.value })}
                className="mt-1.5 w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              />
              <datalist id="toink-settings-cashiers">
                {config.cashiers.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Prepared By
              <input
                type="text"
                value={report.prep}
                onChange={(e) => onUpdateReport({ ...report, prep: e.target.value })}
                className="mt-1.5 w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Contact No.
              <input
                type="text"
                value={report.contact || ''}
                onChange={(e) => onUpdateReport({ ...report, contact: e.target.value })}
                className="mt-1.5 w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Tank Capacity (Liters)
              <input
                type="number"
                min="100"
                value={config.cap || 10000}
                onChange={(e) =>
                  onUpdateConfig({ ...config, cap: Math.max(100, Number(e.target.value) || 10000) })
                }
                className="mt-1.5 w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
              />
            </label>
          </div>

          <div className="pt-5 border-t border-slate-100">
            <ButtonThemeSelector />
          </div>

          <div className="pt-5 border-t border-slate-100 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#b91c1c] flex items-center gap-2">
                  <Mail className="w-4 h-4" />
                  Linked Gmail Account (Toink Developer)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {effectiveGmailUseDb
                    ? 'Database Mode is ON — saving here links this Gmail in the Database for Toink Developer.'
                    : developerGmailUseDb
                      ? 'Station Gmail Database sync is OFF — saving here stores Gmail in browser Local Storage only.'
                      : 'Developer turned Gmail Database sync OFF — Gmail is stored in browser Local Storage only.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`text-[11px] font-bold px-2.5 py-1 rounded-md border ${
                    effectiveGmailUseDb
                      ? 'text-black bg-neutral-100 border-neutral-300'
                      : 'text-[#b91c1c] bg-red-50 border-red-200'
                  }`}
                >
                  {effectiveGmailUseDb ? 'ON · Database' : 'OFF · Local Storage'}
                </span>
                {currentActiveGmail ? (
                  <span className="text-xs font-semibold text-[#15803d] bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-md">
                    Linked: {currentActiveGmail}
                  </span>
                ) : (
                  <span className="text-xs font-medium text-slate-500 bg-slate-100 px-2.5 py-1 rounded-md">
                    Not linked
                  </span>
                )}
              </div>
            </div>



            <form onSubmit={handleSaveLinkedGmail} className="flex flex-wrap items-end gap-2.5">
              <label className="flex-1 min-w-[230px] block text-xs font-medium text-slate-700">
                Station Gmail Address
                <input
                  type="email"
                  value={gmailDraft}
                  onChange={(e) => {
                    setGmailDraft(e.target.value);
                    setGmailNotice('');
                    setGmailError('');
                  }}
                  placeholder="station@gmail.com"
                  className="mt-1.5 w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus-visible:outline-2 focus-visible:outline-[#dc2626]"
                />
              </label>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                Save Gmail
              </button>
              {currentActiveGmail && (
                <button
                  type="button"
                  onClick={handleUnlinkGmail}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#b91c1c] bg-white border border-red-300 rounded-lg hover:bg-red-50 cursor-pointer"
                >
                  <Unlink className="w-3.5 h-3.5" />
                  Unlink
                </button>
              )}
            </form>

            {gmailError && (
              <p className="text-xs font-semibold text-[#b91c1c]">{gmailError}</p>
            )}
            {gmailNotice && (
              <p className="text-xs font-semibold text-[#15803d]">{gmailNotice}</p>
            )}
          </div>
        </section>
      )}

      {sub === 'session' && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-lg font-bold text-[#b91c1c]">Connection &amp; Session Detection</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Detect network lag, dropped internet, and unexpected system log-outs automatically.
              </p>
            </div>
            <button
              type="button"
              disabled={checkingConnection}
              onClick={onTestConnection}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checkingConnection ? 'animate-spin' : ''}`} />
              {checkingConnection ? 'Checking...' : 'Test connection'}
            </button>
          </div>

          <div
            className={`rounded-xl border p-4 flex flex-wrap items-center justify-between gap-3 ${
              connectionStatus.health === 'offline'
                ? 'bg-red-50 border-red-200 text-[#b91c1c]'
                : connectionStatus.health === 'lag'
                  ? 'bg-red-50 border-red-200 text-[#b91c1c]'
                  : 'bg-neutral-100 border-neutral-300 text-black'
            }`}
          >
            <div className="flex items-center gap-3">
              {connectionStatus.health === 'offline' ? (
                <WifiOff className="w-5 h-5 shrink-0" />
              ) : connectionStatus.health === 'lag' ? (
                <Activity className="w-5 h-5 shrink-0" />
              ) : (
                <Wifi className="w-5 h-5 shrink-0" />
              )}
              <div>
                <div className="text-sm font-bold">
                  {connectionStatus.health === 'offline'
                    ? 'Offline / Connection Lost'
                    : connectionStatus.health === 'lag'
                      ? 'Network Lag Detected'
                      : 'Connected & Session Active'}
                </div>
                <div className="text-xs opacity-90">
                  {connectionStatus.message
                    ? connectionStatus.message
                    : connectionStatus.latencyMs !== null
                      ? `Server response: ${connectionStatus.latencyMs} ms`
                      : 'Monitoring network & session status'}
                </div>
              </div>
            </div>
            {connectionStatus.lastCheckedAt && (
              <span className="text-xs font-mono opacity-80">
                Checked {new Date(connectionStatus.lastCheckedAt).toLocaleTimeString()}
              </span>
            )}
          </div>

          <div className="divide-y divide-slate-200">
            <div className="py-4 flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-slate-900">Detect lag &amp; connection loss</p>
                <p className="text-xs text-slate-500 mt-0.5">
                  Show a warning if internet drops or requests slow down, and automatically retry saving pending report changes when back online.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={guardSettings.detectLag}
                onClick={() =>
                  onUpdateGuardSettings({
                    ...guardSettings,
                    detectLag: !guardSettings.detectLag,
                  })
                }
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                  guardSettings.detectLag ? 'bg-[#15803d]' : 'bg-neutral-400'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                    guardSettings.detectLag ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="py-4 flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-[#b91c1c]" />
                  Detect system log out
                </p>
                <p className="text-xs text-slate-500 mt-0.5">
                  Check session status automatically and return to the sign-in screen with an alert if the server logs you out or your session expires.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={guardSettings.detectLogout}
                onClick={() =>
                  onUpdateGuardSettings({
                    ...guardSettings,
                    detectLogout: !guardSettings.detectLogout,
                  })
                }
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                  guardSettings.detectLogout ? 'bg-[#15803d]' : 'bg-neutral-400'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                    guardSettings.detectLogout ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="py-4 flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-slate-900">Auto log out when idle</p>
                <p className="text-xs text-slate-500 mt-0.5">
                  Automatically lock the station portal if no one uses it for the selected time.
                </p>
              </div>
              <select
                aria-label="Auto log out idle time"
                value={guardSettings.idleAutoLogoutMinutes}
                onChange={(e) =>
                  onUpdateGuardSettings({
                    ...guardSettings,
                    idleAutoLogoutMinutes: Number(e.target.value) || 0,
                  })
                }
                className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                <option value={0}>Off</option>
                <option value={15}>After 15 minutes</option>
                <option value={30}>After 30 minutes</option>
                <option value={60}>After 1 hour</option>
                <option value={120}>After 2 hours</option>
              </select>
            </div>
          </div>
        </section>
      )}



      {(sub === 'cashiers' || sub === 'drivers') && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h2 className="text-base font-bold text-[#b91c1c]">
            {sub === 'cashiers' ? 'Station Cashiers' : 'Delivery Drivers'}
          </h2>
          <form
            data-guide={sub === 'cashiers' ? 'settings-add-cashier' : undefined}
            onSubmit={(e) => {
              e.preventDefault();
              const val = newItem.trim();
              if (!val) return;
              const list = sub === 'cashiers' ? config.cashiers : config.drivers;
              if (list.includes(val)) return;
              onUpdateConfig(
                sub === 'cashiers'
                  ? { ...config, cashiers: [...list, val] }
                  : { ...config, drivers: [...list, val] }
              );
              setNewItem('');
            }}
            className="flex flex-wrap gap-2"
          >
            <input
              type="text"
              value={newItem}
              onChange={(e) => setNewItem(e.target.value)}
              placeholder={sub === 'cashiers' ? 'Add cashier name' : 'Add driver name'}
              className="flex-1 min-w-[220px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
            />
            <button
              type="submit"
              className="px-4 py-2 text-sm font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] cursor-pointer"
            >
              Add
            </button>
          </form>

          <div className="divide-y divide-slate-200">
            {(sub === 'cashiers' ? config.cashiers : config.drivers).map((person, idx) => (
              <div key={person} className="py-2.5 flex items-center justify-between">
                <span className="text-sm font-medium text-slate-900">{person}</span>
                <button
                  type="button"
                  onClick={() => {
                    const list = sub === 'cashiers' ? config.cashiers : config.drivers;
                    const next = list.filter((_, i) => i !== idx);
                    onUpdateConfig(
                      sub === 'cashiers'
                        ? { ...config, cashiers: next }
                        : { ...config, drivers: next }
                    );
                  }}
                  className="text-xs font-semibold text-[#b91c1c] hover:underline cursor-pointer"
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {sub === 'manager' && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h2 className="text-base font-bold text-[#b91c1c]">Manager Profile</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block text-xs font-medium text-slate-700">
              Full name
              <input
                type="text"
                value={config.mgr.name}
                onChange={(e) =>
                  onUpdateConfig({ ...config, mgr: { ...config.mgr, name: e.target.value } })
                }
                className="mt-1.5 w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Position
              <input
                type="text"
                value={config.mgr.pos}
                onChange={(e) =>
                  onUpdateConfig({ ...config, mgr: { ...config.mgr, pos: e.target.value } })
                }
                className="mt-1.5 w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Phone
              <input
                type="text"
                value={config.mgr.phone}
                onChange={(e) =>
                  onUpdateConfig({ ...config, mgr: { ...config.mgr, phone: e.target.value } })
                }
                className="mt-1.5 w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Email
              <input
                type="email"
                value={config.mgr.email}
                onChange={(e) =>
                  onUpdateConfig({ ...config, mgr: { ...config.mgr, email: e.target.value } })
                }
                className="mt-1.5 w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </label>
          </div>
        </section>
      )}

      {sub === 'prices' && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <h2 className="text-base font-bold text-[#b91c1c]">Fuel Price Monitoring</h2>
          {priceNotice && (
            <div
              role="status"
              className="px-4 py-2.5 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-lg text-sm font-medium"
            >
              {priceNotice}
            </div>
          )}
          <form onSubmit={handleSavePrices} className="grid grid-cols-1 sm:grid-cols-4 gap-4 items-end">
            <label className="block text-xs font-medium text-slate-700">
              Diesel (₱/L)
              <input
                type="number"
                step="0.01"
                value={pDiesel}
                onChange={(e) => setPDiesel(e.target.value)}
                className="mt-1.5 w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
              />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Unleaded (₱/L)
              <input
                type="number"
                step="0.01"
                value={pUnleaded}
                onChange={(e) => setPUnleaded(e.target.value)}
                className="mt-1.5 w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
              />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Super (₱/L)
              <input
                type="number"
                step="0.01"
                value={pSuper}
                onChange={(e) => setPSuper(e.target.value)}
                className="mt-1.5 w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
              />
            </label>
            <button
              type="submit"
              className="px-4 py-2 text-sm font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] cursor-pointer"
            >
              Apply new prices
            </button>
          </form>

          <table className="w-full text-sm border-collapse tabular-nums">
            <thead>
              <tr className="border-b-2 border-slate-900 text-xs text-slate-600">
                <th className="py-2 text-left">EFFECTIVE DATE</th>
                <th className="py-2 text-right">DIESEL</th>
                <th className="py-2 text-right">UNLEADED</th>
                <th className="py-2 text-right">SUPER</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 font-mono text-[13px]">
              {(config.prices || [])
                .slice()
                .reverse()
                .map((p, idx) => (
                  <tr key={idx}>
                    <td className="py-2 font-sans">{formatDateShort(p.d)}</td>
                    <td className="py-2 text-right">₱{formatNum(p.Diesel)}</td>
                    <td className="py-2 text-right">₱{formatNum(p.Unleaded)}</td>
                    <td className="py-2 text-right">₱{formatNum(p.Super)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </section>
      )}

      {sub === 'pumps' && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <h2 className="text-base font-bold text-[#b91c1c]">Configure Pump Nozzles</h2>

          {pumpNotice && (
            <div
              role="status"
              className="px-4 py-2.5 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-lg text-sm font-medium"
            >
              {pumpNotice}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-[1.35fr_1fr] gap-5 items-start">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const nextPump: PumpReading = {
                  p: newPumpProd,
                  o: Number(newPumpOpen) || 0,
                  c: '',
                  pr: Number(newPumpPrice) || latestP[newPumpProd],
                  sl: 0,
                };
                onUpdateReport({ ...report, pumps: [...(report.pumps || []), nextPump] });
                setNewPumpOpen('0');
                setPumpNotice('Pump nozzle added ✓');
              }}
              className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
            >
              <label className="block text-xs font-medium text-slate-700">
                Product
                <select
                  value={newPumpProd}
                  onChange={(e) => {
                    const p = e.target.value as FuelProduct;
                    setNewPumpProd(p);
                    setNewPumpPrice(String(latestP[p]));
                  }}
                  className="mt-1 w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  {FUEL_PRODUCTS.map((p) => (
                    <option key={p} value={p}>
                      {p === 'Super' ? 'Super (Premium)' : p}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs font-medium text-slate-700">
                Opening meter
                <input
                  type="number"
                  step="0.01"
                  value={newPumpOpen}
                  onChange={(e) => setNewPumpOpen(e.target.value)}
                  className="mt-1 w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                />
              </label>
              <label className="block text-xs font-medium text-slate-700">
                Price (₱/L)
                <input
                  type="number"
                  step="0.01"
                  value={newPumpPrice}
                  onChange={(e) => setNewPumpPrice(e.target.value)}
                  className="mt-1 w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                />
              </label>
              <button
                type="submit"
                className="px-4 py-2 text-sm font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] cursor-pointer whitespace-nowrap"
              >
                Add pump
              </button>
            </form>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wide text-[#b91c1c]">
                    Pump Meter Arrangement
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Top-to-bottom order in Pump Meter Readings &amp; Daily Report
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleSavePumpOrder}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Save className="w-3.5 h-3.5" />
                  Save
                </button>
              </div>

              <div className="space-y-1.5">
                {pumpOrderDraft.map((prod, idx) => (
                  <div
                    key={prod}
                    className="flex items-center justify-between gap-2 px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-red-50 text-[#b91c1c] font-bold text-[11px] shrink-0">
                        {idx + 1}
                      </span>
                      <span className="font-semibold text-slate-800 truncate">
                        {prod === 'Super' ? 'Super (Premium)' : prod}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        aria-label={`Move ${prod} up`}
                        disabled={idx === 0}
                        onClick={() => movePumpOrder(idx, -1)}
                        className="p-1 rounded border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Move ${prod} down`}
                        disabled={idx === pumpOrderDraft.length - 1}
                        onClick={() => movePumpOrder(idx, 1)}
                        className="p-1 rounded border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="divide-y divide-slate-200">
            {getPumpOrder(pumpOrderDraft).flatMap((product) =>
              (report.pumps || [])
                .map((pump, idx) => ({ pump, idx }))
                .filter((x) => x.pump.p === product)
                .map(({ pump, idx }, prodIdx) => (
                  <div key={idx} className="py-2.5 flex items-center justify-between text-sm">
                    <div>
                      <strong className="text-slate-900">
                        {pump.p === 'Super' ? 'Super (Premium)' : pump.p} · Pump {prodIdx + 1}
                      </strong>
                      <span className="ml-3 font-mono text-xs text-slate-500">
                        Opening {formatNum(pump.o, 2)} · ₱{formatNum(pump.pr)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateReport({
                          ...report,
                          pumps: (report.pumps || []).filter((_, i) => i !== idx),
                        })
                      }
                      className="text-xs font-semibold text-[#b91c1c] hover:underline cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                ))
            )}
          </div>
        </section>
      )}

      {sub === 'opening' && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div>
            <h2 className="text-base font-bold text-[#b91c1c]">Opening Readings</h2>
            {(hasPriorDays || (report.pumpH || []).length > 0 || (report.pumps || []).some((p) => p.o0 !== undefined)) && (
              <p className="text-xs text-slate-500 mt-1">
                Opening readings are locked because readings have already been saved or carried forward from a previous day&apos;s closing.
              </p>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {getPumpOrder(config.pumpOrder).flatMap((product) =>
              (report.pumps || [])
                .map((pump, idx) => ({ pump, idx }))
                .filter((x) => x.pump.p === product)
                .map(({ pump, idx }, prodIdx) => {
                  const locked =
                    hasPriorDays ||
                    (report.pumpH || []).length > 0 ||
                    pump.o0 !== undefined;
                  return (
                    <label key={idx} className="block text-xs font-medium text-slate-700">
                      {pump.p === 'Super' ? 'Super (Premium)' : pump.p} · Pump {prodIdx + 1}
                      <input
                        type="number"
                        step="0.01"
                        disabled={locked}
                        value={pump.o}
                        onChange={(e) => {
                          if (locked) return;
                          const val = Number(e.target.value) || 0;
                          const nextPumps = (report.pumps || []).map((x, i) =>
                            i === idx ? { ...x, o: val } : x
                          );
                          onUpdateReport({ ...report, pumps: nextPumps });
                        }}
                        className={`mt-1 w-full px-3 py-2 text-sm font-mono border rounded-lg ${
                          locked
                            ? 'bg-slate-50 border-slate-200 text-slate-600 cursor-not-allowed'
                            : 'bg-white border-slate-300'
                        }`}
                      />
                    </label>
                  );
                })
            )}
          </div>
        </section>
      )}

      {sub === 'oils' && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <h2 className="text-base font-bold text-[#b91c1c]">Oil & Lubes Catalog</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!oilName.trim()) return;
              onUpdateReport({
                ...report,
                oils: [
                  ...(report.oils || []),
                  {
                    n: oilName.trim(),
                    b: Number(oilBeg) || 0,
                    a: 0,
                    q: 0,
                    cq: 0,
                    pr: Number(oilPrice) || 0,
                  },
                ],
              });
              setOilName('');
              setOilBeg('0');
              setOilPrice('0');
            }}
            className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
          >
            <label className="block text-xs font-medium text-slate-700 sm:col-span-2">
              Product name
              <input
                type="text"
                required
                value={oilName}
                onChange={(e) => setOilName(e.target.value)}
                placeholder="Oil product name"
                className="mt-1 w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Starting qty
              <input
                type="number"
                value={oilBeg}
                onChange={(e) => setOilBeg(e.target.value)}
                className="mt-1 w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
              />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Unit price (₱)
              <input
                type="number"
                step="0.01"
                value={oilPrice}
                onChange={(e) => setOilPrice(e.target.value)}
                className="mt-1 w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
              />
            </label>
            <div className="sm:col-span-4">
              <button
                type="submit"
                className="px-4 py-2 text-sm font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] cursor-pointer"
              >
                Add oil product
              </button>
            </div>
          </form>

          <div className="divide-y divide-slate-200">
            {(report.oils || []).map((oil, idx) => {
              const canEditInitialStock =
                !hasPriorDays && (report.oilH || []).length === 0 && oil.b0 === undefined;
              return (
                <div key={idx} className="py-2.5 flex flex-wrap items-center justify-between gap-3 text-sm">
                  <div className="min-w-0">
                    <strong className="text-slate-900">{oil.n}</strong>
                    {!canEditInitialStock && (
                      <span className="ml-3 font-mono text-xs text-slate-500">
                        Stock: {oil.b}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    {canEditInitialStock && (
                      <label className="flex items-center gap-1.5 text-xs text-slate-600">
                        Beg:
                        <input
                          type="number"
                          min="0"
                          value={oil.b}
                          onChange={(e) => {
                            const nextB = Number(e.target.value) || 0;
                            const nextOils = (report.oils || []).map((x, i) =>
                              i === idx ? { ...x, b: nextB } : x
                            );
                            onUpdateReport({ ...report, oils: nextOils });
                          }}
                          className="w-20 px-2 py-1 text-right font-mono text-xs bg-white border border-slate-300 rounded-md"
                        />
                      </label>
                    )}
                    <label className="flex items-center gap-1.5 text-xs text-slate-600">
                      Price (₱):
                      <input
                        type="number"
                        step="0.01"
                        value={oil.pr}
                        onChange={(e) => {
                          const nextPr = Number(e.target.value) || 0;
                          const nextOils = (report.oils || []).map((x, i) =>
                            i === idx ? { ...x, pr: nextPr } : x
                          );
                          onUpdateReport({ ...report, oils: nextOils });
                        }}
                        className="w-24 px-2 py-1 text-right font-mono text-xs bg-white border border-slate-300 rounded-md"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateReport({
                          ...report,
                          oils: (report.oils || []).filter((_, i) => i !== idx),
                        })
                      }
                      className="text-xs font-semibold text-[#b91c1c] hover:underline cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
