import { Fragment, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ToinkLogo } from '../components/ToinkLogo';
import { calcOilRow, calcReport, calcStockRow, formatNum, getPumpOrder, sum } from '../lib/toinkEngine';
import type { DailyReport, FuelProduct, Station, StationConfig } from '../types/toink';
import { FUEL_PRODUCTS } from '../types/toink';
import { AnimatedNumericString } from './AnimatedNumber';

interface StationReportTabProps {
  station: Station;
  config: StationConfig;
  report: DailyReport;
}

type BlockKey =
  | 'header'
  | 'summary'
  | 'stock'
  | 'pumps'
  | 'cash'
  | 'disb'
  | 'oils'
  | 'charge'
  | 'disch';

const BLOCK_ORDER: BlockKey[] = [
  'header',
  'summary',
  'stock',
  'pumps',
  'cash',
  'disb',
  'oils',
  'charge',
  'disch',
];

const SPLITTABLE_BLOCKS = new Set<BlockKey>(['pumps', 'disb', 'oils', 'charge', 'disch']);

interface PageSlice {
  key: BlockKey;
  start?: number;
  end?: number;
  isFirstSlice: boolean;
  isLastSlice: boolean;
}

type PumpFlatRow =
  | { type: 'group'; product: FuelProduct }
  | {
      type: 'pump';
      product: FuelProduct;
      p: DailyReport['pumps'][number];
      l: { l: number; a: number };
    }
  | { type: 'subtotal'; product: FuelProduct; subL: number; subA: number };

// Long Bond Paper (8.5" x 13") dimensions at 96 CSS px/inch
const PAPER_HEIGHT_PX = 1248;
const SHEET_PAD_TOP = 36;
const SHEET_PAD_BOTTOM = 28;
const SHEET_FOOTER_H = 40;
const CONT_HEADER_H = 42;
const BLOCK_GAP = 20;
const PAGE_1_BODY_MAX = PAPER_HEIGHT_PX - SHEET_PAD_TOP - SHEET_PAD_BOTTOM - SHEET_FOOTER_H - 12; // 1132px
const PAGE_N_BODY_MAX = PAGE_1_BODY_MAX - CONT_HEADER_H; // 1090px

