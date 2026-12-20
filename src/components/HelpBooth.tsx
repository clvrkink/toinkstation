import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Compass,
  HelpCircle,
  MessageSquare,
  Play,
  Send,
  Sparkles,
  X,
} from 'lucide-react';

export interface GuideStep {
  id: string;
  title: string;
  message: string;
  selector: string;
  nav?: {
    tab?: string;
    createSub?: string;
    settingsSub?: string;
  };
}

export interface GuideTour {
  id: string;
  title: string;
  badge: string;
  steps: GuideStep[];
}

export interface StationGuideContext {
  stationName: string;
  hasCashiers: boolean;
  cashierCount: number;
  hasActiveReport: boolean;
  activeHasCashier: boolean;
  activeCashierName: string;
  todayReportCount: number;
  customerCount: number;
  currentTab: string;
  currentCreateSub: string;
}

export interface AdminGuideContext {
  stationCount: number;
  hasFeeds: boolean;
  currentTab: string;
}

interface ChatMessage {
  id: string;
  sender: 'booth' | 'user';
  text: string;
  tourId?: string;
  tourLabel?: string;
}

interface HelpBoothProps {
  mode: 'station' | 'admin';
  stationContext?: StationGuideContext;
  adminContext?: AdminGuideContext;
  onNavigate: (target: { tab?: string; createSub?: string; settingsSub?: string }) => void;
}

function findVisibleTarget(selector: string): HTMLElement | null {
  if (!selector) return null;
  const nodes = Array.from(document.querySelectorAll(selector)) as HTMLElement[];
  for (const el of nodes) {
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      return el;
    }
  }
  return null;
}

