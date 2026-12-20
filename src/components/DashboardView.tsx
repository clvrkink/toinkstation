import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Banknote,
  Droplets,
  Fuel,
  Radio,
  TrendingUp,
} from 'lucide-react';
import {
  allFeedDates,
  calcReport,
  calcStockRow,
  dateKey,
  formatAgo,
  formatDateShort,
  formatNum,
  getReportsForDate,
  osLabel,
  sum,
  todayKey,
} from '../lib/toinkEngine';
import { FUEL_PRODUCTS, FuelProduct, Station, StationFeed } from '../types/toink';
import { AutoFitNumber } from './AutoFitNumber';

const PUMP_DISPLAY_ORDER: FuelProduct[] = ['Diesel', 'Super', 'Unleaded'];

interface DashboardViewProps {
  stations: Station[];
  feeds: Record<string, StationFeed>;
  selectedDate: string;
  onSelectDate: (date: string) => void;
  onOpenReport: (stationId: string, date: string) => void;
  onGoCreateStation: () => void;
  onLoadDemo: () => void;
  statusMessage: string;
  filterConnectedOnly: boolean;
  onChangeFilterConnectedOnly: (val: boolean) => void;
}

export function DashboardView({
  stations,
  feeds,
  selectedDate,
  onSelectDate,
  onOpenReport,
  onGoCreateStation,
  onLoadDemo,
  statusMessage,
  filterConnectedOnly,
  onChangeFilterConnectedOnly,
}: DashboardViewProps) {
  const allDates = useMemo(() => allFeedDates(stations, feeds), [stations, feeds]);
  const today = todayKey();
  const latestAvailable = allDates[allDates.length - 1] || today;
  const activeDate =
    selectedDate || (allDates.includes(today) ? today : latestAvailable);

  const stationRows = useMemo(() => {
    const list = Array.isArray(stations) ? stations : [];
    const safeFeeds = feeds || {};
    return list.map((s) => {
      const fd = safeFeeds[s.code];
      const dayList = getReportsForDate(fd?.days, activeDate);
      const report = dayList.length ? dayList[dayList.length - 1].report : undefined;
      const calcs = dayList.map((item) => calcReport(item.report));
      const calc = calcs.length
        ? {
            total: sum(calcs.map((c) => c.total)),
            liters: sum(calcs.map((c) => c.liters)),
            due: sum(calcs.map((c) => c.due)),
            rem: sum(calcs.map((c) => c.rem)),
            os: sum(calcs.map((c) => c.os)),
          }
        : null;
      return {
        station: s,
        feed: fd,
        report,
        reportCount: dayList.length,
        calc,
      };
    });
  }, [stations, feeds, activeDate]);

  const reportedRows = useMemo(
    () => stationRows.filter((row) => row.report && row.calc),
    [stationRows]
  );

  const [activeKpiMenu, setActiveKpiMenu] = useState<'sales' | 'liters' | 'today' | 'price'>('sales');
  const [clickingStationId, setClickingStationId] = useState<string | null>(null);
  const clickTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (clickTimerRef.current !== null) {
        window.clearTimeout(clickTimerRef.current);
      }
    };
  }, []);

  const handleKpiMenuClick = (key: 'sales' | 'liters' | 'today' | 'price') => {
    setActiveKpiMenu(key);
    if (key === 'today') {
      onSelectDate(today);
      document.getElementById('dashboard-stations')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else if (key === 'sales') {
      document.getElementById('dashboard-sales-chart')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      document.getElementById('dashboard-stations')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleCardClick = (stationId: string) => {
    if (clickingStationId) return;
    setClickingStationId(stationId);
    clickTimerRef.current = window.setTimeout(() => {
      setClickingStationId(null);
      onOpenReport(stationId, activeDate);
    }, 240);
  };

  const connectedStations = useMemo(
    () =>
      stationRows.filter(
        (r) =>
          Boolean(r.feed && (r.feed.live || Object.keys(r.feed.days || {}).length > 0))
      ),
    [stationRows]
  );

  const displayedRows = useMemo(() => {
    if (!filterConnectedOnly) return stationRows;
    return connectedStations.length > 0 ? connectedStations : stationRows;
  }, [filterConnectedOnly, connectedStations, stationRows]);

  const totals = useMemo(() => {
    return {
      total: sum(reportedRows.map((x) => x.calc!.total)),
      liters: sum(reportedRows.map((x) => x.calc!.liters)),
      due: sum(reportedRows.map((x) => x.calc!.due)),
      rem: sum(reportedRows.map((x) => x.calc!.rem)),
      os: sum(reportedRows.map((x) => x.calc!.os)),
    };
  }, [reportedRows]);

  const litersByProduct = useMemo(() => {
    const map: Record<FuelProduct, number> = { Diesel: 0, Unleaded: 0, Super: 0 };
    for (const s of stations) {
      const fd = feeds[s.code];
      const dayList = getReportsForDate(fd?.days, activeDate);
      for (const item of dayList) {
        const c = calcReport(item.report);
        for (const p of FUEL_PRODUCTS) {
          map[p] += c.byP[p].l;
        }
      }
    }
    return map;
  }, [stations, feeds, activeDate]);

  const soldTodaySummary = useMemo(() => {
    const reports = stations.flatMap((s) => getReportsForDate(feeds[s.code]?.days, today));
    const calcs = reports.map((item) => calcReport(item.report));
    return {
      count: reports.length,
      sales: sum(calcs.map((c) => c.total)),
      liters: sum(calcs.map((c) => c.liters)),
    };
  }, [stations, feeds, today]);

  const gasPrices = useMemo(() => {
    const priceMap: Record<FuelProduct, number> = { Diesel: 0, Unleaded: 0, Super: 0 };
    for (const s of stations) {
      const fd = feeds[s.code];
      const feedPrices = Array.isArray(fd?.prices) ? fd.prices : [];
      if (feedPrices.length > 0) {
        const latest = feedPrices[feedPrices.length - 1];
        for (const p of FUEL_PRODUCTS) {
          const val = Number(latest?.[p]);
          if (Number.isFinite(val) && val > 0 && priceMap[p] === 0) {
            priceMap[p] = val;
          }
        }
      }
    }
    for (const row of reportedRows) {
      for (const pump of row.report?.pumps || []) {
        const val = Number(pump?.pr);
        if (Number.isFinite(val) && val > 0) {
          priceMap[pump.p] = val;
        }
      }
    }
    return priceMap;
  }, [stations, feeds, reportedRows]);

  const chartDays = useMemo(() => {
    const days: { date: string; value: number }[] = [];
    const base = new Date(`${activeDate}T00:00`);
    for (let i = 13; i >= 0; i--) {
      const d = new Date(base);
      d.setDate(d.getDate() - i);
      const k = dateKey(d);
      const v = sum(
        stations.flatMap((s) =>
          getReportsForDate(feeds[s.code]?.days, k).map((item) => calcReport(item.report).total)
        )
      );
      days.push({ date: k, value: v });
    }
    return days;
  }, [activeDate, stations, feeds]);

  if (!stations.length) {
    return (
      <section className="neumorphism-card rounded-2xl p-8 max-w-2xl">
        <h2 className="text-xl font-bold text-[#b91c1c] dark:text-red-400 mb-2">Welcome, Toink Admin</h2>
        <p className="text-neutral-600 dark:text-zinc-300 text-[15px] leading-relaxed mb-6">
          No stations are configured yet. Create your first station in Stations, or load
          5 demo stations with 14 days of reports to preview daily totals, underground
          stock levels, and shift reports.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onGoCreateStation}
            className="px-4 py-2.5 rounded-lg bg-[#15803d] text-white text-sm font-semibold hover:bg-[#166534] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#15803d]"
          >
            Create a station
          </button>
          <button
            type="button"
            onClick={onLoadDemo}
            className="px-4 py-2.5 rounded-lg bg-[#dc2626] text-white text-sm font-semibold hover:bg-[#b91c1c] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#dc2626]"
          >
            Load demo stations
          </button>
        </div>
      </section>
    );
  }

  const maxSales = Math.max(1, ...chartDays.map((d) => d.value));
  const chartWidth = 640;
  const chartHeight = 160;
  const barSlot = chartWidth / chartDays.length;

  return (
    <div className="space-y-6">
      {statusMessage && (
        <div
          role="status"
          className="px-4 py-2.5 bg-red-50 dark:bg-zinc-900 border border-red-200 dark:border-red-500/40 text-[#b91c1c] dark:text-white rounded-xl text-sm font-medium"
        >
          {statusMessage}
        </div>
      )}

      {/* 4 KPI Menu Bar (Web View) / Individual Modern Cards (Mobile & Small Screen) */}
      <div
        role="navigation"
        aria-label="Dashboard metrics menu"
        className="no-print grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 lg:gap-0 lg:rounded-2xl lg:neu-outer lg:overflow-hidden lg:divide-x lg:divide-neutral-300/60"
      >
        {/* Item 1: Sales */}
        <button
          type="button"
          aria-pressed={activeKpiMenu === 'sales'}
          onClick={() => handleKpiMenuClick('sales')}
          className={`kpi-menu-item group text-left neu-outer rounded-2xl overflow-hidden hover:-translate-y-0.5 lg:hover:translate-y-0 lg:rounded-none lg:border-0 lg:shadow-none transition-all duration-200 flex flex-col cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#dc2626] ${
            activeKpiMenu === 'sales'
              ? 'lg:neu-inner-sm'
              : 'lg:bg-transparent lg:hover:bg-white/35'
          }`}
        >
          <span
            className={`block h-1 w-full bg-[#dc2626] transition-colors ${
              activeKpiMenu === 'sales'
                ? 'lg:bg-[#dc2626]'
                : 'lg:bg-transparent lg:group-hover:bg-red-300'
            }`}
          />
          <span className="p-5 lg:px-4 lg:py-4 flex-1 flex flex-col justify-between gap-3 w-full min-w-0">
            <span className="flex items-start justify-between gap-2.5 w-full min-w-0">
              <span className="min-w-0 flex-1">
                <span
                  className={`block text-[11px] font-bold uppercase tracking-[0.14em] transition-colors ${
                    activeKpiMenu === 'sales'
                      ? 'text-neutral-600 lg:text-[#b91c1c]'
                      : 'text-neutral-600'
                  }`}
                >
                  Sales
                </span>
                <span className="block mt-1.5 text-2xl lg:text-xl xl:text-2xl font-extrabold font-mono tabular-nums text-black leading-tight">
                  <AutoFitNumber>{`₱${formatNum(totals.total)}`}</AutoFitNumber>
                </span>
              </span>
              <span className="neu-inner-sm w-10 h-10 lg:w-9 lg:h-9 rounded-xl text-[#b91c1c] flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105">
                <Banknote className="w-5 h-5 lg:w-4 lg:h-4" />
              </span>
            </span>
            <span className="block text-xs text-neutral-600 truncate">
              {reportedRows.length} of {stationRows.length} stations · {formatDateShort(activeDate)}
            </span>
          </span>
        </button>

        {/* Item 2: Liters */}
        <button
          type="button"
          aria-pressed={activeKpiMenu === 'liters'}
          onClick={() => handleKpiMenuClick('liters')}
          className={`kpi-menu-item group text-left neu-outer rounded-2xl overflow-hidden hover:-translate-y-0.5 lg:hover:translate-y-0 lg:rounded-none lg:border-0 lg:shadow-none transition-all duration-200 flex flex-col cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#dc2626] ${
            activeKpiMenu === 'liters'
              ? 'lg:neu-inner-sm'
              : 'lg:bg-transparent lg:hover:bg-white/35'
          }`}
        >
          <span
            className={`block h-1 w-full bg-neutral-900 transition-colors ${
              activeKpiMenu === 'liters'
                ? 'lg:bg-[#dc2626]'
                : 'lg:bg-transparent lg:group-hover:bg-red-300'
            }`}
          />
          <span className="p-5 lg:px-4 lg:py-4 flex-1 flex flex-col justify-between gap-3 w-full min-w-0">
            <span className="flex items-start justify-between gap-2.5 w-full min-w-0">
              <span className="min-w-0 flex-1">
                <span
                  className={`block text-[11px] font-bold uppercase tracking-[0.14em] transition-colors ${
                    activeKpiMenu === 'liters'
                      ? 'text-neutral-600 lg:text-[#b91c1c]'
                      : 'text-neutral-600'
                  }`}
                >
                  Liters
                </span>
                <span className="block mt-1.5 text-2xl lg:text-xl xl:text-2xl font-extrabold font-mono tabular-nums text-black leading-tight">
                  <AutoFitNumber>
                    {formatNum(totals.liters, 2)}{' '}
                    <span className="text-[0.65em] font-bold text-neutral-600">L</span>
                  </AutoFitNumber>
                </span>
              </span>
              <span className="neu-outer-sm w-10 h-10 lg:w-9 lg:h-9 rounded-xl bg-neutral-900! text-white flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105">
                <Droplets className="w-5 h-5 lg:w-4 lg:h-4" />
              </span>
            </span>
            <span className="block text-xs text-neutral-600 truncate">
              D {formatNum(litersByProduct.Diesel, 0)} · U {formatNum(litersByProduct.Unleaded, 0)} · S {formatNum(litersByProduct.Super, 0)}
            </span>
          </span>
        </button>

        {/* Item 3: Sold Today */}
        <button
          type="button"
          aria-pressed={activeKpiMenu === 'today'}
          onClick={() => handleKpiMenuClick('today')}
          className={`kpi-menu-item group text-left neu-outer rounded-2xl overflow-hidden hover:-translate-y-0.5 lg:hover:translate-y-0 lg:rounded-none lg:border-0 lg:shadow-none transition-all duration-200 flex flex-col cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#dc2626] ${
            activeKpiMenu === 'today'
              ? 'lg:neu-inner-sm'
              : 'lg:bg-transparent lg:hover:bg-white/35'
          }`}
        >
          <span
            className={`block h-1 w-full bg-[#dc2626] transition-colors ${
              activeKpiMenu === 'today'
                ? 'lg:bg-[#dc2626]'
                : 'lg:bg-transparent lg:group-hover:bg-red-300'
            }`}
          />
          <span className="p-5 lg:px-4 lg:py-4 flex-1 flex flex-col justify-between gap-3 w-full min-w-0">
            <span className="flex items-start justify-between gap-2.5 w-full min-w-0">
              <span className="min-w-0 flex-1">
                <span
                  className={`block text-[11px] font-bold uppercase tracking-[0.14em] transition-colors ${
                    activeKpiMenu === 'today'
                      ? 'text-neutral-600 lg:text-[#b91c1c]'
                      : 'text-neutral-600'
                  }`}
                >
                  Sold Today
                </span>
                <span className="block mt-1.5 text-2xl lg:text-xl xl:text-2xl font-extrabold font-mono tabular-nums text-[#b91c1c] leading-tight">
                  <AutoFitNumber>{`₱${formatNum(soldTodaySummary.sales)}`}</AutoFitNumber>
                </span>
              </span>
              <span className="neu-inner-sm w-10 h-10 lg:w-9 lg:h-9 rounded-xl text-[#b91c1c] flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105">
                <TrendingUp className="w-5 h-5 lg:w-4 lg:h-4" />
              </span>
            </span>
            <span className="block text-xs text-neutral-600 truncate">
              {soldTodaySummary.count > 0
                ? `${formatNum(soldTodaySummary.liters, 0)} L · ${soldTodaySummary.count} report${soldTodaySummary.count === 1 ? '' : 's'} today`
                : `No report yet (${formatDateShort(today)})`}
            </span>
          </span>
        </button>

        {/* Item 4: Gas Price */}
        <button
          type="button"
          aria-pressed={activeKpiMenu === 'price'}
          onClick={() => handleKpiMenuClick('price')}
          className={`kpi-menu-item group text-left neu-outer rounded-2xl overflow-hidden hover:-translate-y-0.5 lg:hover:translate-y-0 lg:rounded-none lg:border-0 lg:shadow-none transition-all duration-200 flex flex-col cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#dc2626] ${
            activeKpiMenu === 'price'
              ? 'lg:neu-inner-sm'
              : 'lg:bg-transparent lg:hover:bg-white/35'
          }`}
        >
          <span
            className={`block h-1 w-full bg-neutral-900 transition-colors ${
              activeKpiMenu === 'price'
                ? 'lg:bg-[#dc2626]'
                : 'lg:bg-transparent lg:group-hover:bg-red-300'
            }`}
          />
          <span className="p-5 lg:px-4 lg:py-4 flex-1 flex flex-col justify-between gap-2.5 w-full min-w-0">
            <span className="flex items-start justify-between gap-2 w-full">
              <span
                className={`block text-[11px] font-bold uppercase tracking-[0.14em] transition-colors ${
                  activeKpiMenu === 'price'
                    ? 'text-neutral-600 lg:text-[#b91c1c]'
                    : 'text-neutral-600'
                }`}
              >
                Gas Price
              </span>
              <span className="neu-outer-sm w-9 h-9 rounded-xl bg-neutral-900! text-white flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105">
                <Fuel className="w-4 h-4" />
              </span>
            </span>
            {FUEL_PRODUCTS.some((p) => gasPrices[p] > 0) ? (
              <span className="grid grid-cols-3 lg:grid-cols-1 xl:grid-cols-3 gap-2 lg:gap-1.5 xl:gap-1.5 pt-0.5 w-full">
                {PUMP_DISPLAY_ORDER.map((product) => (
                  <span
                    key={product}
                    className="neu-inner-sm min-w-0 rounded-xl px-2 py-1.5 lg:px-2 lg:py-1 xl:px-1.5 xl:py-1.5 flex flex-col lg:flex-row xl:flex-col items-center justify-between text-center gap-1"
                  >
                    <span className="text-[10px] font-bold uppercase tracking-wide text-neutral-600 shrink-0">
                      {product === 'Unleaded' ? 'Unl' : product}
                    </span>
                    <span className="mt-0.5 lg:mt-0 xl:mt-0.5 text-xs font-extrabold font-mono tabular-nums text-black min-w-0 w-full">
                      <AutoFitNumber minScale={0.55} className="text-center lg:text-right xl:text-center">
                        {gasPrices[product] > 0 ? `₱${formatNum(gasPrices[product], 2)}` : '—'}
                      </AutoFitNumber>
                    </span>
                  </span>
                ))}
              </span>
            ) : (
              <span className="block text-sm font-bold text-neutral-600">
                No prices set
              </span>
            )}
          </span>
        </button>
      </div>

      {/* 14-Day Sales Bar Chart */}
      <section id="dashboard-sales-chart" className="neumorphism-card rounded-2xl p-6 scroll-mt-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
          <h2 className="text-base font-bold text-[#b91c1c] dark:text-red-400">
            Total sales, last 14 days
          </h2>
          <p className="text-xs text-neutral-500 dark:text-zinc-400">Select a bar to inspect that date</p>
        </div>

        <div className="w-full overflow-x-auto">
          <svg
            viewBox={`0 0 ${chartWidth} ${chartHeight + 26}`}
            className="admin-sales-chart w-full min-w-[460px] h-auto"
            role="img"
            aria-label="Total sales of all stations, last 14 days"
          >
            <line
              x1="0"
              y1={chartHeight}
              x2={chartWidth}
              y2={chartHeight}
              stroke="#e2e8f0"
              strokeWidth="1"
            />
            {chartDays.map((day, i) => {
              const barHeight = Math.max((day.value / maxSales) * (chartHeight - 14), 2);
              const isActive = day.date === activeDate;
              const x = i * barSlot + 6;
              const width = barSlot - 12;
              const y = chartHeight - barHeight;

              return (
                <g
                  key={day.date}
                  onClick={() => onSelectDate(day.date)}
                  className="cursor-pointer group"
                >
                  <title>{`${formatDateShort(day.date)}: ₱${formatNum(day.value)}`}</title>
                  <rect
                    x={x}
                    y={y}
                    width={width}
                    height={barHeight}
                    rx="4"
                    fill={isActive ? '#dc2626' : '#d4d4d8'}
                    className="transition-opacity group-hover:opacity-85"
                  />
                  <text
                    x={i * barSlot + barSlot / 2}
                    y={chartHeight + 18}
                    textAnchor="middle"
                    fontSize="11"
                    fontWeight={isActive ? '700' : '500'}
                    fill={isActive ? '#b91c1c' : '#52525b'}
                    className="font-mono"
                  >
                    {Number(day.date.slice(8))}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </section>

      {/* Station Cards Grid */}
      <section id="dashboard-stations" aria-label="Stations summary" className="bg-transparent scroll-mt-6">
        <div className="space-y-4">
          {/* Cards Grid */}
          {displayedRows.length === 0 ? (
            <div className="neumorphism-card rounded-2xl p-8 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-red-50 dark:bg-red-950/60 text-[#dc2626] dark:text-red-400 flex items-center justify-center mx-auto">
                <Radio className="w-6 h-6" />
              </div>
              <h4 className="text-base font-bold text-neutral-900 dark:text-white">
                No Connected Stations Yet
              </h4>
              <p className="text-xs text-neutral-600 dark:text-zinc-400 max-w-md mx-auto leading-relaxed">
                Log into <strong>Toink Station</strong> using any station code to start live sync,
                or switch to &quot;All stations&quot; to view every station configured in the system.
              </p>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => onChangeFilterConnectedOnly(false)}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#dc2626] rounded-lg hover:bg-[#b91c1c] cursor-pointer"
                >
                  View all {stationRows.length} stations
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {displayedRows.map(({ station, feed, report, reportCount, calc }) => {
                const cap = feed?.cap || 10000;
                const isConnected = Boolean(feed && (feed.live || Object.keys(feed.days || {}).length > 0));
                const stationReportCount = Object.keys(feed?.days || {}).length;
                const isClicking = clickingStationId === station.id;
                return (
                  <div
                    key={station.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => handleCardClick(station.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleCardClick(station.id);
                      }
                    }}
                    className={`station-card-btn group relative overflow-hidden text-left rounded-2xl hover:-translate-y-1 active:scale-[0.985] transition-all duration-200 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#dc2626] flex flex-col justify-between min-h-[390px] ${
                      isClicking ? 'station-card-clicking ring-2 ring-[#dc2626]' : ''
                    }`}
                  >
                    <div>
                      {/* Modern Card Top Banner */}
                      <div className="relative px-5 py-3.5 bg-gradient-to-r from-zinc-950 via-[#2a0a0a] to-[#7f1d1d] flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-9 h-9 rounded-xl bg-white/12 border border-white/25 text-white flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105">
                            <Fuel className="w-4 h-4" />
                          </div>
                          <span className="font-mono text-xs font-bold tracking-[0.12em] text-white/95 uppercase truncate">
                            {station.code}
                          </span>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-full shrink-0 ${
                            isConnected && report
                              ? 'bg-[#15803d] text-white'
                              : isConnected
                                ? 'bg-[#dc2626] text-white'
                                : 'bg-white/15 text-white/90'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full bg-white ${
                              isConnected ? 'animate-pulse' : 'opacity-60'
                            }`}
                          />
                          {isConnected
                            ? report
                              ? reportCount > 1
                                ? `Reported (${reportCount})`
                                : 'Reported'
                              : 'Live Synced'
                            : 'Standby'}
                        </span>
                      </div>

                      {/* Card Body */}
                      <div className="p-5 pb-3">
                        {/* Station Name & Meta */}
                        <div className="mb-3">
                          <h3 className="text-base font-extrabold text-black truncate group-hover:text-[#b91c1c] transition-colors">
                            {station.name}
                          </h3>
                          <div className="flex items-center justify-between gap-2 mt-1 text-[11px] text-neutral-600">
                            <span className="truncate font-medium">
                              {station.mgr || station.user || 'No manager'}
                            </span>
                            <span className="shrink-0">
                              {feed ? formatAgo(feed.updated) : 'never'}
                            </span>
                          </div>
                        </div>

                        {report && calc ? (
                          <>
                            {/* Recessed Inner 3D 2x2 Metric Tiles */}
                            <div className="grid grid-cols-2 gap-3 mb-4">
                              <div className="min-w-0 rounded-xl bg-red-50/70 border border-red-200/70 p-3">
                                <div className="text-[10px] font-bold uppercase tracking-wider text-neutral-600 truncate">
                                  Total sales
                                </div>
                                <div className="mt-1 text-sm font-extrabold font-mono text-[#b91c1c] tabular-nums">
                                  <AutoFitNumber>{`₱${formatNum(calc.total)}`}</AutoFitNumber>
                                </div>
                              </div>

                              <div className="neu-inner-sm min-w-0 rounded-xl p-3">
                                <div className="text-[10px] font-bold uppercase tracking-wider text-neutral-600 truncate">
                                  Liters sold
                                </div>
                                <div className="mt-1 text-sm font-extrabold font-mono text-black tabular-nums">
                                  <AutoFitNumber>{`${formatNum(calc.liters, 0)} L`}</AutoFitNumber>
                                </div>
                              </div>

                              <div className="neu-inner-sm min-w-0 rounded-xl p-3">
                                <div className="text-[10px] font-bold uppercase tracking-wider text-neutral-600 truncate">
                                  Cash to remit
                                </div>
                                <div className="mt-1 text-sm font-extrabold font-mono text-black tabular-nums">
                                  <AutoFitNumber>{`₱${formatNum(calc.due)}`}</AutoFitNumber>
                                </div>
                              </div>

                              <div className="neu-inner-sm min-w-0 rounded-xl p-3">
                                <div className="text-[10px] font-bold uppercase tracking-wider text-neutral-600 truncate">
                                  {osLabel(calc.os)}
                                </div>
                                <div
                                  className={`mt-1 text-sm font-extrabold font-mono tabular-nums ${
                                    calc.os < -0.005
                                      ? 'text-[#dc2626]'
                                      : 'text-black'
                                  }`}
                                >
                                  <AutoFitNumber>{`₱${formatNum(Math.abs(calc.os))}`}</AutoFitNumber>
                                </div>
                              </div>
                            </div>

                            {/* Underground Fuel Tanks Gauge */}
                            <div className="space-y-2.5 pt-3 border-t border-neutral-300/60">
                              <div className="flex items-center justify-between">
                                <span className="text-[10px] font-bold text-neutral-600 uppercase tracking-wider">
                                  Fuel Tanks ({formatDateShort(activeDate)})
                                </span>
                                <span className="font-mono text-[10px] text-neutral-500">
                                  {stationReportCount > 0
                                    ? `~${(stationReportCount * 3.2 + 12).toFixed(0)} KB`
                                    : '0 KB'}
                                </span>
                              </div>
                              {FUEL_PRODUCTS.map((product) => {
                                const ending = calcStockRow(report.stock?.[product], 0).e;
                                const ratio = Math.max(0, Math.min(1, ending / cap));
                                const isLow = ratio < 0.2;
                                const barColor =
                                  product === 'Diesel'
                                    ? 'bg-neutral-900'
                                    : product === 'Unleaded'
                                      ? 'bg-[#dc2626]'
                                      : 'bg-neutral-500';
                                return (
                                  <div key={product} className="space-y-1">
                                    <div className="flex justify-between text-xs">
                                      <span className="font-semibold text-neutral-900">
                                        {product}
                                      </span>
                                      <span
                                        className={`font-mono tabular-nums text-[11px] flex items-center gap-1 ${
                                          isLow
                                            ? 'text-[#dc2626] font-bold'
                                            : 'text-neutral-600'
                                        }`}
                                      >
                                        {formatNum(ending, 0)} L · {Math.round(ratio * 100)}%
                                        {isLow && (
                                          <AlertTriangle className="w-3 h-3 text-[#dc2626]" />
                                        )}
                                      </span>
                                    </div>
                                    <div className="neu-inner-sm h-2.5 rounded-full overflow-hidden p-[1px]">
                                      <div
                                        className={`h-full rounded-full transition-all duration-300 ${
                                          isLow ? 'bg-[#dc2626]' : barColor
                                        }`}
                                        style={{ width: `${ratio * 100}%` }}
                                      />
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </>
                        ) : (
                          <div className="neu-inner-sm p-4 rounded-xl text-xs text-neutral-700 leading-relaxed my-2 space-y-2">
                            <div className="text-neutral-900 font-bold">
                              No shift report for {formatDateShort(activeDate)}
                            </div>
                            <p className="text-[11px] text-neutral-600 leading-normal">
                              {feed
                                ? `Live sync is active with ${stationReportCount} recorded ${stationReportCount === 1 ? 'report' : 'reports'}. Click this card to open reports and shifts.`
                                : `Station is awaiting its initial connection. Log in to Toink Station with code ${station.code}.`}
                            </p>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Modern Card Footer CTA */}
                    <div className="px-5 py-3.5 border-t border-white/60 flex items-center justify-between text-xs font-bold text-[#b91c1c] group-hover:text-[#dc2626] transition-colors">
                      <span>{isClicking ? 'Opening Report...' : 'Open Station Report'}</span>
                      <span className="neu-outer-sm w-8 h-8 rounded-full flex items-center justify-center transition-all duration-200 group-hover:bg-[#dc2626] group-hover:text-white">
                        <ArrowUpRight className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
