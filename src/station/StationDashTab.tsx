import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Sparkles } from 'lucide-react';
import {
  calcReport,
  calcStockRow,
  compareReportKeys,
  createSampleReport,
  dateKey,
  formatNum,
  getReportsForDate,
  osLabel,
  reportDateOfKey,
  sum,
  todayKey,
} from '../lib/toinkEngine';
import type {
  DailyReport,
  FuelProduct,
  Station,
  StationConfig,
} from '../types/toink';
import { FUEL_PRODUCTS } from '../types/toink';
import { AnimatedNumber } from './AnimatedNumber';

interface StationDashTabProps {
  station: Station;
  config: StationConfig;
  days: Record<string, DailyReport>;
  activeDate: string;
  onOpenReportDate: (date: string) => void;
  onCreateDay: (date: string) => void;
  onSaveDays: (nextDays: Record<string, DailyReport>) => void;
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function StationDashTab({
  station,
  config,
  days,
  onOpenReportDate,
  onCreateDay,
  onSaveDays,
}: StationDashTabProps) {
  const today = todayKey();
  const [calYear, setCalYear] = useState<number>(() => Number(today.slice(0, 4)));
  const [calMonth, setCalMonth] = useState<number>(() => Number(today.slice(5, 7)) - 1);
  const [selectedDay, setSelectedDay] = useState<string>(today);
  const [metric, setMetric] = useState<'sales' | 'liters'>('sales');
  const [clock, setClock] = useState<string>(() => formatClock());
  const [tilt, setTilt] = useState<{ rx: number; ry: number }>({ rx: 0, ry: 0 });

  useEffect(() => {
    const id = window.setInterval(() => setClock(formatClock()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const keys = useMemo(() => Object.keys(days).sort(compareReportKeys), [days]);
  const todayReports = useMemo(() => getReportsForDate(days, today), [days, today]);
  const latestKey = todayReports.length
    ? todayReports[todayReports.length - 1].key
    : keys[keys.length - 1] || '';
  const latestDate = latestKey ? reportDateOfKey(latestKey) : '';
  const latestReport = latestKey ? days[latestKey] : undefined;
  const latestDateReports = useMemo(
    () => (latestDate ? getReportsForDate(days, latestDate) : []),
    [days, latestDate]
  );
  const latestCalc = useMemo(() => {
    if (!latestDateReports.length) return null;
    const calcs = latestDateReports.map((item) => calcReport(item.report));
    return {
      total: sum(calcs.map((c) => c.total)),
      due: sum(calcs.map((c) => c.due)),
      os: sum(calcs.map((c) => c.os)),
      liters: sum(calcs.map((c) => c.liters)),
      count: latestDateReports.length,
    };
  }, [latestDateReports]);

  const monthKey = `${calYear}-${String(calMonth + 1).padStart(2, '0')}`;
  const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
  const monthReportEntries = useMemo(
    () =>
      keys
        .filter((k) => reportDateOfKey(k).startsWith(monthKey))
        .map((k) => ({ key: k, date: reportDateOfKey(k), calc: calcReport(days[k]) })),
    [keys, monthKey, days]
  );
  const monthRows = useMemo(() => {
    const byDate = new Map<string, { total: number; liters: number; os: number }>();
    monthReportEntries.forEach((entry) => {
      const cur = byDate.get(entry.date) || { total: 0, liters: 0, os: 0 };
      cur.total += entry.calc.total;
      cur.liters += entry.calc.liters;
      cur.os += entry.calc.os;
      byDate.set(entry.date, cur);
    });
    return [...byDate.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, totals]) => ({
        key: date,
        day: Number(date.slice(8)),
        calc: totals,
      }));
  }, [monthReportEntries]);

  const hasDemoDays = useMemo(
    () => Object.values(days).some((r) => Boolean(r.demo)),
    [days]
  );

  const handleDemoToggle = () => {
    const nextDays = { ...days };
    if (hasDemoDays) {
      for (const k of Object.keys(nextDays)) {
        if (nextDays[k]?.demo) delete nextDays[k];
      }
    } else {
      const mm = String(calMonth + 1).padStart(2, '0');
      for (let d = 1; d <= daysInMonth; d++) {
        const k = `${calYear}-${mm}-${String(d).padStart(2, '0')}`;
        if (nextDays[k]) continue;
        const r = createSampleReport(station, config, k);
        const factor = 0.75 + 0.5 * Math.abs(Math.sin(d * 12.9898));
        r.demo = true;
        r.pumps = r.pumps.map((p) => ({
          ...p,
          c: Number(p.o) + (Number(p.c) - Number(p.o)) * factor,
        }));
        const due = calcReport(r).due;
        r.remit = [{ a: Math.round(due), cn: r.cashier, m: '', t: '', d: k }];
        nextDays[k] = r;
      }
    }
    onSaveDays(nextDays);
  };

  const hr = new Date().getHours();
  const greet = hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
  const latestTag = !latestReport
    ? ''
    : latestDate === today
      ? 'today'
      : new Date(`${latestDate}T00:00`).toLocaleDateString('en-US', {
          month: 'long',
          day: 'numeric',
          year: 'numeric',
        });

  const cap = config.cap || 10000;
  const monthName = new Date(calYear, calMonth, 1).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });

  // Chart geometry
  const isLiters = metric === 'liters';
  const vals = monthRows.map((r) => (isLiters ? r.calc.liters : r.calc.total));
  const maxVal = Math.max(1, ...vals);
  const step = Math.pow(10, Math.floor(Math.log10(maxVal))) / 2;
  const topVal = Math.ceil(maxVal / step) * step;
  const W = 440;
  const H = 220;
  const Lm = 46;
  const Rm = 14;
  const Tm = 12;
  const Bm = 26;
  const X = (d: number) =>
    Lm + (daysInMonth > 1 ? (d - 1) / (daysInMonth - 1) : 0) * (W - Lm - Rm);
  const Y = (v: number) => Tm + (1 - v / topVal) * (H - Tm - Bm);

  // Calendar grid cells
  const firstDow = new Date(calYear, calMonth, 1).getDay();
  const cellCount = Math.ceil((firstDow + daysInMonth) / 7) * 7;
  const cells = Array.from({ length: cellCount }, (_, i) => {
    const d = new Date(calYear, calMonth, i - firstDow + 1);
    const k = dateKey(d);
    return {
      key: k,
      dayNum: d.getDate(),
      outside: d.getMonth() !== calMonth,
      isToday: k === today,
      isSelected: k === selectedDay,
      hasReport: getReportsForDate(days, k).length > 0,
      label: d.toDateString(),
    };
  });

  const selectedLabel = new Date(`${selectedDay}T00:00`).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });

  const moveMonth = (delta: number) => {
    let m = calMonth + delta;
    let y = calYear;
    if (m > 11) {
      m = 0;
      y++;
    } else if (m < 0) {
      m = 11;
      y--;
    }
    setCalMonth(m);
    setCalYear(y);
  };

  return (
    <div className="space-y-6">
      {/* Hero Card */}
      <section className="bg-white border border-neutral-200 rounded-xl p-6">
        <div className="grid grid-cols-1 lg:grid-cols-[1.1fr_1fr] gap-6 items-center">
          <div>
            <p className="text-xs font-semibold text-[#b91c1c]">
              {station.name} · {station.code}
            </p>
            <h2 className="text-2xl font-bold text-black mt-1">{greet}</h2>
            <p className="text-sm text-neutral-500 font-mono tabular-nums mt-0.5">
              <span className="station-num-widget station-num-pop">{clock}</span>
            </p>

            {latestReport && latestCalc ? (
              <>
                <p className="text-xs text-neutral-500 mt-3 mb-4">
                  Showing{' '}
                  {latestDate === today
                    ? latestCalc.count > 1
                      ? `today's ${latestCalc.count} reports`
                      : 'the report for today'
                    : latestCalc.count > 1
                      ? `${latestCalc.count} reports for ${latestTag}`
                      : `the latest report, ${latestTag}`}
                </p>
                <div className="grid grid-cols-2 gap-3">
                  <KpiBox label="Sales" value={latestCalc.total} prefix="₱" />
                  <KpiBox label="Cash to remit" value={latestCalc.due} prefix="₱" />
                  <KpiBox
                    label={osLabel(latestCalc.os)}
                    value={Math.abs(latestCalc.os)}
                    prefix="₱"
                    danger={latestCalc.os < -0.005}
                  />
                  <KpiBox label="Liters sold" value={latestCalc.liters} decimals={0} />
                </div>
              </>
            ) : (
              <p className="text-sm text-neutral-600 mt-3 mb-4">
                No reports saved yet for <strong>{station.name}</strong>. Create today&apos;s
                report to start recording pump readings and sales.
              </p>
            )}

            {latestDate !== today && (
              <div className="mt-4">
                <button
                  type="button"
                  onClick={() => onCreateDay(today)}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] cursor-pointer whitespace-nowrap"
                >
                  <Sparkles className="hidden [[data-button-theme=rainbow]_&]:inline-block w-4 h-4 shrink-0 text-green-200" />
                  <span>Create today&apos;s report</span>
                </button>
              </div>
            )}
          </div>

          {latestReport && (
            <div
              className="text-center select-none"
              style={{ perspective: '800px' }}
              onPointerMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const x = (e.clientX - rect.left) / rect.width - 0.5;
                const y = (e.clientY - rect.top) / rect.height - 0.5;
                setTilt({ rx: -y * 18, ry: x * 28 });
              }}
              onPointerLeave={() => setTilt({ rx: 0, ry: 0 })}
            >
              <div
                className="flex justify-center gap-2 transition-transform duration-200 ease-out"
                style={{
                  transform: `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
                }}
              >
                {FUEL_PRODUCTS.map((product, idx) => (
                  <TankGauge
                    key={product}
                    name={product}
                    liters={calcStockRow(latestReport.stock?.[product], 0).e}
                    cap={cap}
                    index={idx}
                  />
                ))}
              </div>
              <p className="text-xs text-slate-500 mt-2">
                Fuel in the tanks, {latestTag}
              </p>
            </div>
          )}
        </div>
      </section>

      {/* Month Summary + Chart & Calendar Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_280px] gap-6 items-start">
        <div className="space-y-6">
          <section className="bg-white border border-neutral-200 rounded-xl p-6">
            <h2 className="text-base font-bold text-[#b91c1c] mb-3">{monthName}</h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <KpiBox
                label="Total sales"
                value={sum(monthRows.map((r) => r.calc.total))}
                prefix="₱"
              />
              <KpiBox
                label="Liters sold"
                value={sum(monthRows.map((r) => r.calc.liters))}
                decimals={0}
              />
              <KpiBox label="Reports" value={monthReportEntries.length} decimals={0} />
              <KpiBox
                label="Over / short"
                value={sum(monthRows.map((r) => r.calc.os))}
              />
            </div>
          </section>

          <section className="bg-white border border-neutral-200 rounded-xl p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h2 className="text-base font-bold text-[#b91c1c]">
                Daily {isLiters ? 'liters sold' : 'sales'}
              </h2>
              <div className="flex items-center gap-1 p-1 bg-neutral-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setMetric('sales')}
                  className={`px-3 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                    !isLiters
                      ? 'bg-[#dc2626] text-white shadow-xs'
                      : 'text-[#b91c1c] hover:bg-red-50'
                  }`}
                >
                  Sales (₱)
                </button>
                <button
                  type="button"
                  onClick={() => setMetric('liters')}
                  className={`px-3 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                    isLiters
                      ? 'bg-[#dc2626] text-white shadow-xs'
                      : 'text-[#b91c1c] hover:bg-red-50'
                  }`}
                >
                  Liters
                </button>
              </div>
            </div>

            {monthRows.length ? (
              <svg
                viewBox={`0 0 ${W} ${H}`}
                className="w-full h-auto"
                role="img"
                aria-label={`Line graph of daily ${isLiters ? 'liters sold' : 'sales'} for ${monthName}`}
              >
                {[0, 1, 2, 3, 4].map((i) => {
                  const v = (topVal * i) / 4;
                  const y = Y(v);
                  const lbl =
                    isLiters || v < 1000 ? formatNum(v, 0) : `${formatNum(v / 1000, 0)}k`;
                  return (
                    <g key={i}>
                      <line
                        x1={Lm}
                        x2={W - Rm}
                        y1={y}
                        y2={y}
                        stroke="#e5e5e5"
                        strokeWidth="1"
                      />
                      <text
                        x={Lm - 6}
                        y={y + 3}
                        textAnchor="end"
                        fontSize="10"
                        fill="#525252"
                        className="font-mono"
                      >
                        {lbl}
                      </text>
                    </g>
                  );
                })}
                {[...new Set([1, 5, 10, 15, 20, 25, daysInMonth])].map((d) => (
                  <text
                    key={d}
                    x={X(d)}
                    y={H - 8}
                    textAnchor="middle"
                    fontSize="10"
                    fill="#525252"
                    className="font-mono"
                  >
                    {d}
                  </text>
                ))}
                <polyline
                  fill="none"
                  stroke="#dc2626"
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                  points={monthRows
                    .map((r) => `${X(r.day)},${Y(isLiters ? r.calc.liters : r.calc.total)}`)
                    .join(' ')}
                />
                {monthRows.map((r) => {
                  const v = isLiters ? r.calc.liters : r.calc.total;
                  return (
                    <circle
                      key={r.key}
                      cx={X(r.day)}
                      cy={Y(v)}
                      r="4.5"
                      fill="#dc2626"
                      className="cursor-pointer"
                      onClick={() => onOpenReportDate(r.key)}
                    >
                      <title>{`${MONTHS[calMonth]} ${r.day}: ${
                        isLiters ? `${formatNum(v, 0)} L` : `₱${formatNum(v)}`
                      }`}</title>
                    </circle>
                  );
                })}
              </svg>
            ) : (
              <p className="text-sm text-neutral-500 py-4">
                No reports for {monthName} yet. Pick a date on the calendar to create
                one.
              </p>
            )}

            <div className="mt-4">
              <button
                type="button"
                data-guide="dash-demo-btn"
                onClick={handleDemoToggle}
                className={`px-3.5 py-2 text-xs font-semibold rounded-lg border cursor-pointer ${
                  hasDemoDays
                    ? 'text-[#b91c1c] bg-red-50 border-red-300 hover:bg-red-100'
                    : 'text-white bg-[#15803d] border-[#166534] hover:bg-[#166534]'
                }`}
              >
                {hasDemoDays ? 'Remove demo days' : 'Add demo days to preview'}
              </button>
            </div>
          </section>
        </div>

        {/* Calendar Card */}
        <section className="bg-white border border-neutral-200 rounded-xl p-3.5 w-full max-w-[280px] mx-auto lg:mx-0 shadow-xs">
          <p className="text-[11px] font-semibold text-neutral-500 mb-2 truncate">
            {selectedLabel}
          </p>

          <div className="flex items-center justify-between gap-1.5 mb-2.5">
            <div className="flex items-center gap-1 min-w-0">
              <select
                aria-label="Month"
                value={calMonth}
                onChange={(e) => setCalMonth(Number(e.target.value))}
                className="px-1.5 py-1 text-xs font-semibold bg-white border border-neutral-300 rounded-md focus-visible:outline-2 focus-visible:outline-[#dc2626]"
              >
                {MONTHS.map((m, idx) => (
                  <option key={m} value={idx}>
                    {m.slice(0, 3)}
                  </option>
                ))}
              </select>
              <select
                aria-label="Year"
                value={calYear}
                onChange={(e) => setCalYear(Number(e.target.value))}
                className="px-1.5 py-1 text-xs font-semibold bg-white border border-neutral-300 rounded-md font-mono focus-visible:outline-2 focus-visible:outline-[#dc2626]"
              >
                {Array.from({ length: 8 }, (_, idx) => 2022 + idx).map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                aria-label="Previous month"
                onClick={() => moveMonth(-1)}
                className="p-1 rounded-md border border-red-200 text-[#b91c1c] hover:bg-red-50 cursor-pointer"
              >
                <ChevronUp className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label="Next month"
                onClick={() => moveMonth(1)}
                className="p-1 rounded-md border border-red-200 text-[#b91c1c] hover:bg-red-50 cursor-pointer"
              >
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-0.5 text-center">
            {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((d) => (
              <div key={d} className="text-[10px] font-semibold text-neutral-400 py-0.5">
                {d}
              </div>
            ))}
            {cells.map((c) => (
              <button
                key={c.key}
                type="button"
                aria-label={`${c.label}${c.hasReport ? ', has report' : ''}`}
                onClick={() => {
                  setSelectedDay(c.key);
                  setCalYear(Number(c.key.slice(0, 4)));
                  setCalMonth(Number(c.key.slice(5, 7)) - 1);
                  const found = getReportsForDate(days, c.key);
                  if (found.length) {
                    onOpenReportDate(found[found.length - 1].key);
                  }
                }}
                className={`relative w-7 h-7 mx-auto rounded-full text-[11px] font-mono flex items-center justify-center cursor-pointer transition-colors ${
                  c.outside ? 'opacity-35' : ''
                } ${
                  c.isToday
                    ? 'bg-[#dc2626] text-white font-bold'
                    : c.isSelected
                      ? 'bg-red-50 text-[#b91c1c] font-bold ring-1 ring-[#dc2626]'
                      : 'text-black hover:bg-red-50'
                }`}
              >
                <span className="station-num-widget station-num-pop leading-none">{c.dayNum}</span>
                {c.hasReport && (
                  <span
                    className={`absolute bottom-0.5 w-1 h-1 rounded-full ${
                      c.isToday
                        ? 'bg-white'
                        : 'bg-[#dc2626] [[data-button-theme=rainbow]_&]:bg-red-400'
                    }`}
                  />
                )}
              </button>
            ))}
          </div>

          {getReportsForDate(days, selectedDay).length === 0 && (
            <div className="mt-2.5 pt-2.5 border-t border-neutral-100 flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-neutral-500 truncate">
                No report
              </span>
              <button
                type="button"
                onClick={() => onCreateDay(selectedDay)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-[#15803d] rounded-md hover:bg-[#166534] cursor-pointer whitespace-nowrap shrink-0"
              >
                <Sparkles className="hidden [[data-button-theme=rainbow]_&]:inline-block w-3 h-3 shrink-0 text-green-200" />
                <span>Create report</span>
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function KpiBox({
  label,
  value,
  prefix = '',
  decimals = 2,
  danger = false,
}: {
  label: string;
  value: number;
  prefix?: string;
  decimals?: number;
  danger?: boolean;
}) {
  return (
    <div className="station-kpi-widget min-w-0 rounded-lg border border-neutral-200 bg-neutral-50/70 p-3">
      <div className="text-xs text-neutral-500 truncate">{label}</div>
      <div
        className={`text-base font-bold font-mono tabular-nums mt-0.5 ${
          danger ? 'text-[#b91c1c]' : 'text-black'
        }`}
      >
        <AnimatedNumber value={value} decimals={decimals} prefix={prefix} autoFit />
      </div>
    </div>
  );
}

function TankGauge({
  name,
  liters,
  cap,
  index,
}: {
  name: FuelProduct;
  liters: number;
  cap: number;
  index: number;
}) {
  const ratio = Math.max(0, Math.min(1, liters / cap));
  const ly = (182 - 152 * ratio).toFixed(1);
  const pathBody = 'M20 30V170A40 12 0 0 0 100 170V30Z';
  const wavePath = (x0: number, sg: number) => {
    let d = `M${x0} ${ly}q15 ${-8 * sg} 30 0`;
    for (let k = 0; k < 8; k++) d += 't30 0';
    return `${d}V220H${x0}Z`;
  };

  return (
    <div className="w-1/3 max-w-[120px] station-kpi-widget rounded-xl p-1.5">
      <svg
        viewBox="0 0 120 200"
        className="w-full h-auto drop-shadow-sm"
        role="img"
        aria-label={`${name} tank ${Math.round(ratio * 100)} percent full`}
      >
        <defs>
          <linearGradient id={`st_s_${index}`} x1="0" x2="1">
            <stop offset="0" stopColor="#d4d4d4" />
            <stop offset=".35" stopColor="#ffffff" />
            <stop offset="1" stopColor="#a3a3a3" />
          </linearGradient>
          <linearGradient id={`st_l_${index}`} x1="0" x2="1">
            <stop offset="0" stopColor="#7f1d1d" />
            <stop offset=".5" stopColor="#dc2626" />
            <stop offset="1" stopColor="#7f1d1d" />
          </linearGradient>
          <clipPath id={`st_c_${index}`}>
            <path d={pathBody} />
          </clipPath>
        </defs>
        <path d={pathBody} fill={`url(#st_s_${index})`} stroke="#a3a3a3" />
        <g clipPath={`url(#st_c_${index})`}>
          <path className="station-tank-liquid" d={wavePath(0, 1)} fill={`url(#st_l_${index})`} />
          <path className="station-tank-liquid" d={wavePath(-30, -1)} fill="#ffffff" opacity=".16" />
        </g>
        <rect x="29" y="38" width="7" height="120" rx="3.5" fill="#ffffff" opacity=".4" />
        <ellipse cx="60" cy="30" rx="40" ry="12" fill="#f5f5f5" stroke="#a3a3a3" />
        <ellipse cx="60" cy="30" rx="30" ry="8" fill="none" stroke="#a3a3a3" />
      </svg>
      <div className="text-xs font-bold text-black mt-1">{name}</div>
      <div className="text-[11px] text-neutral-500 font-mono tabular-nums">
        <AnimatedNumber value={liters} decimals={0} suffix=" L" /> ·{' '}
        <AnimatedNumber value={Math.round(ratio * 100)} decimals={0} suffix="%" />
      </div>
    </div>
  );
}

function formatClock() {
  return new Date().toLocaleString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  });
}