function buildStationTours(ctx?: StationGuideContext): Record<string, GuideTour> {
  const needsCashierFirst = !ctx?.hasCashiers;
  const needCreateToday = !ctx?.hasActiveReport;

  const createSteps: GuideStep[] = [];
  if (needsCashierFirst) {
    createSteps.push(
      {
        id: 'go-settings-cashier',
        title: 'Step 1: Add a Cashier in Settings',
        message:
          'No cashier is saved yet. Click Settings, add your cashier name, and then return to Create Report.',
        selector: '[data-guide="nav-set"]',
        nav: { tab: 'set', settingsSub: 'cashiers' },
      },
      {
        id: 'add-cashier-input',
        title: 'Type Cashier Name & Add',
        message:
          'Type the cashier name here and click Add so it appears in your shift dropdowns.',
        selector: '[data-guide="settings-add-cashier"]',
        nav: { tab: 'set', settingsSub: 'cashiers' },
      }
    );
  }

  createSteps.push(
    {
      id: 'open-create-tab',
      title: 'Open Create Report',
      message: 'Click Create Report to begin your daily station shift encoding.',
      selector: '[data-guide="nav-create"]',
      nav: { tab: 'create', createSub: 'pump' },
    },
    {
      id: 'enter-cashier',
      title: 'Cashier & Shift Date',
      message:
        'Select or type the Cashier name and choose the Shift date, then click Set Cashier & Start.',
      selector: '[data-guide="input-cashier-name"]',
      nav: { tab: 'create', createSub: 'pump' },
    },
    {
      id: 'sub-pump',
      title: 'Pump Meter',
      message:
        'Enter opening and closing meter readings for each fuel pump nozzle.',
      selector: '[data-guide="sub-pump"]',
      nav: { tab: 'create', createSub: 'pump' },
    },
    {
      id: 'sub-cash',
      title: 'Cash Ledger',
      message:
        'Manage your cash summary, remittances, receivables, services, and disbursements.',
      selector: '[data-guide="sub-cash"]',
      nav: { tab: 'create', createSub: 'cash' },
    },
    {
      id: 'sub-oil',
      title: 'Oils & Lubes',
      message:
        'Record oil and lubricant starting stock, quantities sold, and unit prices.',
      selector: '[data-guide="sub-oil"]',
      nav: { tab: 'create', createSub: 'oil' },
    },
    {
      id: 'sub-stock',
      title: 'Fuel Stock',
      message:
        'Record fuel tank dipstick ending inventory and deliveries.',
      selector: '[data-guide="sub-stock"]',
      nav: { tab: 'create', createSub: 'stock' },
    },
    {
      id: 'sub-charge',
      title: 'Charge Sales',
      message:
        'Record credit charge sales per customer which sync directly to the Statement of Account (SOA).',
      selector: '[data-guide="sub-charge"]',
      nav: { tab: 'create', createSub: 'charge' },
    },
    {
      id: 'sub-history',
      title: 'History & Final Review',
      message:
        'Inspect saved audit logs, review daily totals, and make any final edits.',
      selector: '[data-guide="sub-history"]',
      nav: { tab: 'create', createSub: 'history' },
    }
  );

  return {
    'create-report': {
      id: 'create-report',
      title: 'How to Create a Report',
      badge: needsCashierFirst ? 'Needs Cashier First' : 'Step-by-Step',
      steps: createSteps,
    },
    cutoff: {
      id: 'cutoff',
      title: 'How to Cut Off (New Shift Report)',
      badge: 'Up to 4/Day',
      steps: [
        {
          id: 'cutoff-nav-create',
          title: 'Go to Create Report',
          message:
            'Open Create Report. Each day supports up to 4 separate reports (Report 1 to Report 4) so shifts never combine.',
          selector: '[data-guide="nav-create"]',
          nav: { tab: 'create', createSub: 'pump' },
        },
        {
          id: 'cutoff-new-btn',
          title: 'Click "+ New Report" for Cut-Off',
          message:
            (ctx?.todayReportCount || 0) >= 4
              ? 'This date already has 4 reports (the maximum). Pick a new date or edit an existing report.'
              : 'Click "+ New Report" here when a cashier cuts off! It creates a separate Report slot and carries over closing meters & ending tank stock automatically.',
          selector: '[data-guide="btn-new-cutoff"]',
          nav: { tab: 'create', createSub: 'pump' },
        },
        {
          id: 'cutoff-cashier',
          title: 'Set the Incoming Shift’s Cashier',
          message:
            'Enter the incoming cashier name and choose the Shift (First, Second, or Night), then click Set Cashier & Start.',
          selector: '[data-guide="input-cashier-name"]',
          nav: { tab: 'create', createSub: 'pump' },
        },
      ],
    },
    'edit-report': {
      id: 'edit-report',
      title: 'How to Edit a Saved Report',
      badge: 'History & Edit',
      steps: [
        {
          id: 'edit-nav-create',
          title: 'Open Create Report',
          message: 'Go to Create Report and select the report slot you want to fix.',
          selector: '[data-guide="nav-create"]',
          nav: { tab: 'create', createSub: 'history' },
        },
        {
          id: 'edit-sub-history',
          title: 'Open History Tab',
          message: 'Click the History tab here to inspect all saved entries for this report.',
          selector: '[data-guide="sub-history"]',
          nav: { tab: 'create', createSub: 'history' },
        },
        {
          id: 'edit-history-btn',
          title: 'Click Edit to Unlock Numbers',
          message:
            'Click Edit here! You can modify Pump Meters, Remittances, Disbursements, Oils, Fuel Stock, and Charge Sales, then click Save Changes.',
          selector: '[data-guide="btn-history-edit"]',
          nav: { tab: 'create', createSub: 'history' },
        },
      ],
    },
    soa: {
      id: 'soa',
      title: 'How to Use Customer SOA',
      badge: 'Credit & Payments',
      steps: [
        {
          id: 'soa-nav',
          title: 'Open SOA Tab',
          message:
            'Click SOA here. Note: Charge Sales entered inside Create Report → Charge Sales post to SOA automatically!',
          selector: '[data-guide="nav-soa"]',
          nav: { tab: 'soa' },
        },
        {
          id: 'soa-add-cust',
          title: 'Register or Select Customer',
          message:
            'Add a new customer account here (or click an existing customer row in the table below to view their ledger).',
          selector: '[data-guide="soa-add-customer"]',
          nav: { tab: 'soa' },
        },
        {
          id: 'soa-post',
          title: 'Record Payment or Charge',
          message:
            'Pick Payment (when customer pays) or Charge, enter Reference & Amount, and click Post to SOA.',
          selector: '[data-guide="soa-post-entry"]',
          nav: { tab: 'soa' },
        },
        {
          id: 'soa-print-btn',
          title: 'Print Statement of Account',
          message: 'Click Print SOA here anytime to print the customer’s statement.',
          selector: '[data-guide="soa-print"]',
          nav: { tab: 'soa' },
        },
      ],
    },
    'cashier-setup': {
      id: 'cashier-setup',
      title: 'Add Cashiers & Fuel Prices',
      badge: 'Setup First',
      steps: [
        {
          id: 'setup-nav-set',
          title: 'Open Settings',
          message: 'Click Settings to manage cashiers, drivers, fuel prices, and pumps.',
          selector: '[data-guide="nav-set"]',
          nav: { tab: 'set', settingsSub: 'cashiers' },
        },
        {
          id: 'setup-cashier-tab',
          title: 'Cashiers List',
          message: 'Select Cashiers here to manage your station cashier roster.',
          selector: '[data-guide="settings-sub-cashiers"]',
          nav: { tab: 'set', settingsSub: 'cashiers' },
        },
        {
          id: 'setup-add-cashier',
          title: 'Save Cashier Name',
          message: 'Type the cashier’s name here and click Add.',
          selector: '[data-guide="settings-add-cashier"]',
          nav: { tab: 'set', settingsSub: 'cashiers' },
        },
        {
          id: 'setup-prices-tab',
          title: 'Check Fuel Prices',
          message:
            'Use Price monitoring here whenever fuel prices change—it updates Pump Meters automatically.',
          selector: '[data-guide="settings-sub-prices"]',
          nav: { tab: 'set', settingsSub: 'prices' },
        },
      ],
    },
    'print-bond': {
      id: 'print-bond',
      title: 'Print Long Bond Daily Report',
      badge: '8.5" × 13"',
      steps: [
        {
          id: 'bond-nav-rep',
          title: 'Open Daily Report',
          message:
            'Click Daily Report to preview your report formatted onto 8.5" × 13" Long Bond Paper sheets (auto-adds sheets below if needed).',
          selector: '[data-guide="nav-rep"]',
          nav: { tab: 'rep' },
        },
        {
          id: 'bond-print-btn',
          title: 'Click Print Report',
          message: 'Click Print Report here to print cleanly on Long Bond Paper.',
          selector: '[data-guide="btn-print-report"]',
          nav: { tab: 'rep' },
        },
      ],
    },
    'demo-practice': {
      id: 'demo-practice',
      title: 'Practice with Demo Days',
      badge: 'Safe Demo',
      steps: [
        {
          id: 'demo-nav-dash',
          title: 'Open Dashboard',
          message: 'Go to Dashboard to load or clear sample practice days.',
          selector: '[data-guide="nav-dash"]',
          nav: { tab: 'dash' },
        },
        {
          id: 'demo-toggle-btn',
          title: 'Add or Remove Demo Days',
          message:
            'Click here to generate sample reports across the month so you can practice viewing, editing, and printing. Click it again anytime to remove demo days.',
          selector: '[data-guide="dash-demo-btn"]',
          nav: { tab: 'dash' },
        },
      ],
    },
  };
}

