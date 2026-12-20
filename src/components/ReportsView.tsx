import { useMemo } from 'react';
import { ChevronLeft, ChevronRight, Printer } from 'lucide-react';
import {
  calcOilRow,
  calcReport,
  calcStockRow,
  compareReportKeys,
  formatDateShort,
  formatNum,
  reportDateOfKey,
  reportNumberOfKey,
  sum,
} from '../lib/toinkEngine';
import { FUEL_PRODUCTS, FuelProduct, Station, StationFeed } from '../types/toink';

interface ReportsViewProps {
  stations: Station[];
  feeds: Record<string, StationFeed>;
  selectedStationId: string;
  selectedDate: string;
  isLoading?: boolean;
  onSelectStation: (stationId: string) => void;
  onSelectDate: (date: string) => void;
}

const PUMP_DISPLAY_ORDER: FuelProduct[] = ['Diesel', 'Super', 'Unleaded'];

export function ReportsView({
  stations,
  feeds,
  selectedStationId,
  selectedDate,
  isLoading = false,
  onSelectStation,
  onSelectDate,
}: ReportsViewProps) {
  const activeStation = stations.find((s) => s.id === selectedStationId) || stations[0];
  const feed = activeStation ? feeds[activeStation.code] : undefined;
  const days = feed?.days || {};
  const keys = useMemo(() => Object.keys(days).sort(compareReportKeys), [days]);
  const activeDate = days[selectedDate]
    ? selectedDate
    : keys.find((k) => reportDateOfKey(k) === selectedDate) || keys[keys.length - 1] || '';
  const dateIndex = keys.indexOf(activeDate);

  const report = activeDate ? days[activeDate] : undefined;
  const activeReportNo = activeDate ? reportNumberOfKey(activeDate, report) : 1;
  const calc = useMemo(() => (report ? calcReport(report) : null), [report]);

  const stockRows = useMemo(() => {
    if (!report || !calc) return [];
    return FUEL_PRODUCTS.map((k) => {
      const s = calcStockRow(report.stock?.[k], calc.byP[k].l);
      return {
        k,
        s,
        diff: s.diff,
      };
    });
  }, [report, calc]);

  const disbItems = useMemo(() => {
    if (!report) return [];
    return [...(report.savedDisbL || []), ...(report.disbL || [])].flatMap((e) =>
      (e.items || []).map((x) => ({ ...x, cn: e.cn, t: e.t }))
    );
  }, [report]);

  const dischargeTotalCost = useMemo(() => {
    if (!report) return 0;
    return sum((report.disch || []).map((x) => x.q * x.c));
  }, [report]);

  if (isLoading) {
    return (
      <div className="space-y-6">
        <section
          data-guide="admin-report-toolbar"
          aria-busy="true"
          className="no-print neumorphism-card report-scroll-solid rounded-2xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-4">
            <div className="report-skeleton-bar h-6 w-48" />
            <div className="report-skeleton-bar h-3.5 w-20" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <div className="report-skeleton-bar h-3.5 w-16" />
              <div className="report-skeleton-bar h-10 w-full rounded-lg" />
            </div>
            <div className="space-y-2">
              <div className="report-skeleton-bar h-3.5 w-12" />
              <div className="report-skeleton-bar h-10 w-full rounded-lg" />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <div className="report-skeleton-bar h-9 w-24 rounded-lg" />
            <div className="report-skeleton-bar h-9 w-24 rounded-lg" />
            <div className="report-skeleton-bar h-9 w-24 rounded-lg" />
          </div>
        </section>

        <ReportArticleSkeleton />
      </div>
    );
  }

  if (!stations.length || !activeStation) {
    return (
      <div className="neumorphism-card rounded-2xl p-6 text-slate-600 dark:text-slate-300">
        No stations yet. Create a station or load demo stations first.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Selector & Toolbar */}
      <section data-guide="admin-report-toolbar" className="no-print neumorphism-card report-scroll-solid rounded-2xl p-6">
        <div className="flex items-center justify-between gap-4 mb-4">
          <h2 className="text-lg font-bold text-[#b91c1c] dark:text-red-400">Station daily report</h2>
          <span className="text-xs font-semibold text-neutral-500 dark:text-zinc-400 uppercase tracking-wider">
            View only
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block text-xs font-medium text-neutral-700 dark:text-zinc-300">
            Station
            <select
              value={activeStation.id}
              onChange={(e) => {
                onSelectStation(e.target.value);
                onSelectDate('');
              }}
              className="mt-1.5 w-full px-3 py-2 text-sm bg-white dark:bg-zinc-900 border border-neutral-300 dark:border-zinc-700 rounded-lg text-neutral-900 dark:text-white focus-visible:outline-2 focus-visible:outline-[#dc2626]"
            >
              {stations.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-xs font-medium text-neutral-700 dark:text-zinc-300">
            Date
            <select
              value={activeDate}
              onChange={(e) => onSelectDate(e.target.value)}
              className="mt-1.5 w-full px-3 py-2 text-sm bg-white dark:bg-zinc-900 border border-neutral-300 dark:border-zinc-700 rounded-lg text-neutral-900 dark:text-white font-mono focus-visible:outline-2 focus-visible:outline-[#dc2626]"
            >
              {keys.length ? (
                keys
                  .slice()
                  .reverse()
                  .map((k) => {
                    const r = days[k];
                    const rDate = reportDateOfKey(k);
                    const rNo = reportNumberOfKey(k, r);
                    return (
                      <option key={k} value={k}>
                        {formatDateShort(rDate)} · Report {rNo} ({r?.shift || 'First'})
                      </option>
                    );
                  })
              ) : (
                <option value="">No reports</option>
              )}
            </select>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 mt-4">
          <button
            type="button"
            disabled={dateIndex <= 0}
            onClick={() => onSelectDate(keys[dateIndex - 1] || '')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-semibold text-[#b91c1c] dark:text-red-300 bg-white dark:bg-zinc-900 border border-red-300 dark:border-red-500/40 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/60 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shrink-0"
          >
            <ChevronLeft className="w-4 h-4" />
            Earlier
          </button>
          <button
            type="button"
            disabled={dateIndex < 0 || dateIndex >= keys.length - 1}
            onClick={() => onSelectDate(keys[dateIndex + 1] || '')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-semibold text-[#b91c1c] dark:text-red-300 bg-white dark:bg-zinc-900 border border-red-300 dark:border-red-500/40 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/60 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shrink-0"
          >
            Later
            <ChevronRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={!report}
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shrink-0"
          >
            <Printer className="w-4 h-4" />
            Print
          </button>
        </div>
      </section>

      {!report || !calc ? (
        <section className="neumorphism-card report-scroll-solid rounded-2xl p-6 text-slate-600 dark:text-slate-300 text-sm">
          {feed ? (
            'This station has no saved reports yet.'
          ) : (
            <span>
              This station is not connected yet. Use station code{' '}
              <strong className="text-slate-900 dark:text-white">{activeStation.code}</strong> in the
              station app, then press Save there.
            </span>
          )}
        </section>
      ) : (
        <>
          {/* Printable Report Sheet */}
          <article className="print-sheet neumorphism-card report-scroll-solid rounded-2xl p-6 space-y-6 text-slate-900 dark:text-slate-100">
            <header className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-700/80">
              <div>
                <h2 className="text-lg font-bold text-[#b91c1c] dark:text-red-400">
                  {report.name || activeStation.name}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {report.addr || activeStation.addr} · TIN{' '}
                  {report.tin || activeStation.tin}
                </p>
              </div>
              <span className="no-print text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                View only
              </span>
            </header>

            <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-slate-700 dark:text-slate-300">
              <span>
                <strong className="text-slate-900 dark:text-white">Report:</strong> #{activeReportNo}
              </span>
              <span>
                <strong className="text-slate-900 dark:text-white">Cashier:</strong> {report.cashier}
              </span>
              <span>
                <strong className="text-slate-900 dark:text-white">Shift:</strong> {report.shift}
              </span>
              <span>
                <strong className="text-slate-900 dark:text-white">Date:</strong>{' '}
                {formatDateShort(report.date)}
              </span>
            </div>

            {/* Summary of Report */}
            <div>
              <h3 className="text-sm font-bold italic text-[#b91c1c] dark:text-red-400 mb-2">
                SUMMARY OF REPORT
              </h3>
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
                <SummaryRow label="PUMP SALES:" sublabel="TOTAL LITERS:" value={formatNum(calc.liters, 3)} />
                <SummaryRow label="" sublabel="TOTAL AMOUNT:" value={formatNum(calc.pump)} bold />
                <SummaryRow label="NON PUMP SALES:" sublabel="OIL AND LUBES:" value={formatNum(calc.oil)} />
                <SummaryRow label="" sublabel="ACCOUNT RECEIVABLES:" value={formatNum(calc.recv)} />
                <SummaryRow label="" sublabel="SERVICES:" value={formatNum(calc.services)} doubleBorder />
                <SummaryRow label="TOTAL SALES AND SERVICES:" sublabel="" value={formatNum(calc.total)} bold doubleBorder />
                <SummaryRow label="LESS:" sublabel="CHARGE SALES:" value={formatNum(calc.charge)} />
                <SummaryRow label="" sublabel="DISBURSEMENT:" value={formatNum(calc.disb)} doubleBorder />
                <SummaryRow label="" sublabel="TOTAL SALES DEDUCTIONS:" value={formatNum(calc.ded)} bold />
                <SummaryRow label="TOTAL ACCOUNTABLE:" sublabel="CASH FOR REMITTANCE:" value={formatNum(calc.due)} bold />
                <SummaryRow label="" sublabel="CASHIER REMITTANCE:" value={formatNum(calc.rem)} />
                <SummaryRow
                  label=""
                  sublabel="Cashier overage/shortage:"
                  value={formatNum(calc.os)}
                  bold
                  danger={calc.os < -0.005}
                />
                <SummaryRow
                  label=""
                  sublabel="Night Shift Overage/Shortage:"
                  value={formatNum(report.nightOS)}
                  bold
                />
              </div>
              <p className="text-sm text-slate-700 dark:text-slate-300 mt-4">
                Prepared by: <span className="font-medium text-slate-900 dark:text-white">{report.prep}</span>
              </p>
            </div>

            {/* Stock Underground */}
            <div>
              <h3 className="text-sm font-bold italic text-[#b91c1c] dark:text-red-400 mb-2">
                STOCK UNDERGROUND
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] text-sm border-collapse tabular-nums">
                  <thead>
                    <tr className="border-b-2 border-slate-900 dark:border-slate-500 text-slate-700 dark:text-slate-300">
                      <th className="py-2 pr-3 text-left font-semibold">Product</th>
                      <th className="py-2 px-2 text-right font-semibold">Beginning</th>
                      <th className="py-2 px-2 text-right font-semibold">Additional</th>
                      <th className="py-2 px-2 text-right font-semibold">Sales</th>
                      <th className="py-2 px-2 text-right font-semibold">Ending</th>
                      <th className="py-2 pl-2 text-right font-semibold">Difference</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono text-[13px] text-slate-800 dark:text-slate-200">
                    {stockRows.map((row) => (
                      <tr key={row.k} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                        <td className="py-2 pr-3 text-left font-sans font-medium text-slate-900 dark:text-white">
                          {row.k}
                        </td>
                        <td className="py-2 px-2 text-right">{formatNum(row.s.b, 3)}</td>
                        <td className="py-2 px-2 text-right">{formatNum(row.s.a, 3)}</td>
                        <td className="py-2 px-2 text-right">{formatNum(calc.byP[row.k].l, 3)}</td>
                        <td className="py-2 px-2 text-right">{formatNum(row.s.e, 3)}</td>
                        <td className="py-2 pl-2 text-right">{formatNum(row.diff, 3)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-slate-300 dark:border-slate-600 font-bold font-mono text-[13px] text-slate-900 dark:text-white">
                      <td className="py-2 pr-3 text-left font-sans">TOTAL</td>
                      <td className="py-2 px-2 text-right">
                        {formatNum(sum(stockRows.map((x) => x.s.b)), 3)}
                      </td>
                      <td className="py-2 px-2 text-right">
                        {formatNum(sum(stockRows.map((x) => x.s.a)), 3)}
                      </td>
                      <td className="py-2 px-2 text-right">{formatNum(calc.liters, 3)}</td>
                      <td className="py-2 px-2 text-right">
                        {formatNum(sum(stockRows.map((x) => x.s.e)), 3)}
                      </td>
                      <td className="py-2 pl-2 text-right">
                        {formatNum(sum(stockRows.map((x) => x.diff)), 3)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            {/* Pump Meter Reading */}
            <div>
              <h3 className="text-sm font-bold italic text-[#b91c1c] dark:text-red-400 mb-2">
                PUMP METER READING
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-sm border-collapse tabular-nums">
                  <thead>
                    <tr className="border-b-2 border-slate-900 dark:border-slate-500 text-slate-700 dark:text-slate-300">
                      <th className="py-2 pr-3 text-left font-semibold">Product</th>
                      <th className="py-2 px-2 text-right font-semibold">Closing</th>
                      <th className="py-2 px-2 text-right font-semibold">Opening</th>
                      <th className="py-2 px-2 text-right font-semibold">Liters</th>
                      <th className="py-2 px-2 text-right font-semibold">Price</th>
                      <th className="py-2 pl-2 text-right font-semibold">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono text-[13px] text-slate-800 dark:text-slate-200">
                    {PUMP_DISPLAY_ORDER.map((product) => {
                      const group = report.pumps
                        .map((p, idx) => ({ p, line: calc.pl[idx] }))
                        .filter((item) => item.p.p === product);
                      if (!group.length) return null;
                      return (
                        <FragmentGroup
                          key={product}
                          product={product}
                          group={group}
                          subLiters={calc.byP[product].l}
                          subAmount={calc.byP[product].a}
                        />
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-slate-300 dark:border-slate-600 font-bold font-mono text-[13px] text-slate-900 dark:text-white">
                      <td className="py-2 pr-3 text-left font-sans">TOTAL</td>
                      <td />
                      <td />
                      <td className="py-2 px-2 text-right">{formatNum(calc.liters, 3)}</td>
                      <td />
                      <td className="py-2 pl-2 text-right">{formatNum(calc.pump)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            {/* Cash Remittance */}
            <LedgerTable
              title="CASH REMITTANCE"
              entries={[...(report.savedRemit || []), ...(report.remit || [])]}
              total={calc.rem}
            />

            {/* Account Receivables */}
            <LedgerTable
              title="ACCOUNT RECEIVABLES"
              entries={[...(report.savedRecv || []), ...(report.recv || [])]}
              total={calc.recv}
            />

            {/* Cash Disbursement */}
            <div>
              <h3 className="text-sm font-bold italic text-[#b91c1c] dark:text-red-400 mb-2">
                CASH DISBURSEMENT
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] text-sm border-collapse tabular-nums">
                  <thead>
                    <tr className="border-b-2 border-slate-900 dark:border-slate-500 text-slate-700 dark:text-slate-300">
                      <th className="py-2 pr-3 text-left font-semibold">Particulars</th>
                      <th className="py-2 px-2 text-right font-semibold">Qty</th>
                      <th className="py-2 px-2 text-right font-semibold">UOM</th>
                      <th className="py-2 px-2 text-right font-semibold">Price</th>
                      <th className="py-2 px-2 text-right font-semibold">Discount</th>
                      <th className="py-2 pl-2 text-right font-semibold">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono text-[13px] text-slate-800 dark:text-slate-200">
                    {disbItems.map((x, idx) => (
                      <tr key={idx}>
                        <td className="py-1.5 pr-3 text-left font-sans text-slate-900 dark:text-white">{x.n}</td>
                        <td className="py-1.5 px-2 text-right">{formatNum(x.q, 0)}</td>
                        <td className="py-1.5 px-2 text-right font-sans">{x.u}</td>
                        <td className="py-1.5 px-2 text-right">{formatNum(x.p)}</td>
                        <td className="py-1.5 px-2 text-right">{formatNum(x.dc)}</td>
                        <td className="py-1.5 pl-2 text-right">{formatNum(x.a)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-slate-300 dark:border-slate-600 font-bold font-mono text-[13px] text-slate-900 dark:text-white">
                      <td className="py-2 pr-3 text-left font-sans">TOTAL</td>
                      <td colSpan={4} />
                      <td className="py-2 pl-2 text-right">{formatNum(calc.disb)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            {/* Oil and Lubes */}
            <div>
              <h3 className="text-sm font-bold italic text-[#b91c1c] dark:text-red-400 mb-2">
                OIL AND LUBES
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[540px] text-sm border-collapse tabular-nums">
                  <thead>
                    <tr className="border-b-2 border-slate-900 dark:border-slate-500 text-slate-700 dark:text-slate-300">
                      <th className="py-2 pr-3 text-left font-semibold">Product</th>
                      <th className="py-2 px-2 text-right font-semibold">Beg.</th>
                      <th className="py-2 px-2 text-right font-semibold">Addition</th>
                      <th className="py-2 px-2 text-right font-semibold">Cash qty</th>
                      <th className="py-2 px-2 text-right font-semibold">Ending</th>
                      <th className="py-2 pl-2 text-right font-semibold">Cash amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono text-[13px] text-slate-800 dark:text-slate-200">
                    {(report.oils || []).map((o, idx) => {
                      const d = calcOilRow(o);
                      return (
                        <tr key={idx}>
                          <td className="py-1.5 pr-3 text-left font-sans text-slate-900 dark:text-white">{o.n}</td>
                          <td className="py-1.5 px-2 text-right">{formatNum(d.b)}</td>
                          <td className="py-1.5 px-2 text-right">{formatNum(d.a)}</td>
                          <td className="py-1.5 px-2 text-right">{formatNum(d.q)}</td>
                          <td className="py-1.5 px-2 text-right">{formatNum(d.e)}</td>
                          <td className="py-1.5 pl-2 text-right">{formatNum(d.amt)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-slate-300 dark:border-slate-600 font-bold font-mono text-[13px] text-slate-900 dark:text-white">
                      <td className="py-2 pr-3 text-left font-sans">TOTAL</td>
                      <td colSpan={4} />
                      <td className="py-2 pl-2 text-right">{formatNum(calc.oil)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            {/* Charge Sales Invoices */}
            <div>
              <h3 className="text-sm font-bold italic text-[#b91c1c] dark:text-red-400 mb-2">
                CHARGE SALES INVOICES
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] text-sm border-collapse tabular-nums">
                  <thead>
                    <tr className="border-b-2 border-slate-900 dark:border-slate-500 text-slate-700 dark:text-slate-300">
                      <th className="py-2 pr-3 text-left font-semibold">Customer</th>
                      <th className="py-2 px-2 text-right font-semibold">Invoice no.</th>
                      <th className="py-2 px-2 text-right font-semibold">Qty</th>
                      <th className="py-2 px-2 text-right font-semibold">Particulars</th>
                      <th className="py-2 pl-2 text-right font-semibold">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono text-[13px] text-slate-800 dark:text-slate-200">
                    {(report.chargeL || []).map((e, idx) => (
                      <tr key={idx}>
                        <td className="py-1.5 pr-3 text-left font-sans text-slate-900 dark:text-white">{e.cu}</td>
                        <td className="py-1.5 px-2 text-right">{e.inv}</td>
                        <td className="py-1.5 px-2 text-right">{e.q}</td>
                        <td className="py-1.5 px-2 text-right font-sans">{e.pt}</td>
                        <td className="py-1.5 pl-2 text-right">{formatNum(e.a)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-slate-300 dark:border-slate-600 font-bold font-mono text-[13px] text-slate-900 dark:text-white">
                      <td className="py-2 pr-3 text-left font-sans">TOTAL</td>
                      <td colSpan={3} />
                      <td className="py-2 pl-2 text-right">{formatNum(calc.charge)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            {/* Discharge Fuel */}
            <div>
              <h3 className="text-sm font-bold italic text-[#b91c1c] dark:text-red-400 mb-2">
                DISCHARGE FUEL
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] text-sm border-collapse tabular-nums">
                  <thead>
                    <tr className="border-b-2 border-slate-900 dark:border-slate-500 text-slate-700 dark:text-slate-300">
                      <th className="py-2 pr-3 text-left font-semibold">Product</th>
                      <th className="py-2 px-2 text-right font-semibold">Qty</th>
                      <th className="py-2 px-2 text-right font-semibold">Cost price</th>
                      <th className="py-2 px-2 text-right font-semibold">Cost amount</th>
                      <th className="py-2 pl-2 text-right font-semibold">Driver</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono text-[13px] text-slate-800 dark:text-slate-200">
                    {(report.disch || []).map((x, idx) => (
                      <tr key={idx}>
                        <td className="py-1.5 pr-3 text-left font-sans text-slate-900 dark:text-white">{x.p}</td>
                        <td className="py-1.5 px-2 text-right">{formatNum(x.q, 3)}</td>
                        <td className="py-1.5 px-2 text-right">{formatNum(x.c)}</td>
                        <td className="py-1.5 px-2 text-right">{formatNum(x.q * x.c, 3)}</td>
                        <td className="py-1.5 pl-2 text-right font-sans">{x.dr || ''}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-slate-300 dark:border-slate-600 font-bold font-mono text-[13px] text-slate-900 dark:text-white">
                      <td className="py-2 pr-3 text-left font-sans">TOTAL</td>
                      <td className="py-2 px-2 text-right">
                        {formatNum(sum((report.disch || []).map((x) => x.q)), 3)}
                      </td>
                      <td />
                      <td className="py-2 px-2 text-right">{formatNum(dischargeTotalCost, 3)}</td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </article>

          {/* Recent Days History */}
          <section className="no-print neumorphism-card report-scroll-solid rounded-2xl p-6">
            <h2 className="text-base font-bold text-[#b91c1c] dark:text-red-400 mb-3">
              Recent days · {activeStation.name}
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-sm border-collapse tabular-nums">
                <thead>
                  <tr className="border-b-2 border-slate-900 dark:border-slate-500 text-slate-700 dark:text-slate-300">
                    <th className="py-2 pr-3 text-left font-semibold">Date</th>
                    <th className="py-2 px-2 text-right font-semibold">Sales</th>
                    <th className="py-2 px-2 text-right font-semibold">Liters</th>
                    <th className="py-2 px-2 text-right font-semibold">To remit</th>
                    <th className="py-2 pl-2 text-right font-semibold">Over / short</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono text-[13px] text-slate-800 dark:text-slate-200">
                  {keys
                    .slice(-14)
                    .reverse()
                    .map((k) => {
                      const z = calcReport(days[k]);
                      const isCurrent = k === activeDate;
                      return (
                        <tr
                          key={k}
                          onClick={() => {
                            onSelectDate(k);
                            window.scrollTo({ top: 0, behavior: 'smooth' });
                          }}
                          className={`cursor-pointer transition-colors ${
                            isCurrent
                              ? 'bg-slate-100 dark:bg-slate-800/90 font-semibold'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                          }`}
                        >
                          <td className="py-2 pr-3 text-left font-sans text-slate-900 dark:text-white">
                            {formatDateShort(reportDateOfKey(k))} · Report{' '}
                            {reportNumberOfKey(k, days[k])}
                          </td>
                          <td className="py-2 px-2 text-right">{formatNum(z.total)}</td>
                          <td className="py-2 px-2 text-right">{formatNum(z.liters, 0)}</td>
                          <td className="py-2 px-2 text-right">{formatNum(z.due)}</td>
                          <td
                            className={`py-2 pl-2 text-right ${
                              z.os < -0.005 ? 'text-[#b3261e] dark:text-rose-400' : ''
                            }`}
                          >
                            {formatNum(z.os)}
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}

function SummaryRow({
  label,
  sublabel,
  value,
  bold = false,
  doubleBorder = false,
  danger = false,
}: {
  label: string;
  sublabel: string;
  value: string;
  bold?: boolean;
  doubleBorder?: boolean;
  danger?: boolean;
}) {
  return (
    <div
      className={`grid grid-cols-[1fr_1fr_auto] gap-3 py-1.5 ${
        bold ? 'font-bold text-slate-900 dark:text-white' : 'text-slate-700 dark:text-slate-300'
      } ${doubleBorder ? 'border-b-[3px] border-double border-slate-900 dark:border-slate-500' : ''}`}
    >
      <span>{label}</span>
      <span>{sublabel}</span>
      <span
        className={`text-right min-w-[7rem] font-mono tabular-nums ${
          danger ? 'text-[#b3261e] dark:text-rose-400' : ''
        }`}
      >
        {value}
      </span>
    </div>
  );
}

function FragmentGroup({
  product,
  group,
  subLiters,
  subAmount,
}: {
  product: FuelProduct;
  group: { p: DailyReportPump; line: { l: number; a: number } }[];
  subLiters: number;
  subAmount: number;
}) {
  return (
    <>
      <tr>
        <td colSpan={6} className="pt-3 pb-1 text-left font-sans font-bold text-[#b91c1c] dark:text-red-400">
          {product}
        </td>
      </tr>
      {group.map((x, idx) => (
        <tr key={idx} className="border-b border-slate-200 dark:border-slate-800">
          <td className="py-1.5 pr-3 text-left font-sans text-slate-900 dark:text-white">
            Pump {idx + 1}
          </td>
          <td className="py-1.5 px-2 text-right">
            {formatNum(x.p.c === '' ? x.p.o : x.p.c, 3)}
          </td>
          <td className="py-1.5 px-2 text-right">
            {formatNum(x.p.o0 !== undefined ? x.p.o0 : x.p.o, 3)}
          </td>
          <td className="py-1.5 px-2 text-right">{formatNum(x.line.l, 3)}</td>
          <td className="py-1.5 px-2 text-right">{formatNum(x.p.pr)}</td>
          <td className="py-1.5 pl-2 text-right">{formatNum(x.line.a)}</td>
        </tr>
      ))}
      <tr className="border-b border-slate-300 dark:border-slate-600 font-bold text-slate-900 dark:text-white">
        <td className="py-1.5 pr-3 text-left font-sans">Sub total</td>
        <td />
        <td />
        <td className="py-1.5 px-2 text-right">{formatNum(subLiters, 3)}</td>
        <td />
        <td className="py-1.5 pl-2 text-right">{formatNum(subAmount)}</td>
      </tr>
    </>
  );
}

type DailyReportPump = {
  p: FuelProduct;
  o: number;
  o0?: number;
  c: number | string;
  pr: number;
};

function LedgerTable({
  title,
  entries,
  total,
}: {
  title: string;
  entries: { d: string; t: string; cn: string; a: number; m?: string }[];
  total: number;
}) {
  return (
    <div>
      <h3 className="text-sm font-bold italic text-[#b91c1c] dark:text-red-400 mb-2">{title}</h3>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-sm border-collapse tabular-nums">
          <thead>
            <tr className="border-b-2 border-slate-900 dark:border-slate-500 text-slate-700 dark:text-slate-300">
              <th className="py-2 pr-3 text-left font-semibold">Date</th>
              <th className="py-2 px-2 text-right font-semibold">Time</th>
              <th className="py-2 px-2 text-right font-semibold">Cashier</th>
              <th className="py-2 px-2 text-right font-semibold">Amount</th>
              <th className="py-2 pl-2 text-right font-semibold">Message</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono text-[13px] text-slate-800 dark:text-slate-200">
            {entries.map((e, idx) => (
              <tr key={idx}>
                <td className="py-1.5 pr-3 text-left font-sans text-slate-900 dark:text-white">
                  {formatDateShort(e.d)}
                </td>
                <td className="py-1.5 px-2 text-right">{e.t}</td>
                <td className="py-1.5 px-2 text-right font-sans">{e.cn}</td>
                <td className="py-1.5 px-2 text-right">{formatNum(e.a)}</td>
                <td className="py-1.5 pl-2 text-left font-sans text-slate-600 dark:text-slate-400">
                  {e.m || ''}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-slate-300 dark:border-slate-600 font-bold font-mono text-[13px] text-slate-900 dark:text-white">
              <td className="py-2 pr-3 text-left font-sans">TOTAL</td>
              <td colSpan={2} />
              <td className="py-2 px-2 text-right">{formatNum(total)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

function ReportArticleSkeleton() {
  return (
    <article
      aria-busy="true"
      aria-label="Loading station daily report"
      className="print-sheet neumorphism-card report-scroll-solid rounded-2xl p-6 space-y-6"
    >
      {/* Header */}
      <header className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200 dark:border-zinc-800">
        <div className="space-y-2 flex-1 min-w-[200px]">
          <div className="report-skeleton-bar h-6 w-52 max-w-full" />
          <div className="report-skeleton-bar h-3.5 w-72 max-w-full" />
        </div>
        <div className="report-skeleton-bar h-3.5 w-20" />
      </header>

      {/* Metadata strip */}
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <div className="report-skeleton-bar h-4 w-24" />
        <div className="report-skeleton-bar h-4 w-32" />
        <div className="report-skeleton-bar h-4 w-20" />
        <div className="report-skeleton-bar h-4 w-28" />
      </div>

      {/* Summary of Report */}
      <div className="space-y-2.5">
        <div className="report-skeleton-bar h-4 w-44 mb-3" />
        {Array.from({ length: 8 }).map((_, idx) => (
          <div
            key={idx}
            className="grid grid-cols-[1fr_1fr_auto] gap-4 py-1.5 border-b border-slate-100 dark:border-zinc-800/80"
          >
            <div className={`report-skeleton-bar h-4 ${idx % 2 === 0 ? 'w-32' : 'w-20 opacity-60'}`} />
            <div className="report-skeleton-bar h-4 w-36 max-w-full" />
            <div className="report-skeleton-bar h-4 w-24" />
          </div>
        ))}
      </div>

      {/* Stock Underground & Pump Meter tables */}
      {[3, 4].map((rowCount, tableIdx) => (
        <div key={tableIdx} className="space-y-2.5 pt-2">
          <div className="report-skeleton-bar h-4 w-48 mb-3" />
          <div className="grid grid-cols-6 gap-3 pb-2 border-b-2 border-slate-200 dark:border-zinc-700">
            {Array.from({ length: 6 }).map((__, colIdx) => (
              <div key={colIdx} className="report-skeleton-bar h-3.5 w-full" />
            ))}
          </div>
          {Array.from({ length: rowCount }).map((_, rowIdx) => (
            <div
              key={rowIdx}
              className="grid grid-cols-6 gap-3 py-2 border-b border-slate-100 dark:border-zinc-800/80"
            >
              {Array.from({ length: 6 }).map((__, colIdx) => (
                <div
                  key={colIdx}
                  className={`report-skeleton-bar h-4 ${colIdx === 0 ? 'w-20' : 'w-full'}`}
                />
              ))}
            </div>
          ))}
        </div>
      ))}
    </article>
  );
}

