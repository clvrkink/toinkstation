import { Fragment, useRef, useState } from 'react';
import { AlertTriangle, FileText, Lock, Pencil, Plus, Save, Trash2, X } from 'lucide-react';
import {
  calcOilRow,
  calcReport,
  calcStockRow,
  compareReportKeys,
  formatDateShort,
  formatNum,
  getPumpOrder,
  makeReportKey,
  reportDateOfKey,
  reportNumberOfKey,
  sum,
} from '../lib/toinkEngine';
import type {
  ChargeEntry,
  DailyReport,
  DisbEntry,
  DisbItem,
  FuelProduct,
  LedgerEntry,
  OilEntry,
  PumpReading,
  StationConfig,
  StockEntry,
} from '../types/toink';
import { FUEL_PRODUCTS } from '../types/toink';
import { AnimatedNumber } from './AnimatedNumber';

const PUMP_ORDER: FuelProduct[] = ['Diesel', 'Super', 'Unleaded'];

function currentTimeStr(): string {
  return new Date().toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
}

function isEnterKey(e: React.KeyboardEvent<HTMLInputElement>): boolean {
  return (
    e.key === 'Enter' ||
    e.code === 'NumpadEnter' ||
    e.keyCode === 13 ||
    e.which === 13
  );
}

function focusTableCell(el: HTMLInputElement | null | undefined): void {
  if (!el) return;
  el.focus();
  el.scrollIntoView({ block: 'nearest' });
  try {
    el.select();
  } catch {
    // Some browsers disallow select() on number inputs
  }
}

/* ============================================================================
   1. PUMP METERS TAB
============================================================================ */
interface StationPumpTabProps {
  report: DailyReport;
  pumpOrder?: FuelProduct[];
  hasPriorDays: boolean;
  onUpdateReport: (next: DailyReport) => void;
}