function buildAdminTours(ctx?: AdminGuideContext): Record<string, GuideTour> {
  return {
    'admin-create-station': {
      id: 'admin-create-station',
      title: 'Create a Station Login',
      badge: ctx?.stationCount ? `${ctx.stationCount} Active` : 'Start Here',
      steps: [
        {
          id: 'adm-create-btn',
          title: 'Click "+ Create station"',
          message:
            'Click here to register a new fuel station and create the Station Manager username & password for Toink Station.',
          selector: '[data-guide="admin-create-station"]',
          nav: { tab: 'stn' },
        },
      ],
    },
    'admin-reports': {
      id: 'admin-reports',
      title: 'View & Print Station Reports',
      badge: 'Owner View',
      steps: [
        {
          id: 'adm-nav-rep',
          title: 'Open Reports Tab',
          message:
            'Click Reports to inspect any station’s daily shift reports (Report 1 to Report 4) synced from Toink Station.',
          selector: '[data-guide="admin-nav-rep"]',
          nav: { tab: 'rep' },
        },
        {
          id: 'adm-rep-filter',
          title: 'Pick Station & Date',
          message: 'Choose the station and report date/shift here, then click Print if needed.',
          selector: '[data-guide="admin-report-toolbar"]',
          nav: { tab: 'rep' },
        },
      ],
    },
    'admin-demo': {
      id: 'admin-demo',
      title: 'Load Demo Stations',
      badge: 'Preview Mode',
      steps: [
        {
          id: 'adm-nav-data',
          title: 'Open Data Tab',
          message: 'Click Data to load or remove the 5-station demo fleet or import JSON backups.',
          selector: '[data-guide="admin-nav-data"]',
          nav: { tab: 'data' },
        },
      ],
    },
    'admin-guard': {
      id: 'admin-guard',
      title: 'Lag & Logout Detection Settings',
      badge: 'Session Guard',
      steps: [
        {
          id: 'adm-nav-set',
          title: 'Open Admin Settings',
          message:
            'Click Settings to configure lag/connection alerts, automatic log-out detection, idle timeout, and dark mode.',
          selector: '[data-guide="admin-nav-set"]',
          nav: { tab: 'set' },
        },
      ],
    },
  };
}