export function StationReportTab({ station, config, report }: StationReportTabProps) {
  const pumpOrder = useMemo(() => getPumpOrder(config.pumpOrder), [config.pumpOrder]);
  const calc = useMemo(() => calcReport(report), [report]);
  const now = useMemo(() => new Date(), [report]);
  const d = new Date(`${report.date}T00:00`);
  const ds = Number.isNaN(d.getTime())
    ? report.date
    : d.toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric' });

  const stockRows = FUEL_PRODUCTS.map((k) => {
    const s = calcStockRow(report.stock?.[k], calc.byP[k].l);
    return { k, s, diff: s.diff };
  });

  const remList = [...(report.savedRemit || []), ...(report.remit || [])].map(
    (e) => Number(e.a) || 0
  );
  const recvList = [...(report.savedRecv || []), ...(report.recv || [])].map(
    (e) => Number(e.a) || 0
  );
  const disbItems = [...(report.savedDisbL || []), ...(report.disbL || [])].flatMap(
    (e) => e.items || []
  );
  const dischCost = sum((report.disch || []).map((x) => x.q * x.c));

  const pumpFlatRows = useMemo<PumpFlatRow[]>(() => {
    const out: PumpFlatRow[] = [];
    for (const k of pumpOrder) {
      const rs = (report.pumps || [])
        .map((p, idx) => ({ p, l: calc.pl[idx] }))
        .filter((x) => x.p.p === k);
      if (!rs.length) continue;
      out.push({ type: 'group', product: k });
      for (const r of rs) {
        out.push({ type: 'pump', product: k, p: r.p, l: r.l });
      }
      out.push({
        type: 'subtotal',
        product: k,
        subL: calc.byP[k].l,
        subA: calc.byP[k].a,
      });
    }
    return out;
  }, [pumpOrder, report.pumps, calc]);

  const measureRef = useRef<HTMLDivElement | null>(null);
  const [pages, setPages] = useState<PageSlice[][]>(() => [
    BLOCK_ORDER.map((key) => ({ key, isFirstSlice: true, isLastSlice: true })),
  ]);

  useLayoutEffect(() => {
    const root = measureRef.current;
    if (!root) return;

    const nextPages: PageSlice[][] = [[]];
    let pageIdx = 0;
    let usedHeight = 0;

    const getMax = (idx: number) => (idx === 0 ? PAGE_1_BODY_MAX : PAGE_N_BODY_MAX);

    const startNewPage = () => {
      nextPages.push([]);
      pageIdx += 1;
      usedHeight = 0;
    };

    for (const key of BLOCK_ORDER) {
      const el = root.querySelector(`[data-block="${key}"]`) as HTMLElement | null;
      if (!el) continue;

      const fullH = el.getBoundingClientRect().height;
      const gap = nextPages[pageIdx].length > 0 ? BLOCK_GAP : 0;
      const maxH = getMax(pageIdx);

      if (usedHeight + gap + fullH <= maxH) {
        nextPages[pageIdx].push({ key, isFirstSlice: true, isLastSlice: true });
        usedHeight += gap + fullH;
        continue;
      }

      if (!SPLITTABLE_BLOCKS.has(key)) {
        if (nextPages[pageIdx].length > 0) {
          startNewPage();
        }
        nextPages[pageIdx].push({ key, isFirstSlice: true, isLastSlice: true });
        usedHeight += fullH;
        continue;
      }

      // Splittable table logic
      const rowEls = Array.from(el.querySelectorAll('tbody > tr')) as HTMLElement[];
      const rowHeights = rowEls.map((r) => r.getBoundingClientRect().height);

      // If table has no rows or fits cleanly on a single fresh page, move it whole to the next sheet
      if (rowHeights.length === 0 || fullH <= PAGE_N_BODY_MAX) {
        if (nextPages[pageIdx].length > 0) {
          startNewPage();
        }
        nextPages[pageIdx].push({ key, isFirstSlice: true, isLastSlice: true });
        usedHeight += fullH;
        continue;
      }

      // Table is taller than one full Long Bond sheet: split across sheets by rows
      const titleH =
        (el.querySelector('[data-part="title"]')?.getBoundingClientRect().height || 0) + 8;
      const theadH = el.querySelector('thead')?.getBoundingClientRect().height || 0;
      const tfootH = el.querySelector('tfoot')?.getBoundingClientRect().height || 0;
      const minChunkH = titleH + theadH + rowHeights[0] + (rowHeights[1] ?? 0);

      if (
        nextPages[pageIdx].length > 0 &&
        usedHeight + BLOCK_GAP + minChunkH > getMax(pageIdx)
      ) {
        startNewPage();
      }

      let cursor = 0;
      while (cursor < rowHeights.length) {
        const curGap = nextPages[pageIdx].length > 0 ? BLOCK_GAP : 0;
        const avail = getMax(pageIdx) - usedHeight - curGap;
        let chunkH = titleH + theadH;
        let end = cursor;

        while (end < rowHeights.length) {
          const rH = rowHeights[end];
          const isLastIfTaken = end === rowHeights.length - 1;
          const needed = chunkH + rH + (isLastIfTaken ? tfootH : 0);
          if (needed <= avail || end === cursor) {
            chunkH += rH;
            end += 1;
          } else {
            break;
          }
        }

        // Prevent tfoot from sitting alone if we reached the last row without room for tfoot
        if (end === rowHeights.length && end - cursor > 1 && chunkH + tfootH > avail) {
          end -= 1;
          chunkH -= rowHeights[end];
        }

        const isLastSlice = end === rowHeights.length;
        const totalChunkH = chunkH + (isLastSlice ? tfootH : 0);

        nextPages[pageIdx].push({
          key,
          start: cursor,
          end,
          isFirstSlice: cursor === 0,
          isLastSlice,
        });
        usedHeight += curGap + totalChunkH;
        cursor = end;

        if (cursor < rowHeights.length) {
          startNewPage();
        }
      }
    }

    const filtered = nextPages.filter((p) => p.length > 0);
    const resolved = filtered.length
      ? filtered
      : [BLOCK_ORDER.map((key) => ({ key, isFirstSlice: true, isLastSlice: true }))];
    const nextSig = JSON.stringify(resolved);
    setPages((prev) => (JSON.stringify(prev) === nextSig ? prev : resolved));
  }, [report, station, pumpFlatRows, disbItems.length, ds]);

  const renderBlock = (slice: PageSlice) => {
    const { key, start, end, isFirstSlice, isLastSlice } = slice;

    switch (key) {
      case 'header':
        return (
          <div data-block="header" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <ToinkLogo className="h-14 w-auto shrink-0" />
                <div>
                  <div className="text-lg font-extrabold tracking-wide text-slate-900">
                    {report.name || station.name}
                  </div>
                  <div className="text-xs text-slate-600">
                    {report.addr || station.addr || '—'}
                  </div>
                  <div className="text-xs text-slate-600">
                    TIN: {report.tin || station.tin || '000-000-000-0000'}
                  </div>
                  <div className="text-xs text-slate-600">
                    Contact No.: {report.contact || station.phone || '(000)-000-0000'}
                  </div>
                </div>
              </div>

              <div className="text-right text-xs italic text-slate-600">
                <div className="font-bold not-italic text-slate-800">Date/Time Run</div>
                <div>
                  {now.toLocaleDateString('en-US', {
                    weekday: 'long',
                    year: 'numeric',
                    month: 'long',
                    day: 'numeric',
                  })}
                </div>
                <div>{now.toLocaleTimeString('en-US')}</div>
              </div>
            </div>

            <div className="border-t-2 border-dotted border-slate-800 pt-3">
              <div className="text-center font-extrabold text-base tracking-wide text-slate-900">
                DAILY REPORT {report.reportNo ? `· REPORT ${report.reportNo}` : ''}
              </div>
              <div className="flex flex-wrap justify-between gap-4 text-sm mt-2 pb-2 border-b-2 border-slate-900">
                <span>
                  <strong>Cashier Name:</strong> {report.cashier || '—'}
                </span>
                <span>
                  <strong>Shift:</strong> {report.shift || 'First'}
                </span>
                <span>
                  <strong>Date:</strong> {ds}
                </span>
              </div>
            </div>
          </div>
        );

      case 'summary':
        return (
          <div data-block="summary">
            <h3 className="text-sm font-bold italic text-[#b91c1c] mb-2">
              SUMMARY OF REPORT
            </h3>
            <div className="text-sm space-y-1">
              <Row label="PUMP SALES:" sub="TOTAL LITERS:" val={formatNum(calc.liters, 3)} />
              <Row label="" sub="TOTAL AMOUNT:" val={formatNum(calc.pump)} bold />
              <Row label="NON PUMP SALES:" sub="OIL AND LUBES:" val={formatNum(calc.oil)} />
              <Row label="" sub="ACCESSORIES:" val="0.00" />
              <Row label="" sub="FILTERS:" val="0.00" />
              <Row label="" sub="UNIFORMS:" val="0.00" dbl />
              <Row label="" sub="TOTAL NON PUMP SALES:" val={formatNum(calc.oil)} bold />
              <Row label="" sub="ACCOUNT RECEIVABLES:" val={formatNum(calc.recv)} />
              <Row label="" sub="SERVICES:" val={formatNum(calc.services)} dbl />
              <Row
                label="TOTAL SALES AND SERVICES:"
                sub=""
                val={formatNum(calc.total)}
                bold
                dbl
              />
              <Row label="LESS:" sub="CHARGE SALES:" val={formatNum(calc.charge)} />
              <Row label="" sub="DISBURSEMENT:" val={formatNum(calc.disb)} dbl />
              <Row label="" sub="TOTAL SALES DEDUCTIONS:" val={formatNum(calc.ded)} bold />
              <Row
                label="TOTAL ACCOUNTABLE:"
                sub="CASH FOR REMITTANCE:"
                val={formatNum(calc.due)}
              />
              <Row label="" sub="CASHIER REMITTANCE:" val={formatNum(calc.rem)} />
              <Row
                label=""
                sub="Cashier overage/shortage:"
                val={formatNum(calc.os)}
                danger={calc.os < -0.005}
              />
              <Row
                label=""
                sub="Night Shift Overage/Shortage:"
                val={formatNum(report.nightOS)}
                bold
              />
            </div>

            <div className="grid grid-cols-2 gap-8 mt-8 mb-2 text-xs font-bold text-slate-800">
              <div className="border-t border-slate-900 pt-1">
                CHECKED BY: {config.mgr?.name || station.mgr || ''}
              </div>
              <div className="border-t border-slate-900 pt-1">AUDITED BY:</div>
            </div>
            <div className="text-sm text-slate-700">Prepared By: {report.prep || '—'}</div>
          </div>
        );

      case 'stock':
        return (
          <div data-block="stock">
            <h3 className="text-sm font-bold italic text-[#b91c1c] mb-2">
              STOCK UNDERGROUND
            </h3>
            <table className="w-full text-sm border-collapse tabular-nums">
              <thead>
                <tr className="border-b-2 border-slate-900 text-xs">
                  <th className="py-1.5 text-left">PRODUCT NAME</th>
                  <th className="py-1.5 text-right">BEGINNING</th>
                  <th className="py-1.5 text-right">ADDITIONAL</th>
                  <th className="py-1.5 text-right">SALES</th>
                  <th className="py-1.5 text-right">ENDING</th>
                  <th className="py-1.5 text-right">DIFFERENCE</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 font-mono text-[13px]">
                {stockRows.map((r) => (
                  <tr key={r.k}>
                    <td className="py-1.5 text-left font-sans">{r.k}</td>
                    <td className="py-1.5 text-right">{formatNum(r.s.b, 3)}</td>
                    <td className="py-1.5 text-right">{formatNum(r.s.a, 3)}</td>
                    <td className="py-1.5 text-right">{formatNum(calc.byP[r.k].l, 3)}</td>
                    <td className="py-1.5 text-right">{formatNum(r.s.e, 3)}</td>
                    <td className="py-1.5 text-right">{formatNum(r.diff, 3)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-300 font-bold font-mono text-[13px]">
                  <td className="py-1.5 text-left font-sans">TOTAL</td>
                  <td className="py-1.5 text-right">
                    {formatNum(sum(stockRows.map((r) => r.s.b)), 3)}
                  </td>
                  <td className="py-1.5 text-right">
                    {formatNum(sum(stockRows.map((r) => r.s.a)), 3)}
                  </td>
                  <td className="py-1.5 text-right">{formatNum(calc.liters, 3)}</td>
                  <td className="py-1.5 text-right">
                    {formatNum(sum(stockRows.map((r) => r.s.e)), 3)}
                  </td>
                  <td className="py-1.5 text-right">
                    {formatNum(sum(stockRows.map((r) => r.diff)), 3)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        );

      case 'pumps': {
        const rows = pumpFlatRows.slice(start ?? 0, end ?? pumpFlatRows.length);
        return (
          <div data-block="pumps" className="pt-3 border-t-2 border-dotted border-slate-800">
            <h3 data-part="title" className="text-sm font-bold italic text-[#b91c1c] mb-2">
              PUMP METER READING{!isFirstSlice ? ' (CONTINUED)' : ''}
            </h3>
            <table className="w-full text-sm border-collapse tabular-nums">
              <thead>
                <tr className="border-b-2 border-slate-900 text-xs">
                  <th className="py-1.5 text-left">PRODUCT</th>
                  <th className="py-1.5 text-right">CLOSING</th>
                  <th className="py-1.5 text-right">OPENING</th>
                  <th className="py-1.5 text-right">LITERS</th>
                  <th className="py-1.5 text-right">PRICE</th>
                  <th className="py-1.5 text-right">AMOUNT</th>
                </tr>
              </thead>
              <tbody className="font-mono text-[13px]">
                {rows.map((row, idx) => {
                  if (row.type === 'group') {
                    return (
                      <tr key={`g-${row.product}-${idx}`}>
                        <td
                          colSpan={6}
                          className="pt-2.5 pb-1 text-left font-sans font-bold text-[#b91c1c]"
                        >
                          {row.product === 'Diesel' ? 'Diesel' : `Gasoline — ${row.product}`}
                        </td>
                      </tr>
                    );
                  }
                  if (row.type === 'subtotal') {
                    return (
                      <tr key={`s-${row.product}-${idx}`} className="border-b border-slate-300 font-bold">
                        <td className="py-1 text-left font-sans">Sub total</td>
                        <td />
                        <td />
                        <td className="py-1 text-right">{formatNum(row.subL, 3)}</td>
                        <td />
                        <td className="py-1 text-right">{formatNum(row.subA)}</td>
                      </tr>
                    );
                  }
                  return (
                    <tr key={`p-${row.product}-${idx}`} className="border-b border-slate-200">
                      <td className="py-1 text-left font-sans">{row.product}</td>
                      <td className="py-1 text-right">
                        {formatNum(row.p.c === '' ? row.p.o : row.p.c, 3)}
                      </td>
                      <td className="py-1 text-right">
                        {formatNum(row.p.o0 !== undefined ? row.p.o0 : row.p.o, 3)}
                      </td>
                      <td className="py-1 text-right">{formatNum(row.l.l, 3)}</td>
                      <td className="py-1 text-right">{formatNum(row.p.pr)}</td>
                      <td className="py-1 text-right">{formatNum(row.l.a)}</td>
                    </tr>
                  );
                })}
              </tbody>
              {isLastSlice && (
                <tfoot>
                  <tr className="border-t-2 border-slate-300 font-bold font-mono text-[13px]">
                    <td className="py-1.5 text-left font-sans">TOTAL</td>
                    <td />
                    <td />
                    <td className="py-1.5 text-right">{formatNum(calc.liters, 3)}</td>
                    <td />
                    <td className="py-1.5 text-right">{formatNum(calc.pump)}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        );
      }

      case 'cash':
        return (
          <div data-block="cash" className="grid grid-cols-2 gap-6">
            <div>
              <h3 className="text-sm font-bold italic text-[#b91c1c] mb-2">
                CASH REMITTANCE
              </h3>
              <table className="w-full text-sm border-collapse tabular-nums font-mono text-[13px]">
                <tbody className="divide-y divide-slate-200">
                  {remList.map((v, idx) => (
                    <tr key={idx}>
                      <td className="py-1 text-left font-sans">Cash</td>
                      <td className="py-1 text-right">{formatNum(v)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-300 font-bold">
                    <td className="py-1.5 text-left font-sans">TOTAL</td>
                    <td className="py-1.5 text-right">{formatNum(calc.rem)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <div>
              <h3 className="text-sm font-bold italic text-[#b91c1c] mb-2">
                ACCOUNT RECEIVABLES
              </h3>
              <table className="w-full text-sm border-collapse tabular-nums font-mono text-[13px]">
                <tbody className="divide-y divide-slate-200">
                  {recvList.map((v, idx) => (
                    <tr key={idx}>
                      <td className="py-1 text-left font-sans">Cash</td>
                      <td className="py-1 text-right">{formatNum(v)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-300 font-bold">
                    <td className="py-1.5 text-left font-sans">TOTAL</td>
                    <td className="py-1.5 text-right">{formatNum(calc.recv)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        );

      case 'disb': {
        const rows = disbItems.slice(start ?? 0, end ?? disbItems.length);
        return (
          <div data-block="disb">
            <h3 data-part="title" className="text-sm font-bold italic text-[#b91c1c] mb-2">
              CASH DISBURSEMENT{!isFirstSlice ? ' (CONTINUED)' : ''}
            </h3>
            <table className="w-full text-sm border-collapse tabular-nums">
              <thead>
                <tr className="border-b-2 border-slate-900 text-xs">
                  <th className="py-1.5 text-left">PARTICULARS</th>
                  <th className="py-1.5 text-right">QTY.</th>
                  <th className="py-1.5 text-right">UOM</th>
                  <th className="py-1.5 text-right">PRICE</th>
                  <th className="py-1.5 text-right">DISCOUNT</th>
                  <th className="py-1.5 text-right">AMOUNT</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 font-mono text-[13px]">
                {rows.map((i, idx) => (
                  <tr key={idx}>
                    <td className="py-1.5 text-left font-sans">{i.n}</td>
                    <td className="py-1.5 text-right">{formatNum(i.q, 0)}</td>
                    <td className="py-1.5 text-right font-sans">{i.u}</td>
                    <td className="py-1.5 text-right">{formatNum(i.p)}</td>
                    <td className="py-1.5 text-right">{formatNum(i.dc)}</td>
                    <td className="py-1.5 text-right">{formatNum(i.a)}</td>
                  </tr>
                ))}
              </tbody>
              {isLastSlice && (
                <tfoot>
                  <tr className="border-t-2 border-slate-300 font-bold font-mono text-[13px]">
                    <td className="py-1.5 text-left font-sans">TOTAL</td>
                    <td className="py-1.5 text-right">
                      {formatNum(sum(disbItems.map((i) => i.q)), 0)}
                    </td>
                    <td colSpan={3} />
                    <td className="py-1.5 text-right">{formatNum(calc.disb)}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        );
      }

      case 'oils': {
        const allOils = report.oils || [];
        const rows = allOils.slice(start ?? 0, end ?? allOils.length);
        return (
          <div data-block="oils" className="pt-3 border-t-2 border-dotted border-slate-800">
            <h3 data-part="title" className="text-sm font-bold italic text-[#b91c1c] mb-2">
              OIL AND LUBES{!isFirstSlice ? ' (CONTINUED)' : ''}
            </h3>
            <table className="w-full text-sm border-collapse tabular-nums">
              <thead>
                <tr className="border-b-2 border-slate-900 text-xs">
                  <th className="py-1.5 text-left">PRODUCT NAME</th>
                  <th className="py-1.5 text-right">BEG.</th>
                  <th className="py-1.5 text-right">ADDITION</th>
                  <th className="py-1.5 text-right">CASH QTY.</th>
                  <th className="py-1.5 text-right">ENDING</th>
                  <th className="py-1.5 text-right">CASH AMOUNT</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 font-mono text-[13px]">
                {rows.map((o, idx) => {
                  const od = calcOilRow(o);
                  return (
                    <tr key={idx}>
                      <td className="py-1.5 text-left font-sans">{o.n}</td>
                      <td className="py-1.5 text-right">{formatNum(od.b)}</td>
                      <td className="py-1.5 text-right">{formatNum(od.a)}</td>
                      <td className="py-1.5 text-right">{formatNum(od.q)}</td>
                      <td className="py-1.5 text-right">{formatNum(od.e)}</td>
                      <td className="py-1.5 text-right">{formatNum(od.amt)}</td>
                    </tr>
                  );
                })}
              </tbody>
              {isLastSlice && (
                <tfoot>
                  <tr className="border-t-2 border-slate-300 font-bold font-mono text-[13px]">
                    <td className="py-1.5 text-left font-sans">TOTAL</td>
                    <td className="py-1.5 text-right">
                      {formatNum(sum(allOils.map((o) => calcOilRow(o).b)))}
                    </td>
                    <td className="py-1.5 text-right">
                      {formatNum(sum(allOils.map((o) => calcOilRow(o).a)))}
                    </td>
                    <td className="py-1.5 text-right">
                      {formatNum(sum(allOils.map((o) => calcOilRow(o).q)))}
                    </td>
                    <td className="py-1.5 text-right">
                      {formatNum(sum(allOils.map((o) => calcOilRow(o).e)))}
                    </td>
                    <td className="py-1.5 text-right">{formatNum(calc.oil)}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        );
      }

      case 'charge': {
        const allCharges = report.chargeL || [];
        const rows = allCharges.slice(start ?? 0, end ?? allCharges.length);
        return (
          <div data-block="charge">
            <h3 data-part="title" className="text-sm font-bold italic text-[#b91c1c] mb-2">
              CHARGE SALES INVOICES{!isFirstSlice ? ' (CONTINUED)' : ''}
            </h3>
            <table className="w-full text-sm border-collapse tabular-nums">
              <thead>
                <tr className="border-b-2 border-slate-900 text-xs">
                  <th className="py-1.5 text-left">CUSTOMER NAME</th>
                  <th className="py-1.5 text-right">INVOICE NO.</th>
                  <th className="py-1.5 text-right">QTY.</th>
                  <th className="py-1.5 text-right">PARTICULARS</th>
                  <th className="py-1.5 text-right">AMOUNT</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 font-mono text-[13px]">
                {rows.map((e, idx) => (
                  <tr key={idx}>
                    <td className="py-1.5 text-left font-sans">{e.cu}</td>
                    <td className="py-1.5 text-right">{e.inv}</td>
                    <td className="py-1.5 text-right">{e.q}</td>
                    <td className="py-1.5 text-right font-sans">{e.pt}</td>
                    <td className="py-1.5 text-right">{formatNum(e.a)}</td>
                  </tr>
                ))}
              </tbody>
              {isLastSlice && (
                <tfoot>
                  <tr className="border-t-2 border-slate-300 font-bold font-mono text-[13px]">
                    <td className="py-1.5 text-left font-sans">TOTAL</td>
                    <td colSpan={3} />
                    <td className="py-1.5 text-right">{formatNum(calc.charge)}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        );
      }

      case 'disch': {
        const allDisch = report.disch || [];
        const rows = allDisch.slice(start ?? 0, end ?? allDisch.length);
        return (
          <div data-block="disch">
            <h3 data-part="title" className="text-sm font-bold italic text-[#b91c1c] mb-2">
              DISCHARGE FUEL{!isFirstSlice ? ' (CONTINUED)' : ''}
            </h3>
            <table className="w-full text-sm border-collapse tabular-nums">
              <thead>
                <tr className="border-b-2 border-slate-900 text-xs">
                  <th className="py-1.5 text-left">PRODUCT NAME</th>
                  <th className="py-1.5 text-right">QTY.</th>
                  <th className="py-1.5 text-right">COST PRICE</th>
                  <th className="py-1.5 text-right">COST AMOUNT</th>
                  <th className="py-1.5 text-right">DRIVER</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 font-mono text-[13px]">
                {rows.map((x, idx) => (
                  <tr key={idx}>
                    <td className="py-1.5 text-left font-sans">{x.p}</td>
                    <td className="py-1.5 text-right">{formatNum(x.q, 3)}</td>
                    <td className="py-1.5 text-right">{formatNum(x.c)}</td>
                    <td className="py-1.5 text-right">{formatNum(x.q * x.c, 3)}</td>
                    <td className="py-1.5 text-right font-sans">{x.dr || ''}</td>
                  </tr>
                ))}
              </tbody>
              {isLastSlice && (
                <tfoot>
                  <tr className="border-t-2 border-slate-300 font-bold font-mono text-[13px]">
                    <td className="py-1.5 text-left font-sans">TOTAL</td>
                    <td className="py-1.5 text-right">
                      {formatNum(sum(allDisch.map((x) => x.q)), 3)}
                    </td>
                    <td />
                    <td className="py-1.5 text-right">{formatNum(dischCost, 3)}</td>
                    <td />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        );
      }
    }
  };

  return (
    <article className="print-sheet bond-paper-article relative w-full overflow-x-auto bg-slate-200/75 border border-slate-300/80 rounded-xl p-4 sm:p-8">
      {/* Hidden fixed-width measurement stage matching Long Bond printable width (736px) */}
      <div
        ref={measureRef}
        aria-hidden="true"
        className="no-print pointer-events-none fixed left-[-99999px] top-0 w-[736px] space-y-5 opacity-0"
      >
        {BLOCK_ORDER.map((key) => (
          <Fragment key={key}>
            {renderBlock({ key, isFirstSlice: true, isLastSlice: true })}
          </Fragment>
        ))}
      </div>

      {/* Paper size summary bar */}
      <div className="no-print mx-auto w-[816px] flex items-center justify-between text-xs text-slate-600 mb-3 px-1">
        <span className="font-semibold text-slate-700">
          Long Bond Paper Layout (8.5&quot; × 13&quot;)
        </span>
        <span className="font-mono">
          {pages.length} {pages.length === 1 ? 'sheet' : 'sheets'}
        </span>
      </div>

      {/* Stacked Long Bond Paper Sheets */}
      <div className="bond-paper-stack mx-auto w-[816px] flex flex-col gap-6">
        {pages.map((pageSlices, pageIdx) => (
          <section
            key={pageIdx}
            className="bond-paper-sheet bg-white border border-slate-300 shadow-[0_12px_32px_rgba(15,23,42,0.12),0_2px_6px_rgba(15,23,42,0.06)] w-[816px] h-[1248px] px-10 pt-9 pb-7 flex flex-col justify-between box-border"
          >
            <div className="flex-1 min-h-0 flex flex-col">
              {pageIdx > 0 && (
                <div className="flex items-center justify-between text-[11px] text-slate-500 border-b border-slate-300 pb-2 mb-4 shrink-0">
                  <span className="font-bold text-slate-700">
                    {report.name || station.name} · DAILY REPORT{' '}
                    {report.reportNo ? `(Report ${report.reportNo})` : ''}
                  </span>
                  <span>
                    Cashier: {report.cashier || '—'} · Date: {ds} · Continued
                  </span>
                </div>
              )}

              <div className="space-y-5">
                {pageSlices.map((slice, idx) => (
                  <Fragment key={`${slice.key}-${slice.start ?? 'full'}-${idx}`}>
                    {renderBlock(slice)}
                  </Fragment>
                ))}
              </div>
            </div>

            <footer className="pt-3 mt-3 border-t border-slate-200 flex items-center justify-between text-[11px] text-slate-500 shrink-0">
              <span>
                {report.name || station.name} · {ds}
              </span>
              <span className="font-mono">
                Page {pageIdx + 1} of {pages.length} · Long Bond (8.5&quot; × 13&quot;)
              </span>
            </footer>
          </section>
        ))}
      </div>
    </article>
  );
}

function Row({
  label,
  sub,
  val,
  bold = false,
  dbl = false,
  danger = false,
}: {
  label: string;
  sub: string;
  val: string;
  bold?: boolean;
  dbl?: boolean;
  danger?: boolean;
}) {
  return (
    <div
      className={`grid grid-cols-[1fr_1fr_auto] gap-3 py-1 ${
        bold ? 'font-bold text-slate-900' : 'text-slate-700'
      } ${dbl ? 'border-b-[3px] border-double border-slate-900 pb-1.5 mb-1' : ''}`}
    >
      <span>{label}</span>
      <span>{sub}</span>
      <span
        className={`text-right min-w-[7rem] font-mono tabular-nums ${
          danger ? 'text-[#b3261e]' : ''
        }`}
      >
        <AnimatedNumericString val={val} />
      </span>
    </div>
  );
}