export function StationPumpTab({
  report,
  pumpOrder,
  hasPriorDays,
  onUpdateReport,
}: StationPumpTabProps) {
  const [notice, setNotice] = useState('');
  const [validationMsg, setValidationMsg] = useState('');
  const [invalidIdx, setInvalidIdx] = useState<number | null>(null);
  const closingRefs = useRef<Record<number, HTMLInputElement | null>>({});
  const openingRefs = useRef<Record<number, HTMLInputElement | null>>({});
  const calc = calcReport(report);
  const pumps = report.pumps || [];
  const hasReinstate = pumps.some((p) => p.o0 !== undefined);
  const isNewSetup =
    !hasPriorDays && (report.pumpH || []).length === 0 && !hasReinstate;

  const batchLines = pumps.map((p) => {
    const q = p.c === '' || p.c == null ? 0 : (Number(p.c) || 0) - (Number(p.o) || 0);
    return {
      l: q,
      a: q * (Number(p.pr) || 0),
    };
  });
  const batchByProduct: Record<FuelProduct, { l: number; a: number }> = {
    Diesel: { l: 0, a: 0 },
    Unleaded: { l: 0, a: 0 },
    Super: { l: 0, a: 0 },
  };
  pumps.forEach((p, idx) => {
    if (batchByProduct[p.p]) {
      batchByProduct[p.p].l += batchLines[idx].l;
      batchByProduct[p.p].a += batchLines[idx].a;
    }
  });
  const batchTotalLiters = sum(batchLines.map((x) => x.l));
  const batchTotalAmt = sum(batchLines.map((x) => x.a));

  const activePumpOrder = getPumpOrder(pumpOrder);
  const orderedGroups = activePumpOrder.map((product) => ({
    product,
    group: pumps
      .map((p, idx) => ({ p, idx, line: batchLines[idx] }))
      .filter((x) => x.p.p === product),
  })).filter((g) => g.group.length > 0);

  const visualOrderIndices = orderedGroups.flatMap((g) => g.group.map((x) => x.idx));

  const updatePump = (idx: number, patch: Partial<PumpReading>) => {
    if (idx === invalidIdx && patch.c !== undefined && patch.c !== '') {
      setInvalidIdx(null);
      setValidationMsg('');
    }
    const nextPumps = pumps.map((p, i) => (i === idx ? { ...p, ...patch } : p));
    onUpdateReport({ ...report, pumps: nextPumps });
  };

  const handleOpeningKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    pumpIdx: number
  ) => {
    const pos = visualOrderIndices.indexOf(pumpIdx);
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prevIdx = pos > 0 ? visualOrderIndices[pos - 1] : undefined;
      if (prevIdx !== undefined) focusTableCell(openingRefs.current[prevIdx]);
      return;
    }
    if (e.key === 'ArrowDown' || isEnterKey(e)) {
      e.preventDefault();
      const nextIdx = pos >= 0 ? visualOrderIndices[pos + 1] : undefined;
      if (nextIdx !== undefined) focusTableCell(openingRefs.current[nextIdx]);
    }
  };

  const handleClosingKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    pumpIdx: number,
    label: string,
    currentVal: number | string
  ) => {
    const pos = visualOrderIndices.indexOf(pumpIdx);
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prevIdx = pos > 0 ? visualOrderIndices[pos - 1] : undefined;
      if (prevIdx !== undefined) focusTableCell(closingRefs.current[prevIdx]);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const nextIdx = pos >= 0 ? visualOrderIndices[pos + 1] : undefined;
      if (nextIdx !== undefined) focusTableCell(closingRefs.current[nextIdx]);
      return;
    }
    if (!isEnterKey(e)) return;
    e.preventDefault();
    if (currentVal === '' || currentVal === null || currentVal === undefined) {
      setInvalidIdx(pumpIdx);
      setValidationMsg(`You need to fill in the closing reading for ${label}.`);
      return;
    }
    setInvalidIdx(null);
    setValidationMsg('');
    const nextIdx = pos >= 0 ? visualOrderIndices[pos + 1] : undefined;
    if (nextIdx !== undefined) {
      focusTableCell(closingRefs.current[nextIdx]);
    }
  };

  const handleSaveMeters = () => {
    let batchLiters = 0;
    let batchAmt = 0;
    let changed = 0;

    const nextPumps = pumps.map((p) => {
      if (p.c === '' || p.c === null || p.c === undefined) return p;
      const closeVal = Number(p.c);
      const openVal = Number(p.o) || 0;
      if (Number.isNaN(closeVal)) return p;

      const q = closeVal - openVal;
      const amt = q * (Number(p.pr) || 0);
      batchLiters += q;
      batchAmt += amt;
      changed++;

      return {
        ...p,
        o0: p.o0 !== undefined ? p.o0 : openVal,
        o: closeVal,
        c: '',
        sl: (Number(p.sl) || 0) + q,
        sa: (Number(p.sa) || 0) + amt,
      };
    });

    if (!changed) {
      setNotice('Enter at least one closing meter reading before saving.');
      return;
    }

    const nextHistory = [
      ...(report.pumpH || []),
      {
        d: report.date,
        t: currentTimeStr(),
        cn: report.cashier || 'Cashier',
        l: batchLiters,
        a: batchAmt,
      },
    ];

    onUpdateReport({
      ...report,
      pumps: nextPumps,
      pumpH: nextHistory,
    });
    setNotice(
      `Saved ${changed} pump reading${changed > 1 ? 's' : ''} (${formatNum(batchLiters, 2)} L · ₱${formatNum(batchAmt)}) — Closing moved to Opening ✓`
    );
  };

  return (
    <div className="space-y-6">
      {notice && (
        <div
          role="status"
          className="px-4 py-2.5 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-lg text-sm font-medium"
        >
          {notice}
        </div>
      )}

      {validationMsg && (
        <div
          role="alert"
          className="px-4 py-2.5 bg-red-50 border border-red-200 text-[#b91c1c] rounded-lg text-sm font-semibold"
        >
          {validationMsg}
        </div>
      )}

      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div>
            <h2 className="text-lg font-bold text-[#b91c1c]">Pump Meter Readings</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Cashier: <strong className="text-slate-800">{report.cashier || '—'}</strong> · Day total:{' '}
              <strong className="text-slate-900 font-mono">
                <AnimatedNumber value={calc.liters} decimals={3} suffix=" L" />
              </strong>{' '}
              ·{' '}
              <strong className="text-slate-900 font-mono">
                <AnimatedNumber value={calc.pump} prefix="₱" />
              </strong>
            </p>
          </div>
          <button
            type="button"
            onClick={handleSaveMeters}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] cursor-pointer whitespace-nowrap"
          >
            <Save className="w-4 h-4" />
            Save pump readings
          </button>
        </div>

        <div className="px-3.5 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 flex items-center gap-2">
          <Lock className="w-3.5 h-3.5 text-[#b91c1c] shrink-0" />
          {isNewSetup ? (
            <span>
              <strong>New station setup:</strong> You can set starting Opening meters now. After clicking <strong>Save pump readings</strong>, Closing becomes Opening and locks automatically. Fuel prices are updated in <strong>Settings → Price monitoring</strong>.
            </span>
          ) : (
            <span>
              <strong>Locked:</strong> Opening meters carry forward from Closing after saving. Fuel prices are updated in <strong>Settings → Price monitoring</strong>.
            </span>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-sm border-collapse tabular-nums">
            <thead>
              <tr className="border-b-2 border-slate-900 text-xs text-slate-600">
                <th className="py-2 pr-3 text-left">PRODUCT / PUMP</th>
                <th className="py-2 px-2 text-right">OPENING</th>
                <th className="py-2 px-2 text-right">CLOSING</th>
                <th className="py-2 px-2 text-right">PRICE (₱)</th>
                <th className="py-2 px-2 text-right">LITERS SOLD</th>
                <th className="py-2 pl-2 text-right">AMOUNT (₱)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 font-mono text-[13px]">
              {orderedGroups.map(({ product, group }) => (
                <PumpProductGroup
                  key={product}
                  product={product}
                  group={group}
                  subLiters={batchByProduct[product].l}
                  subAmount={batchByProduct[product].a}
                  canEditInitial={isNewSetup}
                  invalidIdx={invalidIdx}
                  lastVisualIdx={visualOrderIndices[visualOrderIndices.length - 1]}
                  openingRefs={openingRefs}
                  closingRefs={closingRefs}
                  onOpeningKeyDown={handleOpeningKeyDown}
                  onClosingKeyDown={handleClosingKeyDown}
                  onUpdatePump={updatePump}
                />
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-300 font-bold font-mono text-[13px] text-slate-900">
                <td className="py-2.5 pr-3 font-sans">TOTAL</td>
                <td colSpan={3} />
                <td className={`py-2.5 px-2 text-right ${batchTotalLiters < 0 ? 'text-[#b91c1c]' : ''}`}>
                  <AnimatedNumber value={batchTotalLiters} decimals={3} />
                </td>
                <td className={`py-2.5 pl-2 text-right ${batchTotalAmt < 0 ? 'text-[#b91c1c]' : ''}`}>
                  <AnimatedNumber value={batchTotalAmt} prefix="₱" />
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>
    </div>
  );
}

function PumpProductGroup({
  product,
  group,
  subLiters,
  subAmount,
  canEditInitial,
  invalidIdx,
  lastVisualIdx,
  openingRefs,
  closingRefs,
  onOpeningKeyDown,
  onClosingKeyDown,
  onUpdatePump,
}: {
  product: FuelProduct;
  group: { p: PumpReading; idx: number; line: { l: number; a: number } }[];
  subLiters: number;
  subAmount: number;
  canEditInitial: boolean;
  invalidIdx: number | null;
  lastVisualIdx: number | undefined;
  openingRefs: React.MutableRefObject<Record<number, HTMLInputElement | null>>;
  closingRefs: React.MutableRefObject<Record<number, HTMLInputElement | null>>;
  onOpeningKeyDown: (e: React.KeyboardEvent<HTMLInputElement>, pumpIdx: number) => void;
  onClosingKeyDown: (
    e: React.KeyboardEvent<HTMLInputElement>,
    pumpIdx: number,
    label: string,
    currentVal: number | string
  ) => void;
  onUpdatePump: (idx: number, patch: Partial<PumpReading>) => void;
}) {
  return (
    <>
      <tr className="bg-slate-50/70">
        <td colSpan={6} className="py-2 px-2 font-sans font-bold text-[#b91c1c]">
          {product === 'Diesel' ? 'Diesel' : `Gasoline — ${product}`}
        </td>
      </tr>
      {group.map((item, i) => {
        const pumpLabel = `${product} · Pump ${i + 1}`;
        const hasClosing =
          item.p.c !== '' && item.p.c !== null && item.p.c !== undefined;
        const closeNum = Number(item.p.c);
        const openNum = Number(item.p.o) || 0;
        const isNegativeClosing =
          hasClosing && !Number.isNaN(closeNum) && (closeNum < 0 || closeNum < openNum);
        const isNegativeRow = isNegativeClosing || item.line.l < 0 || item.line.a < 0;
        const isInvalid = invalidIdx === item.idx;
        const isLastRow = item.idx === lastVisualIdx;

        return (
          <tr key={item.idx}>
            <td className="py-2 pr-3 font-sans font-medium text-slate-800">
              {pumpLabel}
            </td>
            <td className="py-1.5 px-2 text-right">
              {canEditInitial ? (
                <input
                  ref={(el) => {
                    openingRefs.current[item.idx] = el;
                  }}
                  type="number"
                  step="0.01"
                  enterKeyHint={isLastRow ? 'done' : 'next'}
                  value={item.p.o}
                  onWheel={(e) => e.currentTarget.blur()}
                  onKeyDown={(e) => onOpeningKeyDown(e, item.idx)}
                  onChange={(e) => onUpdatePump(item.idx, { o: Number(e.target.value) || 0 })}
                  className="w-32 px-2.5 py-1 text-right bg-white border border-slate-300 rounded-md focus-visible:outline-2 focus-visible:outline-[#dc2626]"
                />
              ) : (
                <span
                  title="Opening is locked and carries forward from Closing"
                  className="inline-block w-32 px-2.5 py-1 text-right text-slate-700 bg-slate-50 border border-slate-200 rounded-md select-none"
                >
                  <AnimatedNumber value={item.p.o} decimals={2} />
                </span>
              )}
            </td>
            <td className="py-1.5 px-2 text-right">
              <input
                ref={(el) => {
                  closingRefs.current[item.idx] = el;
                }}
                type="number"
                step="0.01"
                enterKeyHint={isLastRow ? 'done' : 'next'}
                placeholder="Closing"
                value={item.p.c}
                aria-invalid={isInvalid || isNegativeClosing}
                onWheel={(e) => e.currentTarget.blur()}
                onKeyDown={(e) => onClosingKeyDown(e, item.idx, pumpLabel, item.p.c)}
                onChange={(e) =>
                  onUpdatePump(item.idx, {
                    c: e.target.value === '' ? '' : Number(e.target.value),
                  })
                }
                className={`w-32 px-2.5 py-1 text-right rounded-md focus-visible:outline-2 ${
                  isNegativeClosing
                    ? 'bg-red-50/60 border border-[#dc2626] text-[#b91c1c] font-semibold focus-visible:outline-[#dc2626]'
                    : isInvalid
                      ? 'bg-red-50/40 border border-[#dc2626] ring-1 ring-[#dc2626] focus-visible:outline-[#dc2626]'
                      : 'bg-white border border-slate-300 focus-visible:outline-[#dc2626]'
                }`}
              />
            </td>
            <td className="py-1.5 px-2 text-right">
              <span
                title="Price is locked; edit in Settings → Price monitoring"
                className="inline-block w-24 px-2.5 py-1 text-right text-slate-700 bg-slate-50 border border-slate-200 rounded-md select-none"
              >
                <AnimatedNumber value={item.p.pr} decimals={2} prefix="₱" />
              </span>
            </td>
            <td
              className={`py-2 px-2 text-right ${
                isNegativeRow ? 'text-[#b91c1c] font-semibold' : ''
              }`}
            >
              <AnimatedNumber value={item.line.l} decimals={3} />
            </td>
            <td
              className={`py-2 pl-2 text-right font-semibold ${
                isNegativeRow ? 'text-[#b91c1c]' : 'text-slate-900'
              }`}
            >
              <AnimatedNumber value={item.line.a} prefix="₱" />
            </td>
          </tr>
        );
      })}
      <tr className="bg-slate-50/40 font-bold text-slate-800">
        <td className="py-2 pr-3 font-sans">Sub total ({product})</td>
        <td colSpan={3} />
        <td className={`py-2 px-2 text-right ${subLiters < 0 ? 'text-[#b91c1c]' : ''}`}>
          <AnimatedNumber value={subLiters} decimals={3} />
        </td>
        <td className={`py-2 pl-2 text-right ${subAmount < 0 ? 'text-[#b91c1c]' : ''}`}>
          <AnimatedNumber value={subAmount} prefix="₱" />
        </td>
      </tr>
    </>
  );
}

/* ============================================================================
   2. CASH, RECEIVABLES, OTHER & DISBURSEMENT TAB
============================================================================ */
type CashSubTab = 'remit' | 'recv' | 'other' | 'disb';

interface StationCashTabProps {
  config: StationConfig;
  report: DailyReport;
  onUpdateReport: (next: DailyReport) => void;
}

export function StationCashTab({ report, onUpdateReport }: StationCashTabProps) {
  const [subTab, setSubTab] = useState<CashSubTab>('remit');
  const [amt, setAmt] = useState('');
  const [msg, setMsg] = useState('');
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [confirmDeleteIdx, setConfirmDeleteIdx] = useState<number | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'warn'; text: string } | null>(null);
  const [pendingSaveConfirm, setPendingSaveConfirm] = useState<{
    filledLabels: string[];
    missingTabs: { key: CashSubTab; label: string }[];
    totalCount: number;
  } | null>(null);

  // Disbursement builder state
  const [disbItems, setDisbItems] = useState<DisbItem[]>([
    { n: '', q: 1, u: 'PCS', p: 0, dc: 0, a: 0 },
  ]);
  const [editingDisbIdx, setEditingDisbIdx] = useState<number | null>(null);

  const calc = calcReport(report);
  const activeCashier = (report.cashier || '').trim() || 'Cashier';
  const activeShift = report.shift || 'First';

  const switchSub = (next: CashSubTab) => {
    setSubTab(next);
    setAmt('');
    setMsg('');
    setEditingIdx(null);
    setConfirmDeleteIdx(null);
    setEditingDisbIdx(null);
    setPendingSaveConfirm(null);
  };

  const ledgerList: LedgerEntry[] =
    subTab === 'remit'
      ? report.remit || []
      : subTab === 'recv'
        ? report.recv || []
        : report.other || [];

  const handleSaveLedger = (e: React.FormEvent) => {
    e.preventDefault();
    const val = Number(amt);
    if (!val || Number.isNaN(val)) return;

    const entry: LedgerEntry = {
      d: report.date,
      t: currentTimeStr(),
      cn: activeCashier,
      shift: activeShift,
      a: val,
      m: msg.trim(),
    };

    const nextList = [...ledgerList];
    if (editingIdx !== null && nextList[editingIdx]) {
      nextList[editingIdx] = {
        ...nextList[editingIdx],
        a: val,
        m: msg.trim(),
        cn: activeCashier,
        shift: activeShift,
      };
    } else {
      nextList.push(entry);
    }

    if (subTab === 'remit') onUpdateReport({ ...report, remit: nextList });
    else if (subTab === 'recv') onUpdateReport({ ...report, recv: nextList });
    else onUpdateReport({ ...report, other: nextList });

    setAmt('');
    setMsg('');
    setEditingIdx(null);
    setNotice(null);
    setPendingSaveConfirm(null);
  };

  const handleDeleteLedger = (idx: number) => {
    const nextList = ledgerList.filter((_, i) => i !== idx);
    if (subTab === 'remit') onUpdateReport({ ...report, remit: nextList });
    else if (subTab === 'recv') onUpdateReport({ ...report, recv: nextList });
    else onUpdateReport({ ...report, other: nextList });
    setConfirmDeleteIdx(null);
    setPendingSaveConfirm(null);
  };

  const updateDisbRow = (idx: number, patch: Partial<DisbItem>) => {
    setPendingSaveConfirm(null);
    setDisbItems((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        const next = { ...row, ...patch };
        next.a = Math.max(0, (Number(next.q) || 0) * (Number(next.p) || 0) - (Number(next.dc) || 0));
        return next;
      })
    );
  };

  const handleSaveDisbursement = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = disbItems
      .filter((x) => x.n.trim() && x.a > 0)
      .map((x) => ({ ...x, n: x.n.trim() }));
    if (!cleaned.length) return;

    const totalAmt = sum(cleaned.map((x) => x.a));
    const entry: DisbEntry = {
      d: report.date,
      t: currentTimeStr(),
      cn: activeCashier,
      shift: activeShift,
      items: cleaned,
      a: totalAmt,
    };

    const existing = [...(report.disbL || [])];
    if (editingDisbIdx !== null && existing[editingDisbIdx]) {
      existing[editingDisbIdx] = entry;
    } else {
      existing.push(entry);
    }

    onUpdateReport({ ...report, disbL: existing });
    setDisbItems([{ n: '', q: 1, u: 'PCS', p: 0, dc: 0, a: 0 }]);
    setEditingDisbIdx(null);
    setNotice(null);
    setPendingSaveConfirm(null);
  };

  const handleDeleteDisb = (idx: number) => {
    const existing = (report.disbL || []).filter((_, i) => i !== idx);
    onUpdateReport({ ...report, disbL: existing });
    setConfirmDeleteIdx(null);
    setPendingSaveConfirm(null);
  };

  const buildPendingSave = () => {
    const draftRemit = [...(report.remit || [])];
    const draftRecv = [...(report.recv || [])];
    const draftOther = [...(report.other || [])];
    const draftDisbL = [...(report.disbL || [])];

    // Also include valid pending form input on the currently active sub-tab
    if (subTab !== 'disb') {
      const pendingVal = Number(amt);
      if (pendingVal && !Number.isNaN(pendingVal)) {
        const pendingEntry: LedgerEntry = {
          d: report.date,
          t: currentTimeStr(),
          cn: activeCashier,
          shift: activeShift,
          a: pendingVal,
          m: msg.trim(),
        };
        const target =
          subTab === 'remit' ? draftRemit : subTab === 'recv' ? draftRecv : draftOther;
        if (editingIdx !== null && target[editingIdx]) {
          target[editingIdx] = {
            ...target[editingIdx],
            a: pendingVal,
            m: msg.trim(),
            cn: activeCashier,
            shift: activeShift,
          };
        } else {
          target.push(pendingEntry);
        }
      }
    } else {
      const cleaned = disbItems
        .filter((x) => x.n.trim() && x.a > 0)
        .map((x) => ({ ...x, n: x.n.trim() }));
      if (cleaned.length) {
        const pendingDisb: DisbEntry = {
          d: report.date,
          t: currentTimeStr(),
          cn: activeCashier,
          shift: activeShift,
          items: cleaned,
          a: sum(cleaned.map((x) => x.a)),
        };
        if (editingDisbIdx !== null && draftDisbL[editingDisbIdx]) {
          draftDisbL[editingDisbIdx] = pendingDisb;
        } else {
          draftDisbL.push(pendingDisb);
        }
      }
    }

    return { draftRemit, draftRecv, draftOther, draftDisbL };
  };

  const commitSaveAll = (
    draftRemit: LedgerEntry[],
    draftRecv: LedgerEntry[],
    draftOther: LedgerEntry[],
    draftDisbL: DisbEntry[]
  ) => {
    const totalCount =
      draftRemit.length + draftRecv.length + draftOther.length + draftDisbL.length;

    const tagLedger = (list: LedgerEntry[]) =>
      list.map((entry) => ({ ...entry, cn: activeCashier, shift: activeShift }));
    const tagDisb = (list: DisbEntry[]) =>
      list.map((entry) => ({ ...entry, cn: activeCashier, shift: activeShift }));

    onUpdateReport({
      ...report,
      savedRemit: [...(report.savedRemit || []), ...tagLedger(draftRemit)],
      savedRecv: [...(report.savedRecv || []), ...tagLedger(draftRecv)],
      savedOther: [...(report.savedOther || []), ...tagLedger(draftOther)],
      savedDisbL: [...(report.savedDisbL || []), ...tagDisb(draftDisbL)],
      remit: [],
      recv: [],
      other: [],
      disbL: [],
    });

    setAmt('');
    setMsg('');
    setEditingIdx(null);
    setConfirmDeleteIdx(null);
    setDisbItems([{ n: '', q: 1, u: 'PCS', p: 0, dc: 0, a: 0 }]);
    setEditingDisbIdx(null);
    setPendingSaveConfirm(null);
    setNotice({
      type: 'ok',
      text: `Saved ${totalCount} entr${totalCount === 1 ? 'y' : 'ies'} to the Daily Report for ${activeCashier} (${activeShift} shift) — Cash Remittance, Account Receivables, Other Services, and Disbursement cleared.`,
    });
  };

  const handleSaveAll = () => {
    const { draftRemit, draftRecv, draftOther, draftDisbL } = buildPendingSave();
    const totalCount =
      draftRemit.length + draftRecv.length + draftOther.length + draftDisbL.length;

    if (!totalCount) {
      setPendingSaveConfirm(null);
      setNotice({
        type: 'warn',
        text: 'Enter at least one Cash Remittance, Account Receivable, Other Services, or Disbursement entry before saving.',
      });
      return;
    }

    const sectionStatus: { key: CashSubTab; label: string; count: number }[] = [
      { key: 'remit', label: 'Cash Remittance', count: draftRemit.length },
      { key: 'recv', label: 'Account Receivables', count: draftRecv.length },
      { key: 'other', label: 'Other Services', count: draftOther.length },
      { key: 'disb', label: 'Disbursement', count: draftDisbL.length },
    ];
    const filled = sectionStatus.filter((s) => s.count > 0);
    const missing = sectionStatus.filter((s) => s.count === 0);

    if (missing.length > 0) {
      setNotice(null);
      setPendingSaveConfirm({
        filledLabels: filled.map((s) => s.label),
        missingTabs: missing.map(({ key, label }) => ({ key, label })),
        totalCount,
      });
      return;
    }

    commitSaveAll(draftRemit, draftRecv, draftOther, draftDisbL);
  };

  const joinLabels = (labels: string[]) => {
    if (labels.length <= 1) return labels[0] || '';
    if (labels.length === 2) return `${labels[0]} and ${labels[1]}`;
    return `${labels.slice(0, -1).join(', ')}, and ${labels[labels.length - 1]}`;
  };

  return (
    <div className="space-y-6">
      {notice && (
        <div
          role={notice.type === 'warn' ? 'alert' : 'status'}
          className={`px-4 py-2.5 rounded-lg text-sm font-medium border ${
            notice.type === 'warn'
              ? 'bg-red-50 border-red-200 text-[#b91c1c]'
              : 'bg-neutral-100 border-neutral-300 text-black'
          }`}
        >
          {notice.text}
        </div>
      )}

      {pendingSaveConfirm && (
        <div
          role="alert"
          className="px-4 py-3.5 rounded-xl bg-red-50 border border-red-300 text-[#b91c1c] space-y-3"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-[#dc2626] shrink-0 mt-0.5" />
            <div className="space-y-1 text-sm">
              <div className="font-bold">
                {pendingSaveConfirm.filledLabels.length === 1
                  ? `You only have entries in ${pendingSaveConfirm.filledLabels[0]}.`
                  : 'Some Cash & Ledger sections are still blank.'}
              </div>
              <p className="text-[#b91c1c]">
                How about {joinLabels(pendingSaveConfirm.missingTabs.map((t) => t.label))}? You
                currently have {pendingSaveConfirm.totalCount} entr
                {pendingSaveConfirm.totalCount === 1 ? 'y' : 'ies'} in{' '}
                {joinLabels(pendingSaveConfirm.filledLabels)}, while{' '}
                {joinLabels(pendingSaveConfirm.missingTabs.map((t) => t.label))}{' '}
                {pendingSaveConfirm.missingTabs.length === 1 ? 'has' : 'have'} no entries yet.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 pl-7">
            {pendingSaveConfirm.missingTabs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => switchSub(tab.key)}
                className="px-3 py-1.5 text-xs font-semibold text-[#b91c1c] bg-white border border-red-300 rounded-lg hover:bg-red-50 cursor-pointer whitespace-nowrap"
              >
                Check {tab.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                const { draftRemit, draftRecv, draftOther, draftDisbL } = buildPendingSave();
                commitSaveAll(draftRemit, draftRecv, draftOther, draftDisbL);
              }}
              className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] cursor-pointer whitespace-nowrap"
            >
              Save Anyway
            </button>
            <button
              type="button"
              onClick={() => setPendingSaveConfirm(null)}
              className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            ['remit', 'Cash remittance'],
            ['recv', 'Account receivables'],
            ['other', 'Other services'],
            ['disb', 'Disbursement'],
          ] as [CashSubTab, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => switchSub(key)}
            className={`px-4 py-2 text-sm font-semibold rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
              subTab === key
                ? 'bg-[#dc2626] text-white border-[#b91c1c]'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            {label}
          </button>
        ))}

        <button
          type="button"
          onClick={handleSaveAll}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold rounded-lg border border-[#166534] bg-[#15803d] text-white hover:bg-[#166534] transition-colors cursor-pointer whitespace-nowrap"
        >
          <Save className="w-4 h-4 shrink-0" />
          Save All
        </button>
      </div>

      {subTab === 'remit' && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div className="station-kpi-widget min-w-0 rounded-lg border border-slate-200 bg-slate-50/60 p-3">
            <div className="text-xs text-slate-500 truncate">Cash for remittance</div>
            <div className="text-base font-bold text-[#b91c1c] font-mono tabular-nums mt-0.5">
              <AnimatedNumber value={calc.due} prefix="₱" autoFit />
            </div>
          </div>
          <div className="station-kpi-widget min-w-0 rounded-lg border border-slate-200 bg-slate-50/60 p-3">
            <div className="text-xs text-slate-500 truncate">Total remitted</div>
            <div className="text-base font-bold text-slate-900 font-mono tabular-nums mt-0.5">
              <AnimatedNumber value={calc.rem} prefix="₱" autoFit />
            </div>
          </div>
          <div className="station-kpi-widget min-w-0 rounded-lg border border-slate-200 bg-slate-50/60 p-3">
            <div className="text-xs text-slate-500 truncate">Over / Short</div>
            <div
              className={`text-base font-bold font-mono tabular-nums mt-0.5 ${
                calc.os < -0.005 ? 'text-[#b91c1c]' : 'text-[#15803d]'
              }`}
            >
              <AnimatedNumber value={calc.os} prefix="₱" autoFit />
            </div>
          </div>
          <label className="block text-xs text-slate-600">
            Night shift over / short
            <input
              type="number"
              step="0.01"
              value={report.nightOS ?? 0}
              onChange={(e) =>
                onUpdateReport({ ...report, nightOS: Number(e.target.value) || 0 })
              }
              className="mt-1 w-full px-2.5 py-1.5 text-sm font-mono bg-white border border-slate-300 rounded-md"
            />
          </label>
        </section>
      )}

      {subTab !== 'disb' ? (
        <div className="grid grid-cols-1 lg:grid-cols-[340px_1fr] gap-6 items-start">
          <section className="bg-white border border-slate-200 rounded-xl p-6">
            <h2 className="text-base font-bold text-[#b91c1c] mb-4">
              {editingIdx !== null ? 'Edit entry' : 'Add entry'}
            </h2>
            <form onSubmit={handleSaveLedger} className="space-y-4">
              <label className="block text-xs font-medium text-slate-700">
                Amount (₱)
                <input
                  type="number"
                  step="0.01"
                  required
                  value={amt}
                  onChange={(e) => {
                    setAmt(e.target.value);
                    setPendingSaveConfirm(null);
                  }}
                  placeholder="0.00"
                  className="mt-1.5 w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                />
              </label>

              <div className="block text-xs font-medium text-slate-700">
                Cashier
                <div className="mt-1.5 w-full px-3 py-2 text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-lg select-none">
                  {activeCashier}
                </div>
              </div>

              <label className="block text-xs font-medium text-slate-700">
                Note / Message
                <input
                  type="text"
                  value={msg}
                  onChange={(e) => {
                    setMsg(e.target.value);
                    setPendingSaveConfirm(null);
                  }}
                  placeholder="Optional"
                  className="mt-1.5 w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </label>

              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] cursor-pointer whitespace-nowrap"
                >
                  {editingIdx !== null ? 'Update entry' : 'Add entry'}
                </button>
                {editingIdx !== null && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingIdx(null);
                      setAmt('');
                      setMsg('');
                    }}
                    className="px-3.5 py-2 text-sm font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </form>
          </section>

          <section className="bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex items-center justify-between gap-4 mb-4">
              <h2 className="text-base font-bold text-[#b91c1c]">
                {subTab === 'remit'
                  ? 'Cash remittance entries'
                  : subTab === 'recv'
                    ? 'Account receivable entries'
                    : 'Other services entries'}
              </h2>
              <span className="text-sm font-bold font-mono text-slate-900">
                Total: <AnimatedNumber value={sum(ledgerList.map((e) => e.a))} prefix="₱" />
              </span>
            </div>

            {ledgerList.length ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[460px] text-sm border-collapse tabular-nums">
                  <thead>
                    <tr className="border-b-2 border-slate-900 text-xs text-slate-600">
                      <th className="py-2 pr-2 text-left">TIME</th>
                      <th className="py-2 px-2 text-left">CASHIER</th>
                      <th className="py-2 px-2 text-left">MESSAGE</th>
                      <th className="py-2 px-2 text-right">AMOUNT</th>
                      <th className="py-2 pl-2 text-right">ACTIONS</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {ledgerList.map((entry, idx) => (
                      <tr key={idx}>
                        <td className="py-2 pr-2 text-xs text-slate-500">{entry.t}</td>
                        <td className="py-2 px-2">{entry.cn}</td>
                        <td className="py-2 px-2 text-slate-600">{entry.m || '—'}</td>
                        <td className="py-2 px-2 text-right font-mono font-semibold">
                          <AnimatedNumber value={entry.a} prefix="₱" />
                        </td>
                        <td className="py-2 pl-2 text-right whitespace-nowrap">
                          {confirmDeleteIdx === idx ? (
                            <span className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleDeleteLedger(idx)}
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
                                  setAmt(String(entry.a));
                                  setMsg(entry.m || '');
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
              <p className="text-sm text-slate-500">No entries recorded yet for this shift.</p>
            )}
          </section>
        </div>
      ) : (
        <div className="space-y-6">
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <h2 className="text-base font-bold text-[#b91c1c]">
                {editingDisbIdx !== null ? 'Edit disbursement voucher' : 'New disbursement voucher'}
              </h2>
              <button
                type="button"
                onClick={() =>
                  setDisbItems((prev) => [...prev, { n: '', q: 1, u: 'PCS', p: 0, dc: 0, a: 0 }])
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add item row
              </button>
            </div>

            <form onSubmit={handleSaveDisbursement} className="space-y-4">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[620px] text-sm border-collapse tabular-nums">
                  <thead>
                    <tr className="border-b border-slate-300 text-xs text-slate-600">
                      <th className="py-2 pr-2 text-left">PARTICULARS</th>
                      <th className="py-2 px-2 text-right">QTY</th>
                      <th className="py-2 px-2 text-left">UOM</th>
                      <th className="py-2 px-2 text-right">PRICE</th>
                      <th className="py-2 px-2 text-right">DISCOUNT</th>
                      <th className="py-2 px-2 text-right">AMOUNT</th>
                      <th className="py-2 pl-2 text-right" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {disbItems.map((row, idx) => (
                      <tr key={idx}>
                        <td className="py-1.5 pr-2">
                          <input
                            type="text"
                            placeholder="Item description"
                            value={row.n}
                            onChange={(e) => updateDisbRow(idx, { n: e.target.value })}
                            className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-md"
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={row.q}
                            onChange={(e) => updateDisbRow(idx, { q: Number(e.target.value) || 0 })}
                            className="w-20 px-2 py-1.5 text-right font-mono bg-white border border-slate-300 rounded-md"
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            type="text"
                            value={row.u}
                            onChange={(e) => updateDisbRow(idx, { u: e.target.value })}
                            className="w-20 px-2 py-1.5 bg-white border border-slate-300 rounded-md"
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            type="number"
                            step="0.01"
                            value={row.p}
                            onChange={(e) => updateDisbRow(idx, { p: Number(e.target.value) || 0 })}
                            className="w-24 px-2 py-1.5 text-right font-mono bg-white border border-slate-300 rounded-md"
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            type="number"
                            step="0.01"
                            value={row.dc}
                            onChange={(e) =>
                              updateDisbRow(idx, { dc: Number(e.target.value) || 0 })
                            }
                            className="w-24 px-2 py-1.5 text-right font-mono bg-white border border-slate-300 rounded-md"
                          />
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono font-semibold">
                          ₱{formatNum(row.a)}
                        </td>
                        <td className="py-1.5 pl-2 text-right">
                          {disbItems.length > 1 && (
                            <button
                              type="button"
                              aria-label="Remove item row"
                              onClick={() =>
                                setDisbItems((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="p-1.5 text-slate-400 hover:text-[#b91c1c] cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-100">
                <div className="text-sm font-bold font-mono text-slate-900">
                  Voucher Total: <AnimatedNumber value={sum(disbItems.map((x) => x.a))} prefix="₱" />
                </div>
                <div className="flex items-center gap-2">
                  {editingDisbIdx !== null && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingDisbIdx(null);
                        setDisbItems([{ n: '', q: 1, u: 'PCS', p: 0, dc: 0, a: 0 }]);
                      }}
                      className="px-3.5 py-2 text-sm font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                  <button
                    type="submit"
                    className="px-4 py-2 text-sm font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] cursor-pointer whitespace-nowrap"
                  >
                    {editingDisbIdx !== null ? 'Update disbursement' : 'Save disbursement'}
                  </button>
                </div>
              </div>
            </form>
          </section>

          <section className="bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex items-center justify-between gap-4 mb-4">
              <h3 className="text-base font-bold text-[#b91c1c]">Saved disbursements</h3>
              <span className="text-sm font-bold font-mono text-slate-900">
                Total: <AnimatedNumber value={sum((report.disbL || []).map((d) => d.a))} prefix="₱" />
              </span>
            </div>

            {(report.disbL || []).length ? (
              <div className="divide-y divide-slate-200">
                {(report.disbL || []).map((d, idx) => (
                  <div
                    key={idx}
                    className="py-3 flex flex-wrap items-center justify-between gap-4"
                  >
                    <div>
                      <div className="text-sm font-semibold text-slate-900">
                        {d.items.map((it) => `${it.n} (${it.q} ${it.u})`).join(', ')}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {d.t} · Cashier: {d.cn}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono font-bold text-slate-900">
                        <AnimatedNumber value={d.a} prefix="₱" />
                      </span>
                      {confirmDeleteIdx === idx ? (
                        <span className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleDeleteDisb(idx)}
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
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingDisbIdx(idx);
                              setDisbItems(d.items.map((it) => ({ ...it })));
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
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-slate-500">No disbursements recorded yet.</p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
   3. OIL & LUBES TAB
============================================================================ */
interface StationOilTabProps {
  config: StationConfig;
  report: DailyReport;
  hasPriorDays: boolean;
  onUpdateReport: (next: DailyReport) => void;
  onUpdateConfig: (next: StationConfig) => void;
}

export function StationOilTab({
  config,
  report,
  hasPriorDays,
  onUpdateReport,
  onUpdateConfig,
}: StationOilTabProps) {
  const [notice, setNotice] = useState('');
  const [newName, setNewName] = useState('');
  const [newBeg, setNewBeg] = useState('0');
  const [newPrice, setNewPrice] = useState('0');

  // Charge oil state
  const [chgCustomer, setChgCustomer] = useState(config.customers[0] || '');
  const [chgInv, setChgInv] = useState('');
  const [chgOilIdx, setChgOilIdx] = useState(0);
  const [chgQty, setChgQty] = useState('1');
  const oilEndingRefs = useRef<Record<number, HTMLInputElement | null>>({});

  const oils = report.oils || [];
  const calc = calcReport(report);
  const isNewOilSetup =
    !hasPriorDays && (report.oilH || []).length === 0 && !oils.some((o) => o.b0 !== undefined);

  const handleOilEndingChange = (idx: number, raw: string) => {
    const nextOils = oils.map((o, i) => {
      if (i !== idx) return o;
      if (raw === '') {
        return { ...o, e: '' as const, q: 0 };
      }
      const endVal = Number(raw);
      if (Number.isNaN(endVal)) return o;
      const begVal = Number(o.b) || 0;
      const addVal = Number(o.a) || 0;
      const chgVal = Number(o.cq) || 0;
      const cashQty = begVal + addVal - chgVal - endVal;
      return { ...o, e: endVal, q: cashQty };
    });
    onUpdateReport({ ...report, oils: nextOils });
  };

  const handleOilEndingKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    idx: number
  ) => {
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      focusTableCell(oilEndingRefs.current[idx - 1]);
      return;
    }
    if (e.key === 'ArrowDown' || isEnterKey(e)) {
      e.preventDefault();
      focusTableCell(oilEndingRefs.current[idx + 1]);
    }
  };

  const handleSaveOils = () => {
    const itemSummaries: string[] = [];
    let batchAmt = 0;

    const hasAnyEnding = oils.some((o) => o.e !== undefined && o.e !== '');

    const nextOils = oils.map((o) => {
      const addVal = Number(o.a) || 0;
      const qtyVal = Number(o.q) || 0;
      const chgVal = Number(o.cq) || 0;
      const hasEndingInput = o.e !== undefined && o.e !== '';
      if (addVal || qtyVal || chgVal || hasEndingInput || isNewOilSetup) {
        if (qtyVal) {
          itemSummaries.push(`${o.n} x${qtyVal}`);
        }
        const saleAmt = qtyVal * (Number(o.pr) || 0);
        batchAmt += saleAmt;
        const nextBeg = hasEndingInput
          ? Number(o.e)
          : (Number(o.b) || 0) + addVal - qtyVal - chgVal;
        return {
          ...o,
          b0: o.b0 !== undefined ? o.b0 : Number(o.b) || 0,
          b: nextBeg,
          aa: (Number(o.aa) || 0) + addVal,
          sq: (Number(o.sq) || 0) + qtyVal,
          scq: (Number(o.scq) || 0) + chgVal,
          sa: (Number(o.sa) || 0) + saleAmt,
          a: 0,
          q: 0,
          cq: 0,
          e: '' as const,
        };
      }
      return o;
    });

    if (!isNewOilSetup && !hasAnyEnding && !itemSummaries.length && batchAmt === 0 && !oils.some((o) => o.a || o.cq)) {
      setNotice('Enter an Ending stock count before saving.');
      return;
    }

    const nextHistory = [
      ...(report.oilH || []),
      {
        d: report.date,
        t: currentTimeStr(),
        cn: report.cashier || 'Cashier',
        items: itemSummaries.length
          ? itemSummaries.join(', ')
          : isNewOilSetup
            ? 'Opening inventory & prices saved'
            : 'Stock adjustment',
        amt: batchAmt,
      },
    ];

    onUpdateReport({
      ...report,
      oils: nextOils,
      oilH: nextHistory,
    });
    setNotice(
      `Saved oil & lubes batch (₱${formatNum(batchAmt)}) — Closing moved to Beginning & tomorrow's opening ✓`
    );
  };

  const handleAddOilProduct = (e: React.FormEvent) => {
    e.preventDefault();
    const n = newName.trim();
    if (!n) return;
    const nextOils: OilEntry[] = [
      ...oils,
      {
        n,
        b: Number(newBeg) || 0,
        a: 0,
        q: 0,
        cq: 0,
        pr: Number(newPrice) || 0,
      },
    ];
    onUpdateReport({ ...report, oils: nextOils });
    setNewName('');
    setNewBeg('0');
    setNewPrice('0');
    setNotice(`Added oil product "${n}" ✓`);
  };

  const handleChargeOil = (e: React.FormEvent) => {
    e.preventDefault();
    const targetOil = oils[chgOilIdx];
    const qty = Number(chgQty) || 0;
    const customer = chgCustomer.trim();
    if (!targetOil || qty <= 0 || !customer) return;

    const amt = qty * (Number(targetOil.pr) || 0);
    const id = `oil_${Date.now().toString(36)}`;
    const chargeItem: ChargeEntry = {
      id,
      d: report.date,
      cu: customer,
      inv: chgInv.trim() || 'OIL',
      q: qty,
      pt: `${targetOil.n} @ ${formatNum(targetOil.pr)}`,
      a: amt,
      cn: report.cashier,
      t: currentTimeStr(),
      kind: 'oil',
    };

    const nextOils = oils.map((o, i) => {
      if (i !== chgOilIdx) return o;
      const nextCq = (Number(o.cq) || 0) + qty;
      const nextQ =
        o.e !== undefined && o.e !== ''
          ? (Number(o.b) || 0) + (Number(o.a) || 0) - nextCq - Number(o.e)
          : o.q;
      return { ...o, cq: nextCq, q: nextQ };
    });

    const nextCustomers = config.customers.includes(customer)
      ? config.customers
      : [...config.customers, customer];

    const nextSoa = [
      ...(config.soa || []),
      {
        c: customer,
        d: report.date,
        r: `INV ${chargeItem.inv} · ${chargeItem.pt}`,
        ch: amt,
        pd: 0,
        ref: id,
      },
    ];

    onUpdateConfig({ ...config, customers: nextCustomers, soa: nextSoa });
    onUpdateReport({
      ...report,
      oils: nextOils,
      chargeL: [...(report.chargeL || []), chargeItem],
    });

    setChgInv('');
    setChgQty('1');
    setNotice(`Charged ${qty} × ${targetOil.n} to ${customer} (₱${formatNum(amt)}) ✓`);
  };

  return (
    <div className="space-y-6">
      {notice && (
        <div
          role="status"
          className="px-4 py-2.5 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-lg text-sm font-medium"
        >
          {notice}
        </div>
      )}

      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div>
            <h2 className="text-lg font-bold text-[#b91c1c]">Oil & Lubes Inventory</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Cashier: <strong className="text-slate-800">{report.cashier || '—'}</strong> · Cash sales today:{' '}
              <strong className="text-slate-900 font-mono">
                <AnimatedNumber value={calc.oil} prefix="₱" />
              </strong>
            </p>
          </div>
          <button
            type="button"
            onClick={handleSaveOils}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] cursor-pointer whitespace-nowrap"
          >
            <Save className="w-4 h-4" />
            Save oil batch
          </button>
        </div>

        <div className="px-3.5 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 flex items-center gap-2">
          <Lock className="w-3.5 h-3.5 text-[#b91c1c] shrink-0" />
          <span>
            <strong>Ending count only:</strong> Only <strong>ENDING</strong> can be edited here. Enter the Ending count to calculate Cash Qty and Amount automatically; on save, Ending becomes Beginning and carries into tomorrow&apos;s opening. (Manage products &amp; prices in <strong>Settings → Oils catalog</strong>.)
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[740px] text-sm border-collapse tabular-nums">
            <thead>
              <tr className="border-b-2 border-slate-900 text-xs text-slate-600">
                <th className="py-2 pr-3 text-left">PRODUCT</th>
                <th className="py-2 px-2 text-right">BEG.</th>
                <th className="py-2 px-2 text-right">ADD STOCK</th>
                <th className="py-2 px-2 text-right">CASH QTY</th>
                <th className="py-2 px-2 text-right">CHARGE QTY</th>
                <th className="py-2 px-2 text-right">PRICE (₱)</th>
                <th className="py-2 px-2 text-right">ENDING</th>
                <th className="py-2 pl-2 text-right">AMOUNT (₱)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 font-mono text-[13px]">
              {oils.map((o, idx) => {
                const begVal = Number(o.b) || 0;
                const addVal = Number(o.a) || 0;
                const cashVal = Number(o.q) || 0;
                const chgVal = Number(o.cq) || 0;
                const endingVal =
                  o.e !== undefined
                    ? o.e
                    : cashVal !== 0
                      ? begVal + addVal - cashVal - chgVal
                      : '';
                const dayAmt = (Number(o.sa) || 0) + cashVal * (Number(o.pr) || 0);
                const isNegative =
                  (endingVal !== '' && Number(endingVal) < 0) || cashVal < 0 || dayAmt < 0;

                return (
                  <tr key={idx}>
                    <td className="py-2 pr-3 font-sans font-medium text-slate-900">{o.n}</td>
                    <td className="py-1.5 px-2 text-right">
                      <span className="inline-block w-20 px-2 py-1 text-right text-slate-700 bg-slate-50 border border-slate-200 rounded-md select-none">
                        {formatNum(begVal, 0)}
                      </span>
                    </td>
                    <td className="py-2 px-2 text-right text-slate-600">
                      {formatNum(addVal, 0)}
                    </td>
                    <td
                      className={`py-2 px-2 text-right ${
                        cashVal < 0 ? 'text-[#b91c1c] font-semibold' : 'text-slate-700'
                      }`}
                    >
                      {formatNum(cashVal, 0)}
                    </td>
                    <td className="py-2 px-2 text-right">
                      {formatNum((Number(o.scq) || 0) + chgVal, 0)}
                    </td>
                    <td className="py-1.5 px-2 text-right">
                      <span className="inline-block w-24 px-2 py-1 text-right text-slate-700 bg-slate-50 border border-slate-200 rounded-md select-none">
                        ₱{formatNum(o.pr)}
                      </span>
                    </td>
                    <td className="py-1.5 px-2 text-right">
                      <input
                        ref={(el) => {
                          oilEndingRefs.current[idx] = el;
                        }}
                        type="number"
                        step="1"
                        enterKeyHint={idx < oils.length - 1 ? 'next' : 'done'}
                        placeholder="Ending"
                        value={endingVal}
                        onWheel={(e) => e.currentTarget.blur()}
                        onKeyDown={(e) => handleOilEndingKeyDown(e, idx)}
                        onChange={(e) => handleOilEndingChange(idx, e.target.value)}
                        className={`w-24 px-2 py-1 text-right rounded-md focus-visible:outline-2 ${
                          isNegative
                            ? 'bg-red-50/60 border border-[#dc2626] text-[#b91c1c] font-semibold focus-visible:outline-[#dc2626]'
                            : 'bg-white border border-slate-300 focus-visible:outline-[#dc2626]'
                        }`}
                      />
                    </td>
                    <td
                      className={`py-2 pl-2 text-right font-semibold ${
                        dayAmt < 0 ? 'text-[#b91c1c]' : 'text-slate-900'
                      }`}
                    >
                      <AnimatedNumber value={dayAmt} prefix="₱" />
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-300 font-bold font-mono text-[13px] text-slate-900">
                <td className="py-2.5 pr-3 font-sans">TOTAL</td>
                <td className="py-2.5 px-2 text-right">
                  <AnimatedNumber value={sum(oils.map((o) => Number(o.b) || 0))} decimals={0} />
                </td>
                <td className="py-2.5 px-2 text-right">
                  <AnimatedNumber value={sum(oils.map((o) => Number(o.a) || 0))} decimals={0} />
                </td>
                <td className="py-2.5 px-2 text-right">
                  <AnimatedNumber value={sum(oils.map((o) => Number(o.q) || 0))} decimals={0} />
                </td>
                <td colSpan={2} />
                <td className="py-2.5 px-2 text-right">
                  <AnimatedNumber
                    value={sum(
                      oils.map(
                        (o) =>
                          (Number(o.b) || 0) +
                          (Number(o.a) || 0) -
                          (Number(o.q) || 0) -
                          (Number(o.cq) || 0)
                      )
                    )}
                    decimals={0}
                  />
                </td>
                <td className="py-2.5 pl-2 text-right">
                  <AnimatedNumber value={calc.oil} prefix="₱" />
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <h3 className="text-base font-bold text-[#b91c1c] mb-4">Charge oil / lube to customer</h3>
          <form onSubmit={handleChargeOil} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs font-medium text-slate-700">
              Customer
              <input
                type="text"
                list="toink-oil-customers"
                required
                value={chgCustomer}
                onChange={(e) => setChgCustomer(e.target.value)}
                placeholder="Customer name"
                className="mt-1 w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              />
              <datalist id="toink-oil-customers">
                {config.customers.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Invoice no.
              <input
                type="text"
                value={chgInv}
                onChange={(e) => setChgInv(e.target.value)}
                placeholder="Optional"
                className="mt-1 w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Product
              <select
                value={chgOilIdx}
                onChange={(e) => setChgOilIdx(Number(e.target.value))}
                className="mt-1 w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                {oils.map((o, idx) => (
                  <option key={idx} value={idx}>
                    {o.n} (₱{formatNum(o.pr)})
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Quantity
              <input
                type="number"
                min="1"
                value={chgQty}
                onChange={(e) => setChgQty(e.target.value)}
                className="mt-1 w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
              />
            </label>
            <div className="sm:col-span-2 pt-1">
              <button
                type="submit"
                className="px-4 py-2 text-sm font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] cursor-pointer"
              >
                Record oil charge
              </button>
            </div>
          </form>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <h3 className="text-base font-bold text-[#b91c1c] mb-4">Add oil / lube product</h3>
          <form onSubmit={handleAddOilProduct} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block text-xs font-medium text-slate-700 sm:col-span-3">
              Product name
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="HELIX ULTRA 1LTR"
                className="mt-1 w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Starting qty
              <input
                type="number"
                value={newBeg}
                onChange={(e) => setNewBeg(e.target.value)}
                className="mt-1 w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
              />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Unit price (₱)
              <input
                type="number"
                step="0.01"
                value={newPrice}
                onChange={(e) => setNewPrice(e.target.value)}
                className="mt-1 w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
              />
            </label>
            <div className="flex items-end">
              <button
                type="submit"
                className="w-full px-4 py-2 text-sm font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] cursor-pointer"
              >
                Add product
              </button>
            </div>
          </form>
        </section>
      </div>

      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <h3 className="text-base font-bold text-[#b91c1c] mb-3">Oil & Lubes Save History</h3>
        {(report.oilH || []).length ? (
          <div className="divide-y divide-slate-200 text-sm">
            {(report.oilH || [])
              .slice()
              .reverse()
              .map((h, i) => (
                <div key={i} className="py-2.5 flex flex-wrap justify-between gap-2">
                  <div>
                    <span className="font-semibold text-slate-900">{h.items}</span>
                    <div className="text-xs text-slate-500">
                      {formatDateShort(h.d)} · {h.t} · {h.cn}
                    </div>
                  </div>
                  <span className="font-mono font-bold text-slate-900">₱{formatNum(h.amt)}</span>
                </div>
              ))}
          </div>
        ) : (
          <p className="text-sm text-slate-500">No oil sales saved yet.</p>
        )}
      </section>
    </div>
  );
}

/* ============================================================================
   4. UNDERGROUND FUEL STOCK & DISCHARGE FUEL TAB
============================================================================ */
interface StationStockTabProps {
  config: StationConfig;
  report: DailyReport;
  hasPriorDays: boolean;
  onUpdateReport: (next: DailyReport) => void;
}

export function StationStockTab({
  config,
  report,
  hasPriorDays,
  onUpdateReport,
}: StationStockTabProps) {
  const [prod, setProd] = useState<FuelProduct>('Diesel');
  const [qty, setQty] = useState('');
  const [cost, setCost] = useState('');
  const [driver, setDriver] = useState(config.drivers[0] || '');
  const [confirmDeleteIdx, setConfirmDeleteIdx] = useState<number | null>(null);
  const [stockNotice, setStockNotice] = useState<{ type: 'ok' | 'warn'; text: string } | null>(null);
  const stockBegRefs = useRef<Record<number, HTMLInputElement | null>>({});
  const stockAddRefs = useRef<Record<number, HTMLInputElement | null>>({});
  const stockEndRefs = useRef<Record<number, HTMLInputElement | null>>({});

  const handleStockKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    refs: React.MutableRefObject<Record<number, HTMLInputElement | null>>,
    idx: number
  ) => {
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      focusTableCell(refs.current[idx - 1]);
      return;
    }
    if (e.key === 'ArrowDown' || isEnterKey(e)) {
      e.preventDefault();
      focusTableCell(refs.current[idx + 1]);
    }
  };

  const calc = calcReport(report);
  const isNewStockSetup = !hasPriorDays && !report.stockSaved;

  const updateTank = (fuel: FuelProduct, patch: Partial<StockEntry>) => {
    const current = report.stock?.[fuel] || { b: 0, a: 0, e: '' };
    onUpdateReport({
      ...report,
      stock: {
        ...report.stock,
        [fuel]: { ...current, ...patch },
      },
    });
  };

  const handleSaveFuelStock = () => {
    const hasAnyEnding = FUEL_PRODUCTS.some((fuel) => {
      const v = report.stock?.[fuel]?.e;
      return v !== '' && v !== undefined && v !== null;
    });

    if (!isNewStockSetup && !hasAnyEnding) {
      setStockNotice({
        type: 'warn',
        text: 'Enter at least one Ending Dip before saving fuel stock.',
      });
      return;
    }

    const nextStock = { ...report.stock } as Record<FuelProduct, StockEntry>;
    FUEL_PRODUCTS.forEach((fuel) => {
      const cur = report.stock?.[fuel] || { b: 0, a: 0, e: '' };
      const hasEnding = cur.e !== '' && cur.e !== undefined && cur.e !== null;
      if (hasEnding) {
        const endVal = Number(cur.e) || 0;
        nextStock[fuel] = {
          b0: cur.b0 !== undefined ? Number(cur.b0) || 0 : Number(cur.b) || 0,
          b: endVal,
          aa: (Number(cur.aa) || 0) + (Number(cur.a) || 0),
          a: 0,
          se: endVal,
          e: '',
          sp: calc.byP[fuel].l,
        };
      } else if (isNewStockSetup) {
        const startVal = Number(cur.b) || 0;
        nextStock[fuel] = {
          b0: startVal,
          b: startVal,
          aa: (Number(cur.aa) || 0) + (Number(cur.a) || 0),
          a: 0,
          se: cur.se !== undefined ? Number(cur.se) || 0 : startVal,
          e: '',
          sp: cur.sp ?? 0,
        };
      } else {
        nextStock[fuel] = cur;
      }
    });

    onUpdateReport({
      ...report,
      stock: nextStock,
      stockSaved: true,
      stockCn: report.cashier || report.stockCn,
    });
    setStockNotice({
      type: 'ok',
      text: 'Saved fuel stock. Ending Dip moved to Beginning stock and cleared for the next reading ✓',
    });
  };

  const handleAddDischarge = (e: React.FormEvent) => {
    e.preventDefault();
    const qVal = Number(qty) || 0;
    const cVal = Number(cost) || 0;
    if (qVal <= 0) return;

    const currentTank = report.stock?.[prod] || { b: 0, a: 0, e: '' };
    const nextStock = {
      ...report.stock,
      [prod]: {
        ...currentTank,
        a: (Number(currentTank.a) || 0) + qVal,
      },
    };

    const nextDisch = [
      ...(report.disch || []),
      {
        p: prod,
        q: qVal,
        c: cVal,
        dr: driver.trim(),
      },
    ];

    onUpdateReport({
      ...report,
      stock: nextStock,
      disch: nextDisch,
    });
    setQty('');
    setCost('');
  };

  const handleDeleteDischarge = (idx: number) => {
    const target = (report.disch || [])[idx];
    const nextDisch = (report.disch || []).filter((_, i) => i !== idx);
    let nextStock = report.stock;
    if (target) {
      const tank = report.stock?.[target.p] || { b: 0, a: 0, e: '' };
      const remQ = Number(target.q) || 0;
      const curA = Number(tank.a) || 0;
      const nextA = Math.max(0, curA - remQ);
      const overflow = Math.max(0, remQ - curA);
      const nextAA = Math.max(0, (Number(tank.aa) || 0) - overflow);
      nextStock = {
        ...report.stock,
        [target.p]: {
          ...tank,
          a: nextA,
          ...(tank.aa !== undefined ? { aa: nextAA } : {}),
        },
      };
    }
    onUpdateReport({ ...report, disch: nextDisch, stock: nextStock });
    setConfirmDeleteIdx(null);
  };

  return (
    <div className="space-y-6">
      {stockNotice && (
        <div
          role={stockNotice.type === 'warn' ? 'alert' : 'status'}
          className={`px-4 py-2.5 rounded-lg text-sm font-medium border ${
            stockNotice.type === 'warn'
              ? 'bg-red-50 border-red-200 text-[#b91c1c]'
              : 'bg-neutral-100 border-neutral-300 text-black'
          }`}
        >
          {stockNotice.text}
        </div>
      )}

      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-slate-100">
          <h2 className="text-lg font-bold text-[#b91c1c]">Underground Stock (Liters)</h2>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 text-xs text-slate-600">
              <span>Cashier:</span>
              <span className="px-2.5 py-1.5 text-sm font-medium text-slate-800 bg-slate-50 border border-slate-200 rounded-md">
                {report.cashier || '—'}
              </span>
            </div>
            <button
              type="button"
              onClick={handleSaveFuelStock}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] cursor-pointer whitespace-nowrap"
            >
              <Save className="w-4 h-4" />
              Save fuel stock
            </button>
          </div>
        </div>

        <div className="px-3.5 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 flex items-center gap-2">
          <Lock className="w-3.5 h-3.5 text-[#b91c1c] shrink-0" />
          {isNewStockSetup ? (
            <span>
              <strong>New station setup:</strong> Enter your starting Beginning tank liters and Ending Dip, then click <strong>Save fuel stock</strong>. Once saved, Ending Dip moves into Beginning and carries forward automatically.
            </span>
          ) : (
            <span>
              <strong>Locked:</strong> Beginning stock carries forward automatically from the last saved Ending Dip. Enter Ending Dip and click <strong>Save fuel stock</strong> to move Ending to Beginning.
            </span>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[620px] text-sm border-collapse tabular-nums">
            <thead>
              <tr className="border-b-2 border-slate-900 text-xs text-slate-600">
                <th className="py-2 pr-3 text-left">PRODUCT</th>
                <th className="py-2 px-2 text-right">BEGINNING (L)</th>
                <th className="py-2 px-2 text-right">ADDED (L)</th>
                <th className="py-2 px-2 text-right">PUMP SALES (L)</th>
                <th className="py-2 px-2 text-right">ENDING DIP (L)</th>
                <th className="py-2 pl-2 text-right">DIFFERENCE</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 font-mono text-[13px]">
              {FUEL_PRODUCTS.map((fuel, fuelIdx) => {
                const s = report.stock?.[fuel] || { b: 0, a: 0, e: '' };
                const batchSales = Math.max(0, calc.byP[fuel].l - (Number(s.sp) || 0));
                const hasEnding = s.e !== '' && s.e !== undefined && s.e !== null;
                const diff = hasEnding
                  ? (Number(s.b) || 0) + (Number(s.a) || 0) - batchSales - (Number(s.e) || 0)
                  : null;
                const isLastFuel = fuelIdx === FUEL_PRODUCTS.length - 1;
                return (
                  <tr key={fuel}>
                    <td className="py-2 pr-3 font-sans font-semibold text-slate-900">{fuel}</td>
                    <td className="py-1.5 px-2 text-right">
                      {isNewStockSetup ? (
                        <input
                          ref={(el) => {
                            stockBegRefs.current[fuelIdx] = el;
                          }}
                          type="number"
                          step="0.01"
                          enterKeyHint={isLastFuel ? 'done' : 'next'}
                          value={s.b}
                          onWheel={(e) => e.currentTarget.blur()}
                          onKeyDown={(e) => handleStockKeyDown(e, stockBegRefs, fuelIdx)}
                          onChange={(e) => updateTank(fuel, { b: Number(e.target.value) || 0 })}
                          className="w-28 px-2.5 py-1 text-right bg-white border border-slate-300 rounded-md focus-visible:outline-2 focus-visible:outline-[#dc2626]"
                        />
                      ) : (
                        <span className="inline-block w-28 px-2.5 py-1 text-right text-slate-700 bg-slate-50 border border-slate-200 rounded-md select-none">
                          <AnimatedNumber value={s.b} decimals={2} />
                        </span>
                      )}
                    </td>
                    <td className="py-1.5 px-2 text-right">
                      <input
                        ref={(el) => {
                          stockAddRefs.current[fuelIdx] = el;
                        }}
                        type="number"
                        step="0.01"
                        enterKeyHint={isLastFuel ? 'done' : 'next'}
                        value={s.a}
                        onWheel={(e) => e.currentTarget.blur()}
                        onKeyDown={(e) => handleStockKeyDown(e, stockAddRefs, fuelIdx)}
                        onChange={(e) => updateTank(fuel, { a: Number(e.target.value) || 0 })}
                        className="w-28 px-2.5 py-1 text-right bg-white border border-slate-300 rounded-md focus-visible:outline-2 focus-visible:outline-[#dc2626]"
                      />
                    </td>
                    <td className="py-2 px-2 text-right">
                      <AnimatedNumber value={batchSales} decimals={2} />
                    </td>
                    <td className="py-1.5 px-2 text-right">
                      <input
                        ref={(el) => {
                          stockEndRefs.current[fuelIdx] = el;
                        }}
                        type="number"
                        step="0.01"
                        enterKeyHint={isLastFuel ? 'done' : 'next'}
                        placeholder="Ending"
                        value={s.e === '' || s.e === undefined || s.e === null ? '' : s.e}
                        onWheel={(e) => e.currentTarget.blur()}
                        onKeyDown={(e) => handleStockKeyDown(e, stockEndRefs, fuelIdx)}
                        onChange={(e) =>
                          updateTank(fuel, {
                            e: e.target.value === '' ? '' : Number(e.target.value) || 0,
                          })
                        }
                        className="w-28 px-2.5 py-1 text-right bg-white border border-slate-300 rounded-md focus-visible:outline-2 focus-visible:outline-[#dc2626]"
                      />
                    </td>
                    <td
                      className={`py-2 pl-2 text-right font-semibold ${
                        diff !== null && diff < -10 ? 'text-[#b91c1c]' : 'text-slate-900'
                      }`}
                    >
                      {diff === null ? '—' : <AnimatedNumber value={diff} decimals={2} />}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-[340px_1fr] gap-6 items-start">
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <h3 className="text-base font-bold text-[#b91c1c] mb-4">Record Fuel Delivery</h3>
          <form onSubmit={handleAddDischarge} className="space-y-3">
            <label className="block text-xs font-medium text-slate-700">
              Product
              <select
                value={prod}
                onChange={(e) => setProd(e.target.value as FuelProduct)}
                className="mt-1 w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                {FUEL_PRODUCTS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Quantity (Liters)
              <input
                type="number"
                step="0.01"
                required
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                placeholder="2000"
                className="mt-1 w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
              />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Cost price per liter (₱)
              <input
                type="number"
                step="0.01"
                value={cost}
                onChange={(e) => setCost(e.target.value)}
                placeholder="0.00"
                className="mt-1 w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
              />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Driver
              <input
                type="text"
                list="toink-driver-list"
                value={driver}
                onChange={(e) => setDriver(e.target.value)}
                placeholder="Driver name"
                className="mt-1 w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              />
              <datalist id="toink-driver-list">
                {config.drivers.map((d) => (
                  <option key={d} value={d} />
                ))}
              </datalist>
            </label>
            <button
              type="submit"
              className="w-full px-4 py-2 text-sm font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] cursor-pointer"
            >
              Add discharge fuel
            </button>
          </form>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between gap-4 mb-4">
            <h3 className="text-base font-bold text-[#b91c1c]">Discharge Fuel Deliveries</h3>
            <span className="text-sm font-bold font-mono text-slate-900">
              <AnimatedNumber value={sum((report.disch || []).map((x) => x.q))} decimals={0} suffix=" L" />
            </span>
          </div>

          {(report.disch || []).length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[480px] text-sm border-collapse tabular-nums">
                <thead>
                  <tr className="border-b-2 border-slate-900 text-xs text-slate-600">
                    <th className="py-2 pr-2 text-left">PRODUCT</th>
                    <th className="py-2 px-2 text-right">QTY (L)</th>
                    <th className="py-2 px-2 text-right">COST PRICE</th>
                    <th className="py-2 px-2 text-right">COST AMOUNT</th>
                    <th className="py-2 px-2 text-left">DRIVER</th>
                    <th className="py-2 pl-2 text-right" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 font-mono text-[13px]">
                  {(report.disch || []).map((d, idx) => (
                    <tr key={idx}>
                      <td className="py-2 pr-2 font-sans font-medium">{d.p}</td>
                      <td className="py-2 px-2 text-right">
                        <AnimatedNumber value={d.q} decimals={2} />
                      </td>
                      <td className="py-2 px-2 text-right">
                        <AnimatedNumber value={d.c} prefix="₱" />
                      </td>
                      <td className="py-2 px-2 text-right">
                        <AnimatedNumber value={d.q * d.c} prefix="₱" />
                      </td>
                      <td className="py-2 px-2 font-sans">{d.dr || '—'}</td>
                      <td className="py-2 pl-2 text-right font-sans">
                        {confirmDeleteIdx === idx ? (
                          <span className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleDeleteDischarge(idx)}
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
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteIdx(idx)}
                            className="text-xs font-semibold text-[#b91c1c] hover:underline cursor-pointer"
                          >
                            Remove
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm text-slate-500">No fuel deliveries recorded today.</p>
          )}
        </section>
      </div>
    </div>
  );
}

/* ============================================================================
   5. REPORT HISTORY TAB (IMPORTANT REPORT DETAILS, EDITING & SAVED DATES)
============================================================================ */
interface StationHistoryTabProps {
  config: StationConfig;
  report: DailyReport;
  reportKey?: string;
  days?: Record<string, DailyReport>;
  onUpdateReport: (next: DailyReport) => void;
  onUpdateConfig?: (next: StationConfig) => void;
  onOpenDailyReport?: () => void;
  onSelectReportDate?: (date: string) => void;
}

export function StationHistoryTab({
  config,
  report,
  reportKey,
  days,
  onUpdateReport,
  onUpdateConfig,
  onOpenDailyReport,
  onSelectReportDate,
}: StationHistoryTabProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [editDraft, setEditDraft] = useState<DailyReport | null>(null);
  const [editNotice, setEditNotice] = useState('');

  const activeKey = reportKey || makeReportKey(report.date, report.reportNo || 1);
  const activeData = isEditing && editDraft ? editDraft : report;
  const activeReportNo = reportNumberOfKey(activeKey, activeData);
  const calc = calcReport(activeData);
  const reportCashier = (activeData.cashier || '').trim() || '—';
  const reportShift = activeData.shift || 'First';

  const getStatusStyle = (os: number) => {
    if (os > 0.005) {
      return {
        label: 'Excess',
        badgeClass: 'bg-neutral-100 border-neutral-400 text-black',
        cardClass: 'bg-neutral-50 border-neutral-300 text-black',
        ringClass: 'ring-2 ring-[#dc2626] ring-offset-1',
      };
    }
    if (os < -0.005) {
      return {
        label: 'Short',
        badgeClass: 'bg-red-100 border-red-400 text-[#b91c1c]',
        cardClass: 'bg-red-50 border-red-200 text-[#b91c1c]',
        ringClass: 'ring-2 ring-red-500 ring-offset-1',
      };
    }
    return {
      label: 'Balanced',
      badgeClass: 'bg-slate-100 border-slate-300 text-slate-700',
      cardClass: 'bg-slate-50 border-slate-200 text-slate-800',
      ringClass: 'ring-2 ring-[#dc2626] ring-offset-1',
    };
  };

  const activeStatus = getStatusStyle(calc.os);

  const hasCurrentActivity =
    calc.total > 0 ||
    calc.rem > 0 ||
    calc.disb > 0 ||
    calc.charge > 0 ||
    (report.pumpH || []).length > 0 ||
    (report.oilH || []).length > 0 ||
    Boolean(report.stockSaved);

  const keyDetails = [
    { label: 'Pump Sales', detail: `${formatNum(calc.liters, 2)} L`, amount: calc.pump },
    { label: 'Oil & Lubes', detail: 'Cash sales', amount: calc.oil },
    { label: 'Account Receivables', detail: 'Collections', amount: calc.recv },
    { label: 'Other Services', detail: 'Service income', amount: calc.services },
    { label: 'Charge Sales', detail: 'Deduction', amount: calc.charge },
    { label: 'Disbursement', detail: 'Deduction', amount: calc.disb },
    { label: 'Cash Remitted', detail: 'Remittance', amount: calc.rem },
  ].filter(
    (item) =>
      Math.abs(item.amount) > 0.001 || (item.label === 'Pump Sales' && calc.liters > 0)
  );

  const savedDates = Object.keys(days || {})
    .sort(compareReportKeys)
    .reverse()
    .filter((d) => {
      const r = days?.[d];
      if (!r) return false;
      const c = calcReport(r);
      return (
        c.total > 0 ||
        c.rem > 0 ||
        c.disb > 0 ||
        c.charge > 0 ||
        (r.pumpH || []).length > 0 ||
        (r.oilH || []).length > 0 ||
        Boolean(r.stockSaved)
      );
    });

  const startEditing = () => {
    const cloned = JSON.parse(JSON.stringify(report)) as DailyReport;
    cloned.savedRemit = [...(cloned.savedRemit || []), ...(cloned.remit || [])];
    cloned.savedRecv = [...(cloned.savedRecv || []), ...(cloned.recv || [])];
    cloned.savedOther = [...(cloned.savedOther || []), ...(cloned.other || [])];
    cloned.savedDisbL = [...(cloned.savedDisbL || []), ...(cloned.disbL || [])];
    cloned.remit = [];
    cloned.recv = [];
    cloned.other = [];
    cloned.disbL = [];
    setEditDraft(cloned);
    setIsEditing(true);
    setEditNotice('');
  };

  const cancelEditing = () => {
    setIsEditing(false);
    setEditDraft(null);
  };

  const saveAllEdits = () => {
    if (!editDraft) return;
    const cleanCashier = (editDraft.cashier || '').trim() || report.cashier;
    const cleanShift = editDraft.shift || report.shift || 'First';

    const tagLedger = (list: LedgerEntry[] | undefined) =>
      (list || []).map((e) => ({ ...e, cn: cleanCashier, shift: cleanShift }));
    const tagDisb = (list: DisbEntry[] | undefined) =>
      (list || []).map((d) => ({ ...d, cn: cleanCashier, shift: cleanShift }));

    const nextCharges = (editDraft.chargeL || []).map((c) => ({
      ...c,
      cn: cleanCashier,
    }));

    const nextReport: DailyReport = {
      ...editDraft,
      cashier: cleanCashier,
      stockCn: cleanCashier,
      shift: cleanShift,
      savedRemit: tagLedger(editDraft.savedRemit),
      savedRecv: tagLedger(editDraft.savedRecv),
      savedOther: tagLedger(editDraft.savedOther),
      savedDisbL: tagDisb(editDraft.savedDisbL),
      remit: [],
      recv: [],
      other: [],
      disbL: [],
      chargeL: nextCharges,
    };

    // Sync Charge Sales edits/removals with SOA if ids match
    if (onUpdateConfig) {
      const origIds = new Set(
        (report.chargeL || []).map((c) => c.id).filter((id): id is string => Boolean(id))
      );
      const nextById = new Map<string, ChargeEntry>();
      nextCharges.forEach((c) => {
        if (c.id) nextById.set(c.id, c);
      });

      const nextCustomers = [...(config.customers || [])];
      nextCharges.forEach((c) => {
        if (c.cu && !nextCustomers.includes(c.cu)) nextCustomers.push(c.cu);
      });

      const nextSoa = (config.soa || [])
        .filter((s) => !s.ref || !origIds.has(s.ref) || nextById.has(s.ref))
        .map((s) => {
          if (!s.ref) return s;
          const updated = nextById.get(s.ref);
          if (!updated) return s;
          return {
            ...s,
            c: updated.cu,
            r: `INV ${updated.inv} · ${updated.pt}`,
            ch: updated.a,
          };
        });

      onUpdateConfig({ ...config, customers: nextCustomers, soa: nextSoa });
    }

    onUpdateReport(nextReport);
    setIsEditing(false);
    setEditDraft(null);
    setEditNotice(
      `Saved all changes to ${formatDateShort(nextReport.date)} for ${cleanCashier} (${cleanShift} shift).`
    );
  };

  const updateDraftPump = (
    idx: number,
    openVal: number,
    closeRaw: string,
    priceVal: number
  ) => {
    if (!editDraft) return;
    const nextPumps = (editDraft.pumps || []).map((p, i) => {
      if (i !== idx) return p;
      if (closeRaw.trim() === '') {
        return {
          ...p,
          o0: undefined,
          o: openVal,
          c: '',
          sl: 0,
          sa: 0,
          pr: priceVal,
        };
      }
      const closeVal = Number(closeRaw) || 0;
      const liters = closeVal - openVal;
      const amt = liters * priceVal;
      return {
        ...p,
        o0: openVal,
        o: closeVal,
        c: '',
        sl: liters,
        sa: amt,
        pr: priceVal,
      };
    });
    setEditDraft({ ...editDraft, pumps: nextPumps });
  };

  const updateDraftLedgerRow = (
    field: 'savedRemit' | 'savedRecv' | 'savedOther',
    idx: number,
    patch: Partial<LedgerEntry>
  ) => {
    if (!editDraft) return;
    const nextList = (editDraft[field] || []).map((e, i) =>
      i === idx ? { ...e, ...patch } : e
    );
    setEditDraft({ ...editDraft, [field]: nextList });
  };

  const removeDraftLedgerRow = (
    field: 'savedRemit' | 'savedRecv' | 'savedOther',
    idx: number
  ) => {
    if (!editDraft) return;
    setEditDraft({
      ...editDraft,
      [field]: (editDraft[field] || []).filter((_, i) => i !== idx),
    });
  };

  const addDraftLedgerRow = (field: 'savedRemit' | 'savedRecv' | 'savedOther') => {
    if (!editDraft) return;
    const nextEntry: LedgerEntry = {
      d: editDraft.date,
      t: currentTimeStr(),
      cn: (editDraft.cashier || '').trim() || 'Cashier',
      shift: editDraft.shift || 'First',
      a: 0,
      m: '',
    };
    setEditDraft({
      ...editDraft,
      [field]: [...(editDraft[field] || []), nextEntry],
    });
  };

  const updateDraftDisbItem = (
    disbIdx: number,
    itemIdx: number,
    patch: Partial<DisbItem>
  ) => {
    if (!editDraft) return;
    const nextDisbL = (editDraft.savedDisbL || []).map((d, di) => {
      if (di !== disbIdx) return d;
      const nextItems = (d.items || []).map((it, ii) => {
        if (ii !== itemIdx) return it;
        const merged = { ...it, ...patch };
        merged.a = Math.max(
          0,
          (Number(merged.q) || 0) * (Number(merged.p) || 0) - (Number(merged.dc) || 0)
        );
        return merged;
      });
      return {
        ...d,
        items: nextItems,
        a: sum(nextItems.map((x) => x.a)),
      };
    });
    setEditDraft({ ...editDraft, savedDisbL: nextDisbL });
  };

  const removeDraftDisbVoucher = (disbIdx: number) => {
    if (!editDraft) return;
    setEditDraft({
      ...editDraft,
      savedDisbL: (editDraft.savedDisbL || []).filter((_, i) => i !== disbIdx),
    });
  };

  const updateDraftOilRow = (
    idx: number,
    values: {
      beg: number;
      add: number;
      cashQty: number;
      chgQty: number;
      pr: number;
    }
  ) => {
    if (!editDraft) return;
    const ending = values.beg + values.add - values.cashQty - values.chgQty;
    const nextOils = (editDraft.oils || []).map((o, i) => {
      if (i !== idx) return o;
      return {
        ...o,
        b0: values.beg,
        b: ending,
        aa: values.add,
        a: 0,
        sq: values.cashQty,
        q: 0,
        scq: values.chgQty,
        cq: 0,
        sa: values.cashQty * values.pr,
        pr: values.pr,
        e: '' as const,
      };
    });
    setEditDraft({ ...editDraft, oils: nextOils });
  };

  const updateDraftStock = (
    fuel: FuelProduct,
    patch: Partial<{ b: number; a: number; e: number }>
  ) => {
    if (!editDraft) return;
    const cur = editDraft.stock?.[fuel] || { b: 0, a: 0, e: '' };
    const row = calcStockRow(cur, 0);
    const nextB = patch.b !== undefined ? patch.b : row.b;
    const nextA = patch.a !== undefined ? patch.a : row.a;
    const nextE = patch.e !== undefined ? patch.e : row.e;
    setEditDraft({
      ...editDraft,
      stockSaved: true,
      stock: {
        ...editDraft.stock,
        [fuel]: {
          ...cur,
          b0: nextB,
          b: nextE,
          aa: nextA,
          a: 0,
          se: nextE,
          e: '',
        },
      },
    });
  };

  const updateDraftCharge = (idx: number, patch: Partial<ChargeEntry>) => {
    if (!editDraft) return;
    setEditDraft({
      ...editDraft,
      chargeL: (editDraft.chargeL || []).map((c, i) =>
        i === idx ? { ...c, ...patch } : c
      ),
    });
  };

  const removeDraftCharge = (idx: number) => {
    if (!editDraft) return;
    setEditDraft({
      ...editDraft,
      chargeL: (editDraft.chargeL || []).filter((_, i) => i !== idx),
    });
  };

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-lg font-bold text-[#b91c1c]">Saved Report History</h2>
            <span
              className={`px-2.5 py-0.5 text-xs font-bold rounded-md border ${activeStatus.badgeClass}`}
            >
              {formatDateShort(activeData.date)} · Report {activeReportNo} · {activeStatus.label}
              {Math.abs(calc.os) > 0.005 ? ` ₱${formatNum(Math.abs(calc.os))}` : ''}
            </span>
          </div>
          <p className="text-xs text-slate-500">
            Cashier: <strong className="text-slate-800">{reportCashier}</strong> · Shift:{' '}
            <strong className="text-slate-800">{reportShift}</strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isEditing ? (
            <button
              type="button"
              data-guide="btn-history-edit"
              onClick={startEditing}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold text-white bg-[#dc2626] rounded-lg hover:bg-[#b91c1c] cursor-pointer whitespace-nowrap"
            >
              <Pencil className="w-4 h-4 shrink-0" />
              Edit
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={saveAllEdits}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] cursor-pointer whitespace-nowrap"
              >
                <Save className="w-4 h-4 shrink-0" />
                Save Changes
              </button>
              <button
                type="button"
                onClick={cancelEditing}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
              >
                <X className="w-4 h-4 shrink-0" />
                Cancel
              </button>
            </>
          )}

          {onOpenDailyReport && (
            <button
              type="button"
              onClick={onOpenDailyReport}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold text-[#b91c1c] bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 cursor-pointer whitespace-nowrap"
            >
              <FileText className="w-4 h-4 shrink-0" />
              View Daily Report
            </button>
          )}
        </div>
      </div>

      {editNotice && !isEditing && (
        <div
          role="status"
          className="px-4 py-2.5 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-lg text-sm font-medium"
        >
          {editNotice}
        </div>
      )}

      {isEditing && editDraft ? (
        <div className="space-y-6">
          {/* Cashier & Shift */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-50 border border-slate-200 rounded-lg p-4">
            <label className="block text-xs font-semibold text-slate-700">
              Cashier Name
              <input
                type="text"
                value={editDraft.cashier || ''}
                onChange={(e) =>
                  setEditDraft({ ...editDraft, cashier: e.target.value })
                }
                className="mt-1 w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-md"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Shift
              <select
                value={editDraft.shift || 'First'}
                onChange={(e) =>
                  setEditDraft({ ...editDraft, shift: e.target.value })
                }
                className="mt-1 w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-md"
              >
                <option value="First">First</option>
                <option value="Second">Second</option>
                <option value="Night">Night</option>
              </select>
            </label>
          </div>

          {/* 1. Pump Meters */}
          {(() => {
            const activeOrder = getPumpOrder(config.pumpOrder);
            const orderedPumpGroups = activeOrder
              .map((product) => ({
                product,
                group: (editDraft.pumps || [])
                  .map((p, idx) => ({ p, idx, line: calc.pl[idx] || { l: 0, a: 0 } }))
                  .filter((x) => x.p.p === product),
              }))
              .filter((g) => g.group.length > 0);

            return (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-[#b91c1c]">Pump Meters</h3>
                  <span className="text-[11px] text-slate-500">
                    Arrangement:{' '}
                    {activeOrder
                      .map((p) => (p === 'Super' ? 'Super (Premium)' : p))
                      .join(' → ')}
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-xs sm:text-sm border-collapse tabular-nums">
                    <thead>
                      <tr className="border-b-2 border-slate-900 text-xs text-slate-600">
                        <th className="py-2 pr-2 text-left">PUMP</th>
                        <th className="py-2 px-2 text-right">OPENING</th>
                        <th className="py-2 px-2 text-right">CLOSING</th>
                        <th className="py-2 px-2 text-right">LITERS</th>
                        <th className="py-2 px-2 text-right">PRICE (₱)</th>
                        <th className="py-2 pl-2 text-right">AMOUNT (₱)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {orderedPumpGroups.map(({ product, group }) => (
                        <Fragment key={product}>
                          <tr className="bg-slate-50/80">
                            <td
                              colSpan={6}
                              className="py-1.5 px-2 text-xs font-bold text-[#b91c1c]"
                            >
                              {product === 'Diesel'
                                ? 'Diesel'
                                : product === 'Super'
                                  ? 'Gasoline — Super (Premium)'
                                  : `Gasoline — ${product}`}
                            </td>
                          </tr>
                          {group.map(({ p, idx, line }, pumpNumIdx) => {
                            const openVal =
                              p.o0 !== undefined ? Number(p.o0) || 0 : Number(p.o) || 0;
                            const closeStr =
                              p.c !== '' && p.c != null
                                ? String(p.c)
                                : p.o0 !== undefined || (Number(p.sl) || 0) !== 0
                                  ? String(p.o)
                                  : '';
                            return (
                              <tr key={idx}>
                                <td className="py-1.5 pr-2 font-semibold text-slate-800 whitespace-nowrap">
                                  {product} · Pump {pumpNumIdx + 1}
                                </td>
                                <td className="py-1.5 px-2 text-right">
                                  <input
                                    type="number"
                                    step="0.001"
                                    value={openVal}
                                    onChange={(e) =>
                                      updateDraftPump(
                                        idx,
                                        Number(e.target.value) || 0,
                                        closeStr,
                                        Number(p.pr) || 0
                                      )
                                    }
                                    className="w-28 px-2 py-1 text-right font-mono bg-white border border-slate-300 rounded-md"
                                  />
                                </td>
                                <td className="py-1.5 px-2 text-right">
                                  <input
                                    type="number"
                                    step="0.001"
                                    placeholder="Closing"
                                    value={closeStr}
                                    onChange={(e) =>
                                      updateDraftPump(
                                        idx,
                                        openVal,
                                        e.target.value,
                                        Number(p.pr) || 0
                                      )
                                    }
                                    className="w-28 px-2 py-1 text-right font-mono bg-white border border-slate-300 rounded-md"
                                  />
                                </td>
                                <td className="py-1.5 px-2 text-right font-mono text-slate-700">
                                  {formatNum(line.l, 3)}
                                </td>
                                <td className="py-1.5 px-2 text-right">
                                  <input
                                    type="number"
                                    step="0.01"
                                    value={p.pr}
                                    onChange={(e) =>
                                      updateDraftPump(
                                        idx,
                                        openVal,
                                        closeStr,
                                        Number(e.target.value) || 0
                                      )
                                    }
                                    className="w-24 px-2 py-1 text-right font-mono bg-white border border-slate-300 rounded-md"
                                  />
                                </td>
                                <td className="py-1.5 pl-2 text-right font-mono font-semibold text-slate-900">
                                  ₱{formatNum(line.a)}
                                </td>
                              </tr>
                            );
                          })}
                        </Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}

          {/* 2. Cash Remittance, Account Receivables, Other Services */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {(
              [
                ['savedRemit', 'Cash Remittance'],
                ['savedRecv', 'Account Receivables'],
                ['savedOther', 'Other Services'],
              ] as const
            ).map(([field, title]) => {
              const list = editDraft[field] || [];
              return (
                <div
                  key={field}
                  className="border border-slate-200 rounded-lg p-4 space-y-3 bg-slate-50/50"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-[#b91c1c]">{title}</h3>
                    <button
                      type="button"
                      onClick={() => addDraftLedgerRow(field)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-[#15803d] rounded-md hover:bg-[#166534] cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add
                    </button>
                  </div>
                  {list.length ? (
                    <div className="space-y-2">
                      {list.map((entry, idx) => (
                        <div
                          key={idx}
                          className="flex items-center gap-2 bg-white border border-slate-200 rounded-md p-2"
                        >
                          <input
                            type="text"
                            placeholder="Note / message"
                            value={entry.m || ''}
                            onChange={(e) =>
                              updateDraftLedgerRow(field, idx, { m: e.target.value })
                            }
                            className="flex-1 min-w-0 px-2 py-1 text-xs border border-slate-300 rounded"
                          />
                          <input
                            type="number"
                            step="0.01"
                            value={entry.a}
                            onChange={(e) =>
                              updateDraftLedgerRow(field, idx, {
                                a: Number(e.target.value) || 0,
                              })
                            }
                            className="w-24 px-2 py-1 text-xs text-right font-mono border border-slate-300 rounded"
                          />
                          <button
                            type="button"
                            aria-label={`Remove ${title} entry`}
                            onClick={() => removeDraftLedgerRow(field, idx)}
                            className="p-1 text-slate-400 hover:text-[#b91c1c] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500">No entries recorded.</p>
                  )}
                </div>
              );
            })}
          </div>

          {/* 3. Disbursement */}
          <div className="border border-slate-200 rounded-lg p-4 space-y-3 bg-slate-50/50">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#b91c1c]">Disbursement</h3>
              <span className="text-xs font-bold font-mono text-slate-900">
                Total: ₱{formatNum(calc.disb)}
              </span>
            </div>
            {(editDraft.savedDisbL || []).length ? (
              <div className="space-y-3">
                {(editDraft.savedDisbL || []).map((voucher, di) => (
                  <div
                    key={di}
                    className="bg-white border border-slate-200 rounded-md p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span>Voucher #{di + 1} · {voucher.t || '—'}</span>
                      <button
                        type="button"
                        onClick={() => removeDraftDisbVoucher(di)}
                        className="text-xs font-semibold text-[#b91c1c] hover:underline cursor-pointer"
                      >
                        Remove voucher
                      </button>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[540px] text-xs border-collapse tabular-nums">
                        <thead>
                          <tr className="border-b border-slate-300 text-slate-600">
                            <th className="py-1 pr-2 text-left">PARTICULARS</th>
                            <th className="py-1 px-2 text-right">QTY</th>
                            <th className="py-1 px-2 text-left">UOM</th>
                            <th className="py-1 px-2 text-right">PRICE</th>
                            <th className="py-1 px-2 text-right">DISC</th>
                            <th className="py-1 pl-2 text-right">AMOUNT</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {(voucher.items || []).map((it, ii) => (
                            <tr key={ii}>
                              <td className="py-1 pr-2">
                                <input
                                  type="text"
                                  value={it.n}
                                  onChange={(e) =>
                                    updateDraftDisbItem(di, ii, { n: e.target.value })
                                  }
                                  className="w-full px-2 py-1 border border-slate-300 rounded"
                                />
                              </td>
                              <td className="py-1 px-2 text-right">
                                <input
                                  type="number"
                                  step="1"
                                  value={it.q}
                                  onChange={(e) =>
                                    updateDraftDisbItem(di, ii, {
                                      q: Number(e.target.value) || 0,
                                    })
                                  }
                                  className="w-16 px-2 py-1 text-right font-mono border border-slate-300 rounded"
                                />
                              </td>
                              <td className="py-1 px-2">
                                <input
                                  type="text"
                                  value={it.u}
                                  onChange={(e) =>
                                    updateDraftDisbItem(di, ii, { u: e.target.value })
                                  }
                                  className="w-16 px-2 py-1 border border-slate-300 rounded"
                                />
                              </td>
                              <td className="py-1 px-2 text-right">
                                <input
                                  type="number"
                                  step="0.01"
                                  value={it.p}
                                  onChange={(e) =>
                                    updateDraftDisbItem(di, ii, {
                                      p: Number(e.target.value) || 0,
                                    })
                                  }
                                  className="w-20 px-2 py-1 text-right font-mono border border-slate-300 rounded"
                                />
                              </td>
                              <td className="py-1 px-2 text-right">
                                <input
                                  type="number"
                                  step="0.01"
                                  value={it.dc}
                                  onChange={(e) =>
                                    updateDraftDisbItem(di, ii, {
                                      dc: Number(e.target.value) || 0,
                                    })
                                  }
                                  className="w-20 px-2 py-1 text-right font-mono border border-slate-300 rounded"
                                />
                              </td>
                              <td className="py-1 pl-2 text-right font-mono font-semibold">
                                ₱{formatNum(it.a)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500">No disbursements recorded.</p>
            )}
          </div>

          {/* 4. Oil & Lubes */}
          <div className="space-y-2">
            <h3 className="text-sm font-bold text-[#b91c1c]">Oil &amp; Lubes</h3>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] text-xs sm:text-sm border-collapse tabular-nums">
                <thead>
                  <tr className="border-b-2 border-slate-900 text-xs text-slate-600">
                    <th className="py-2 pr-2 text-left">PRODUCT</th>
                    <th className="py-2 px-2 text-right">BEG.</th>
                    <th className="py-2 px-2 text-right">ADD</th>
                    <th className="py-2 px-2 text-right">CASH QTY</th>
                    <th className="py-2 px-2 text-right">CHG QTY</th>
                    <th className="py-2 px-2 text-right">PRICE (₱)</th>
                    <th className="py-2 px-2 text-right">ENDING</th>
                    <th className="py-2 pl-2 text-right">AMOUNT (₱)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {(editDraft.oils || []).map((o, idx) => {
                    const od = calcOilRow(o);
                    return (
                      <tr key={idx}>
                        <td className="py-1.5 pr-2 font-medium text-slate-800">{o.n}</td>
                        <td className="py-1.5 px-2 text-right">
                          <input
                            type="number"
                            step="1"
                            value={od.b}
                            onChange={(e) =>
                              updateDraftOilRow(idx, {
                                beg: Number(e.target.value) || 0,
                                add: od.a,
                                cashQty: od.q,
                                chgQty: (Number(o.scq) || 0) + (Number(o.cq) || 0),
                                pr: Number(o.pr) || 0,
                              })
                            }
                            className="w-20 px-2 py-1 text-right font-mono bg-white border border-slate-300 rounded-md"
                          />
                        </td>
                        <td className="py-1.5 px-2 text-right">
                          <input
                            type="number"
                            step="1"
                            value={od.a}
                            onChange={(e) =>
                              updateDraftOilRow(idx, {
                                beg: od.b,
                                add: Number(e.target.value) || 0,
                                cashQty: od.q,
                                chgQty: (Number(o.scq) || 0) + (Number(o.cq) || 0),
                                pr: Number(o.pr) || 0,
                              })
                            }
                            className="w-20 px-2 py-1 text-right font-mono bg-white border border-slate-300 rounded-md"
                          />
                        </td>
                        <td className="py-1.5 px-2 text-right">
                          <input
                            type="number"
                            step="1"
                            value={od.q}
                            onChange={(e) =>
                              updateDraftOilRow(idx, {
                                beg: od.b,
                                add: od.a,
                                cashQty: Number(e.target.value) || 0,
                                chgQty: (Number(o.scq) || 0) + (Number(o.cq) || 0),
                                pr: Number(o.pr) || 0,
                              })
                            }
                            className="w-20 px-2 py-1 text-right font-mono bg-white border border-slate-300 rounded-md"
                          />
                        </td>
                        <td className="py-1.5 px-2 text-right">
                          <input
                            type="number"
                            step="1"
                            value={(Number(o.scq) || 0) + (Number(o.cq) || 0)}
                            onChange={(e) =>
                              updateDraftOilRow(idx, {
                                beg: od.b,
                                add: od.a,
                                cashQty: od.q,
                                chgQty: Number(e.target.value) || 0,
                                pr: Number(o.pr) || 0,
                              })
                            }
                            className="w-20 px-2 py-1 text-right font-mono bg-white border border-slate-300 rounded-md"
                          />
                        </td>
                        <td className="py-1.5 px-2 text-right">
                          <input
                            type="number"
                            step="0.01"
                            value={o.pr}
                            onChange={(e) =>
                              updateDraftOilRow(idx, {
                                beg: od.b,
                                add: od.a,
                                cashQty: od.q,
                                chgQty: (Number(o.scq) || 0) + (Number(o.cq) || 0),
                                pr: Number(e.target.value) || 0,
                              })
                            }
                            className="w-22 px-2 py-1 text-right font-mono bg-white border border-slate-300 rounded-md"
                          />
                        </td>
                        <td className="py-1.5 px-2 text-right">
                          <input
                            type="number"
                            step="1"
                            value={od.e}
                            onChange={(e) => {
                              const nextEnd = Number(e.target.value) || 0;
                              const chgQty = (Number(o.scq) || 0) + (Number(o.cq) || 0);
                              updateDraftOilRow(idx, {
                                beg: od.b,
                                add: od.a,
                                cashQty: od.b + od.a - chgQty - nextEnd,
                                chgQty,
                                pr: Number(o.pr) || 0,
                              });
                            }}
                            className="w-20 px-2 py-1 text-right font-mono bg-white border border-slate-300 rounded-md"
                          />
                        </td>
                        <td className="py-1.5 pl-2 text-right font-mono font-semibold text-slate-900">
                          ₱{formatNum(od.amt)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* 5. Fuel Stock */}
          <div className="space-y-2">
            <h3 className="text-sm font-bold text-[#b91c1c]">Fuel Stock (Liters)</h3>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[540px] text-xs sm:text-sm border-collapse tabular-nums">
                <thead>
                  <tr className="border-b-2 border-slate-900 text-xs text-slate-600">
                    <th className="py-2 pr-2 text-left">PRODUCT</th>
                    <th className="py-2 px-2 text-right">BEGINNING</th>
                    <th className="py-2 px-2 text-right">ADDITIONAL</th>
                    <th className="py-2 px-2 text-right">SALES</th>
                    <th className="py-2 px-2 text-right">ENDING</th>
                    <th className="py-2 pl-2 text-right">DIFFERENCE</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {FUEL_PRODUCTS.map((fuel) => {
                    const salesL = calc.byP[fuel].l;
                    const row = calcStockRow(editDraft.stock?.[fuel], salesL);
                    return (
                      <tr key={fuel}>
                        <td className="py-1.5 pr-2 font-semibold text-slate-800">{fuel}</td>
                        <td className="py-1.5 px-2 text-right">
                          <input
                            type="number"
                            step="0.001"
                            value={row.b}
                            onChange={(e) =>
                              updateDraftStock(fuel, { b: Number(e.target.value) || 0 })
                            }
                            className="w-24 px-2 py-1 text-right font-mono bg-white border border-slate-300 rounded-md"
                          />
                        </td>
                        <td className="py-1.5 px-2 text-right">
                          <input
                            type="number"
                            step="0.001"
                            value={row.a}
                            onChange={(e) =>
                              updateDraftStock(fuel, { a: Number(e.target.value) || 0 })
                            }
                            className="w-24 px-2 py-1 text-right font-mono bg-white border border-slate-300 rounded-md"
                          />
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono text-slate-700">
                          {formatNum(salesL, 3)}
                        </td>
                        <td className="py-1.5 px-2 text-right">
                          <input
                            type="number"
                            step="0.001"
                            value={row.e}
                            onChange={(e) =>
                              updateDraftStock(fuel, { e: Number(e.target.value) || 0 })
                            }
                            className="w-24 px-2 py-1 text-right font-mono bg-white border border-slate-300 rounded-md"
                          />
                        </td>
                        <td className="py-1.5 pl-2 text-right font-mono font-semibold text-slate-900">
                          {formatNum(row.diff, 3)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* 6. Charge Sales */}
          <div className="space-y-2">
            <h3 className="text-sm font-bold text-[#b91c1c]">Charge Sales</h3>
            {(editDraft.chargeL || []).length ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[600px] text-xs sm:text-sm border-collapse tabular-nums">
                  <thead>
                    <tr className="border-b-2 border-slate-900 text-xs text-slate-600">
                      <th className="py-2 pr-2 text-left">CUSTOMER</th>
                      <th className="py-2 px-2 text-left">INVOICE</th>
                      <th className="py-2 px-2 text-right">QTY</th>
                      <th className="py-2 px-2 text-left">PARTICULARS</th>
                      <th className="py-2 px-2 text-right">AMOUNT (₱)</th>
                      <th className="py-2 pl-2 text-right" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {(editDraft.chargeL || []).map((c, idx) => (
                      <tr key={c.id || idx}>
                        <td className="py-1.5 pr-2">
                          <input
                            type="text"
                            value={c.cu}
                            onChange={(e) =>
                              updateDraftCharge(idx, { cu: e.target.value })
                            }
                            className="w-full px-2 py-1 bg-white border border-slate-300 rounded-md"
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            type="text"
                            value={c.inv}
                            onChange={(e) =>
                              updateDraftCharge(idx, { inv: e.target.value })
                            }
                            className="w-24 px-2 py-1 font-mono bg-white border border-slate-300 rounded-md"
                          />
                        </td>
                        <td className="py-1.5 px-2 text-right">
                          <input
                            type="text"
                            value={c.q}
                            onChange={(e) =>
                              updateDraftCharge(idx, { q: e.target.value })
                            }
                            className="w-20 px-2 py-1 text-right font-mono bg-white border border-slate-300 rounded-md"
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            type="text"
                            value={c.pt}
                            onChange={(e) =>
                              updateDraftCharge(idx, { pt: e.target.value })
                            }
                            className="w-full px-2 py-1 bg-white border border-slate-300 rounded-md"
                          />
                        </td>
                        <td className="py-1.5 px-2 text-right">
                          <input
                            type="number"
                            step="0.01"
                            value={c.a}
                            onChange={(e) =>
                              updateDraftCharge(idx, { a: Number(e.target.value) || 0 })
                            }
                            className="w-24 px-2 py-1 text-right font-mono bg-white border border-slate-300 rounded-md"
                          />
                        </td>
                        <td className="py-1.5 pl-2 text-right">
                          <button
                            type="button"
                            aria-label="Remove charge sale"
                            onClick={() => removeDraftCharge(idx)}
                            className="p-1 text-slate-400 hover:text-[#b91c1c] cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-xs text-slate-500">No charge sales recorded.</p>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={cancelEditing}
              className="px-4 py-2 text-sm font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={saveAllEdits}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] cursor-pointer"
            >
              <Save className="w-4 h-4 shrink-0" />
              Save Changes
            </button>
          </div>
        </div>
      ) : hasCurrentActivity ? (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="station-kpi-widget min-w-0 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
              <div className="text-xs text-slate-500 truncate">Total Sales</div>
              <div className="text-base font-bold font-mono text-slate-900 mt-0.5">
                <AnimatedNumber value={calc.total} prefix="₱" autoFit />
              </div>
            </div>
            <div className="station-kpi-widget min-w-0 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
              <div className="text-xs text-slate-500 truncate">Cash for Remittance</div>
              <div className="text-base font-bold font-mono text-[#b91c1c] mt-0.5">
                <AnimatedNumber value={calc.due} prefix="₱" autoFit />
              </div>
            </div>
            <div className="station-kpi-widget min-w-0 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
              <div className="text-xs text-slate-500 truncate">Cash Remitted</div>
              <div className="text-base font-bold font-mono text-slate-900 mt-0.5">
                <AnimatedNumber value={calc.rem} prefix="₱" autoFit />
              </div>
            </div>
            <div className={`station-kpi-widget min-w-0 border rounded-lg px-3.5 py-2.5 ${activeStatus.cardClass}`}>
              <div className="text-xs font-medium truncate">{activeStatus.label}</div>
              <div className="text-base font-bold font-mono mt-0.5">
                <AnimatedNumber value={Math.abs(calc.os)} prefix="₱" autoFit />
              </div>
            </div>
          </div>

          {keyDetails.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse tabular-nums">
                <thead>
                  <tr className="border-b-2 border-slate-900 text-xs text-slate-600">
                    <th className="py-2 pr-2 text-left">IMPORTANT DETAIL</th>
                    <th className="py-2 px-2 text-left">NOTE</th>
                    <th className="py-2 pl-2 text-right">AMOUNT</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {keyDetails.map((item) => (
                    <tr key={item.label}>
                      <td className="py-2 pr-2 font-semibold text-slate-800">{item.label}</td>
                      <td className="py-2 px-2 text-slate-500">{item.detail}</td>
                      <td className="py-2 pl-2 text-right font-mono font-semibold text-slate-900">
                        <AnimatedNumber value={item.amount} prefix="₱" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : (
        <p className="text-sm text-slate-500">
          No saved records yet for {formatDateShort(report.date)}. Save Pump Meters, Cash &amp; Ledger, Oil &amp; Lubes, Fuel Stock, or Charge Sales to see them here.
        </p>
      )}

      {savedDates.length > 0 && onSelectReportDate && (
        <div className="pt-4 border-t border-slate-100 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              Saved Report Dates
            </span>
            <div className="flex items-center gap-3 text-[11px] font-semibold">
              <span className="text-[#15803d]">Green = Excess</span>
              <span className="text-[#b91c1c]">Red = Short</span>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {savedDates.map((d) => {
              const r = days![d];
              const c = calcReport(r);
              const status = getStatusStyle(c.os);
              const rDate = reportDateOfKey(d);
              const rNo = reportNumberOfKey(d, r);
              const isCurrent = d === activeKey;
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => {
                    setIsEditing(false);
                    setEditDraft(null);
                    setEditNotice('');
                    onSelectReportDate(d);
                  }}
                  className={`px-3 py-1.5 text-xs font-semibold border rounded-lg cursor-pointer transition-colors ${status.badgeClass} ${
                    isCurrent ? status.ringClass : 'hover:opacity-90'
                  }`}
                >
                  {formatDateShort(rDate)} · Report {rNo} · {r.cashier || '—'} ({r.shift || 'First'}) ·{' '}
                  {status.label}
                  {Math.abs(c.os) > 0.005 ? ` ₱${formatNum(Math.abs(c.os))}` : ''}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}