function matchStationReply(text: string, ctx?: StationGuideContext): Omit<ChatMessage, 'id' | 'sender'> {
  const q = text.toLowerCase();

  if (/(cut\s*off|cutoff|shift\s*2|second|2nd|another\s*report|multiple|dalawa|tatlo|apat)/.test(q)) {
    return {
      text: `To do a Shift Cut-off without combining reports: stay on the same date inside Create Report and click "+ New Report" (you can create up to 4 separate reports per day: Report 1–4). Opening meters and ending fuel tank stock carry forward automatically!`,
      tourId: 'cutoff',
      tourLabel: 'Show Live Arrow: Cut-off',
    };
  }

  if (/(edit|change|fix|wrong|mistake|bago|palit|history)/.test(q)) {
    return {
      text: `To edit a saved report: open Create Report → click the History tab → click the red "Edit" button. You can adjust Pump Meters, Remittances, Disbursements, Oils, Fuel Stock, or Charge Sales, then click "Save Changes".`,
      tourId: 'edit-report',
      tourLabel: 'Show Live Arrow: Edit Report',
    };
  }

  if (/(soa|statement|customer|credit|utang|bayad|payment|charge)/.test(q)) {
    return {
      text: `Two ways SOA works here: (1) Fuel Charge Sales recorded in Create Report → Charge Sales post to the customer's SOA automatically. (2) Open the SOA tab to register customers, record Payments or adjustments ("Post to SOA"), and Print SOA.`,
      tourId: 'soa',
      tourLabel: 'Show Live Arrow: SOA Guide',
    };
  }

  if (/(cashier|driver|price|pump|setting|setup|roster)/.test(q)) {
    const statusLine = ctx?.hasCashiers
      ? `You currently have ${ctx.cashierCount} cashier(s) saved.`
      : `You currently have 0 cashiers saved—let's add one first!`;
    return {
      text: `${statusLine} Go to Settings → Cashiers to add cashier names, and Settings → Price monitoring whenever fuel prices change.`,
      tourId: 'cashier-setup',
      tourLabel: 'Show Live Arrow: Cashiers & Prices',
    };
  }

  if (/(print|bond|paper|long|pdf)/.test(q)) {
    return {
      text: `Open Daily Report to view your report formatted on 8.5" × 13" Long Bond Paper (extra sheets stack below automatically if needed), then click Print Report in the top bar.`,
      tourId: 'print-bond',
      tourLabel: 'Show Live Arrow: Print Bond Paper',
    };
  }

  if (/(demo|sample|practice|test)/.test(q)) {
    return {
      text: `Want to practice safely? Go to Dashboard and click "Add demo days to preview" to fill sample shifts—you can remove demo days anytime with one click.`,
      tourId: 'demo-practice',
      tourLabel: 'Show Live Arrow: Demo Mode',
    };
  }

  if (/(create|make|start|new|how|report|paano|gawin|simula)/.test(q)) {
    const notice = !ctx?.hasCashiers
      ? 'Heads up: You need to add a Cashier first in Settings (or enter one in Create Report)!'
      : !ctx?.hasActiveReport
        ? 'No report started yet for the selected date—click "Create report" first, then enter Cashier Name.'
        : !ctx?.activeHasCashier
          ? 'Your report needs a Cashier Name first before Pump Meters and other tabs unlock.'
          : `Report is active under Cashier "${ctx.activeCashierName}".`;
    return {
      text: `${notice} Follow the live arrow tour to go step-by-step from Cashier → Pump Meters → Cash & Ledger → Fuel Stock → Daily Report.`,
      tourId: 'create-report',
      tourLabel: 'Show Live Arrow: Create Report',
    };
  }

  if (/(offline|no internet|internet|lag|connection|disconnect)/.test(q)) {
    return {
      text: `This Help Booth & Live Arrow Guide work 100% offline inside the website. While logged in, you can also keep encoding and printing offline—pending report changes are queued and saved automatically once your internet returns (don't refresh the browser tab until synced!).`,
    };
  }

  return {
    text: `I’m linked directly to Toink Station. Ask me or click a quick guide below for: Create Report, Cut-off (Shift 2–4), Edit Report, Customer SOA, Cashiers & Prices, Offline behavior, or Printing Long Bond Paper.`,
  };
}

function matchAdminReply(text: string, ctx?: AdminGuideContext): Omit<ChatMessage, 'id' | 'sender'> {
  const q = text.toLowerCase();

  if (/(station|account|create|login|password|user|manager)/.test(q)) {
    return {
      text: `To create a station account (currently ${ctx?.stationCount ?? 0} station(s)), click "+ Create station" in the sidebar to set the Station Name, Code, and Manager login for Toink Station.`,
      tourId: 'admin-create-station',
      tourLabel: 'Show Live Arrow: Create Station',
    };
  }

  if (/(report|print|view|sales|check)/.test(q)) {
    return {
      text: `Open the Reports tab to select any station and inspect its daily shift reports (Report 1 to Report 4) synced live from Toink Station.`,
      tourId: 'admin-reports',
      tourLabel: 'Show Live Arrow: View Reports',
    };
  }

  if (/(demo|sample|load|data|import)/.test(q)) {
    return {
      text: `You can load 5 sample stations anytime from Dashboard or Data ("Load demo stations") to preview fleet analytics, and clear them anytime.`,
      tourId: 'admin-demo',
      tourLabel: 'Show Live Arrow: Data & Demo',
    };
  }

  if (/(lag|logout|session|offline|setting|dark)/.test(q)) {
    return {
      text: `Go to Settings to toggle Dark Mode and adjust Connection & Session Detection (lag alerts, auto logout checks, and idle timeout).`,
      tourId: 'admin-guard',
      tourLabel: 'Show Live Arrow: Settings',
    };
  }

  if (/(offline|no internet|internet)/.test(q)) {
    return {
      text: `This Help Booth & Live Arrow Guide work 100% offline in your browser, though loading fresh station reports or saving new stations requires an internet connection to sync with the server.`,
    };
  }

  return {
    text: `I’m linked to Toink Admin. Ask about creating station logins, viewing station reports, loading demo stations, or session/lag settings!`,
  };
}

/* ============================================================================
   LIVE GUIDE ARROW + SPOTLIGHT OVERLAY
============================================================================ */
function LiveGuideOverlay({
  tour,
  stepIndex,
  onPrev,
  onNext,
  onClose,
}: {
  tour: GuideTour;
  stepIndex: number;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
}) {
  const step = tour.steps[stepIndex];
  const [rect, setRect] = useState<DOMRect | null>(null);

  useEffect(() => {
    if (!step) return;
    let rafId = 0;

    const updateRect = () => {
      const el = findVisibleTarget(step.selector);
      setRect(el ? el.getBoundingClientRect() : null);
    };

    const scrollAndMeasure = () => {
      const el = findVisibleTarget(step.selector);
      if (el) {
        const r = el.getBoundingClientRect();
        const inView = r.top >= 64 && r.bottom <= window.innerHeight - 90;
        if (!inView) {
          el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }
      }
      updateRect();
    };

    const t1 = window.setTimeout(scrollAndMeasure, 80);
    const t2 = window.setTimeout(updateRect, 320);

    const onChange = () => {
      window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(updateRect);
    };

    window.addEventListener('scroll', onChange, true);
    window.addEventListener('resize', onChange);
    const observer = new MutationObserver(onChange);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true });

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onChange, true);
      window.removeEventListener('resize', onChange);
      observer.disconnect();
    };
  }, [step]);

  if (!step) return null;

  const isFirst = stepIndex === 0;
  const isLast = stepIndex === tour.steps.length - 1;

  // Position arrow pointer above the target if there is room, else below
  const showArrowAbove = rect ? rect.top > 90 : true;
  const arrowLeft = rect
    ? Math.max(80, Math.min(window.innerWidth - 80, rect.left + rect.width / 2))
    : window.innerWidth / 2;
  const arrowTop = rect
    ? showArrowAbove
      ? Math.max(12, rect.top - 58)
      : Math.min(window.innerHeight - 70, rect.bottom + 10)
    : 80;

  return (
    <div className="no-print fixed inset-0 z-50 pointer-events-none">
      {/* Spotlight highlight box around target element (clickable through!) */}
      {rect && (
        <>
          <div
            style={{
              top: rect.top - 5,
              left: rect.left - 5,
              width: rect.width + 10,
              height: rect.height + 10,
            }}
            className="fixed rounded-xl border-[3px] border-[#e11d48] bg-[#e11d48]/5 shadow-[0_0_0_6px_rgba(225,29,72,0.18)] transition-all duration-200"
          />

          {/* Live animated bouncing pointer arrow */}
          <div
            style={{
              top: arrowTop,
              left: arrowLeft,
              transform: 'translateX(-50%)',
            }}
            className="fixed flex flex-col items-center animate-bounce transition-all duration-200"
          >
            {showArrowAbove ? (
              <>
                <span className="px-2.5 py-1 rounded-full bg-[#e11d48] text-white text-[11px] font-extrabold tracking-wide shadow-md whitespace-nowrap">
                  Click / Look Here
                </span>
                <ArrowDown className="w-7 h-7 text-[#e11d48] drop-shadow-[0_2px_4px_rgba(0,0,0,0.3)] -mt-0.5 stroke-[3]" />
              </>
            ) : (
              <>
                <ArrowDown className="w-7 h-7 text-[#e11d48] rotate-180 drop-shadow-[0_2px_4px_rgba(0,0,0,0.3)] -mb-0.5 stroke-[3]" />
                <span className="px-2.5 py-1 rounded-full bg-[#e11d48] text-white text-[11px] font-extrabold tracking-wide shadow-md whitespace-nowrap">
                  Click / Look Here
                </span>
              </>
            )}
          </div>
        </>
      )}

      {/* Floating Guide Control Card */}
      <div className="fixed bottom-16 md:bottom-6 left-1/2 -translate-x-1/2 w-[calc(100%-1.5rem)] max-w-md pointer-events-auto">
        <div className="live-guide-card bg-white dark:bg-slate-900 text-slate-900 dark:text-white rounded-2xl border border-slate-300 dark:border-slate-700 shadow-2xl p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-rose-600 dark:text-rose-300">
                <Compass className="w-3.5 h-3.5" />
                <span>
                  {tour.title} · Step {stepIndex + 1} of {tour.steps.length}
                </span>
              </div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">{step.title}</h3>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close live guide"
              className="p-1 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">{step.message}</p>

          {!rect && (
            <p className="text-[11px] text-[#b91c1c] dark:text-red-400 font-medium">
              Note: This control appears once you complete the step before it or switch to this section.
            </p>
          )}

          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              disabled={isFirst}
              onClick={onPrev}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                Exit
              </button>
              <button
                type="button"
                onClick={isLast ? onClose : onNext}
                className="inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-bold text-white bg-[#e11d48] rounded-lg hover:bg-[#be123c] cursor-pointer"
              >
                {isLast ? 'Finish' : 'Next'}
                {!isLast && <ArrowRight className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
   WEBSITE-LINKED HELP BOOTH & CHAT DRAWER
============================================================================ */
export function HelpBooth({
  mode,
  stationContext,
  adminContext,
  onNavigate,
}: HelpBoothProps) {
  const [open, setOpen] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [input, setInput] = useState('');
  const [activeTourId, setActiveTourId] = useState<string | null>(null);
  const [stepIndex, setStepIndex] = useState(0);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const tours = useMemo(
    () =>
      mode === 'station'
        ? buildStationTours(stationContext)
        : buildAdminTours(adminContext),
    [mode, stationContext, adminContext]
  );

  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    {
      id: 'welcome',
      sender: 'booth',
      text:
        mode === 'station'
          ? `Hi! I'm the Toink Station Guide Booth. Ask how to create a report, do a cut-off, edit saved numbers, record SOA, or print Long Bond reports—and I'll show you with a live arrow on your screen!`
          : `Hi! I'm the Toink Admin Guide Booth. Ask how to create a station login, check station reports, load demo stations, or configure lag/logout settings!`,
    },
  ]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, open]);

  const activeTour = activeTourId ? tours[activeTourId] || null : null;

  const startTour = (tourId: string) => {
    const tour = tours[tourId];
    if (!tour || !tour.steps.length) return;
    setActiveTourId(tourId);
    setStepIndex(0);
    const first = tour.steps[0];
    if (first.nav) {
      onNavigate(first.nav);
    }
  };

  const goStep = (nextIdx: number) => {
    if (!activeTour) return;
    const clamped = Math.max(0, Math.min(activeTour.steps.length - 1, nextIdx));
    setStepIndex(clamped);
    const targetStep = activeTour.steps[clamped];
    if (targetStep?.nav) {
      onNavigate(targetStep.nav);
    }
  };

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      sender: 'user',
      text: trimmed,
    };
    const reply =
      mode === 'station'
        ? matchStationReply(trimmed, stationContext)
        : matchAdminReply(trimmed, adminContext);

    const botMsg: ChatMessage = {
      id: `b-${Date.now() + 1}`,
      sender: 'booth',
      ...reply,
    };

    setMessages((prev) => [...prev, userMsg, botMsg]);
    setInput('');
  };

  const quickChips =
    mode === 'station'
      ? [
          { label: 'Create Report', tourId: 'create-report' },
          { label: 'Cut-off (Shift 2)', tourId: 'cutoff' },
          { label: 'Edit Report', tourId: 'edit-report' },
          { label: 'Customer SOA', tourId: 'soa' },
          { label: 'Add Cashier', tourId: 'cashier-setup' },
          { label: 'Print Bond Paper', tourId: 'print-bond' },
          { label: 'Try Demo Days', tourId: 'demo-practice' },
        ]
      : [
          { label: 'Create Station', tourId: 'admin-create-station' },
          { label: 'View Reports', tourId: 'admin-reports' },
          { label: 'Load Demo Fleet', tourId: 'admin-demo' },
          { label: 'Lag & Logout Guard', tourId: 'admin-guard' },
        ];

  return (
    <>
      {activeTour && (
        <LiveGuideOverlay
          tour={activeTour}
          stepIndex={stepIndex}
          onPrev={() => goStep(stepIndex - 1)}
          onNext={() => goStep(stepIndex + 1)}
          onClose={() => setActiveTourId(null)}
        />
      )}

      {/* Floating Help Booth Button */}
      <div className="no-print fixed bottom-16 right-4 md:bottom-6 md:right-6 z-40">
        {!open && !activeTour && (
          minimized ? (
            <button
              type="button"
              onClick={() => {
                setMinimized(false);
                setOpen(true);
              }}
              aria-label="Open Help Booth"
              title="Open Help Booth"
              className="w-10 h-10 rounded-full bg-[#dc2626] text-white shadow-lg hover:bg-[#b91c1c] flex items-center justify-center cursor-pointer"
            >
              <HelpCircle className="w-5 h-5" />
            </button>
          ) : (
            <div className="inline-flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setOpen(true)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-xs sm:text-sm font-bold text-white bg-[#dc2626] hover:bg-[#b91c1c] cursor-pointer"
              >
                <Sparkles className="hidden [[data-button-theme=rainbow]_&]:inline-block w-4 h-4 shrink-0 text-red-200" />
                <HelpCircle className="w-4 h-4 shrink-0 [[data-button-theme=rainbow]_&]:hidden" />
                <span>Help Booth &amp; Live Guide</span>
              </button>
              <button
                type="button"
                onClick={() => setMinimized(true)}
                aria-label="Hide Help Booth label"
                title="Minimize"
                className="w-9 h-9 rounded-full bg-[#dc2626] hover:bg-[#b91c1c] text-white cursor-pointer flex items-center justify-center shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )
        )}

        {open && (
          <section
            aria-label="Website Help Booth"
            className="w-[calc(100vw-2rem)] sm:w-[390px] max-h-[78vh] bg-white border border-neutral-300 rounded-2xl shadow-2xl flex flex-col overflow-hidden text-black"
          >
            {/* Header */}
            <div className="bg-black text-white px-4 py-3 flex items-center justify-between gap-2 shrink-0 border-b border-red-600">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-full bg-[#dc2626] flex items-center justify-center shrink-0">
                  <MessageSquare className="w-4 h-4 text-white" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold truncate">
                    {mode === 'station' ? 'Toink Station' : 'Toink Admin'} Help Booth
                  </div>
                  <div className="text-[11px] text-neutral-300 truncate">
                    Works offline · Live screen arrows
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Exit Help Booth"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#dc2626] hover:bg-[#b91c1c] text-white text-xs font-bold cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                <span>Exit</span>
              </button>
            </div>

            {/* Live Readiness Check */}
            {mode === 'station' && stationContext && (
              <div className="bg-neutral-50 border-b border-neutral-200 px-3.5 py-2.5 space-y-1.5 shrink-0">
                <div className="text-[11px] font-bold uppercase tracking-wider text-neutral-500 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#dc2626]" />
                  Live Station Checklist
                </div>
                <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      startTour('cashier-setup');
                    }}
                    className={`flex items-center gap-1.5 px-2 py-1 rounded-md border text-left cursor-pointer ${
                      stationContext.hasCashiers
                        ? 'bg-[#15803d] border-[#166534] text-white hover:bg-[#166534]'
                        : 'bg-[#dc2626] border-[#b91c1c] text-white font-semibold hover:bg-[#b91c1c]'
                    }`}
                  >
                    {stationContext.hasCashiers ? (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span className="truncate">
                      {stationContext.hasCashiers
                        ? `${stationContext.cashierCount} Cashier(s)`
                        : 'Add Cashier first'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      startTour('create-report');
                    }}
                    className={`flex items-center gap-1.5 px-2 py-1 rounded-md border text-left cursor-pointer ${
                      stationContext.hasActiveReport && stationContext.activeHasCashier
                        ? 'bg-[#15803d] border-[#166534] text-white hover:bg-[#166534]'
                        : 'bg-[#dc2626] border-[#b91c1c] text-white font-semibold hover:bg-[#b91c1c]'
                    }`}
                  >
                    {stationContext.hasActiveReport && stationContext.activeHasCashier ? (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span className="truncate">
                      {!stationContext.hasActiveReport
                        ? 'Start Report'
                        : !stationContext.activeHasCashier
                          ? 'Set Cashier Name'
                          : `${stationContext.todayReportCount} Report(s) today`}
                    </span>
                  </button>
                </div>
              </div>
            )}

            {/* Chat Messages */}
            <div className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-neutral-50/70 min-h-[200px]">
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex flex-col ${m.sender === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[88%] rounded-xl px-3 py-2 text-xs leading-relaxed ${
                      m.sender === 'user'
                        ? 'bg-[#dc2626] text-white'
                        : 'bg-white border border-neutral-200 text-black shadow-2xs'
                    }`}
                  >
                    <p>{m.text}</p>
                    {m.tourId && (
                      <button
                        type="button"
                        onClick={() => {
                          setOpen(false);
                          startTour(m.tourId!);
                        }}
                        className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-bold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] cursor-pointer"
                      >
                        <Compass className="w-3.5 h-3.5" />
                        {m.tourLabel || 'Show Live Arrow'}
                      </button>
                    )}
                  </div>
                </div>
              ))}
              <div ref={messagesEndRef} />
            </div>

            {/* Quick Live Arrow Tours (below messages) */}
            <div className="px-3.5 py-2 border-t border-neutral-200 bg-white shrink-0">
              <div className="text-[11px] font-bold text-neutral-500 mb-1.5">
                Start a Live Arrow Demo:
              </div>
              <div className="flex flex-wrap gap-1.5">
                {quickChips.map((chip) => (
                  <button
                    key={chip.tourId}
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      startTour(chip.tourId);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#b91c1c] bg-red-50 border border-red-200 hover:bg-red-100 rounded-md cursor-pointer"
                  >
                    <Play className="w-2.5 h-2.5 fill-current" />
                    {chip.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Chat Input & Close */}
            <form
              onSubmit={handleSend}
              className="p-2.5 bg-white border-t border-neutral-200 flex items-center gap-1.5 shrink-0"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask: how to edit, cut off, SOA..."
                className="flex-1 min-w-0 px-3 py-2 text-xs bg-neutral-50 border border-neutral-300 rounded-lg focus-visible:outline-2 focus-visible:outline-[#dc2626]"
              />
              <button
                type="submit"
                aria-label="Send question"
                className="p-2 rounded-lg bg-[#15803d] text-white hover:bg-[#166534] cursor-pointer shrink-0"
              >
                <Send className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close chat"
                className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-semibold text-[#b91c1c] bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                <span>Close</span>
              </button>
            </form>
          </section>
        )}
      </div>
    </>
  );
}
