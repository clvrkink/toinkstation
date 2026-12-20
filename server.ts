import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import {
  type DatabaseSchema,
  type StoredAdminAccount,
  type StoredStation,
  type StoredWorkspace,
  loadDb,
  saveDb,
  saveStationWorkspace,
} from './src/db/neonStorage.ts';
import { calcReport, dateKey, nextStationCode, todayKey } from './src/lib/toinkEngine.ts';
import type {
  DailyReport,
  DeveloperAdminAccount,
  DeveloperMessage,
  DeveloperStationSummary,
  FuelProduct,
  OilEntry,
  Station,
  StationFeed,
} from './src/types/toink.ts';
import { FUEL_PRODUCTS } from './src/types/toink.ts';

interface TokenPayload {
  role: 'admin' | 'station' | 'developer';
  adminId?: string;
  isOwner?: boolean;
  stationId?: string;
  code?: string;
  user?: string;
  exp: number;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function isValidEmail(email: string): boolean {
  return EMAIL_REGEX.test(email) && email.length <= 160;
}

const PORT = Number(process.env.PORT) || 3000;
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<void>
) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

/* ---------- Security & Password Helpers ---------- */
function hashPassword(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(plain: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, hexHash] = parts;
  if (!salt || !hexHash) return false;
  const expected = Buffer.from(hexHash, 'hex');
  const actual = crypto.scryptSync(plain, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

function constantTimeEquals(a: string, b: string): boolean {
  const digestA = crypto.createHash('sha256').update(a).digest();
  const digestB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

function signToken(payload: TokenPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function extractBearer(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice(7).trim() || null;
}


function publicStation(s: StoredStation): Station {
  return {
    id: s.id,
    name: s.name,
    addr: s.addr,
    tin: s.tin,
    mgr: s.mgr,
    phone: s.phone,
    code: s.code,
    user: s.user,
  };
}

function defaultWorkspace(station: StoredStation): StoredWorkspace {
  const today = todayKey();
  return {
    config: {
      code: station.code,
      cap: 10000,
      cashiers: station.mgr ? [station.mgr] : [],
      drivers: [],
      customers: [],
      mgr: {
        name: station.mgr || '',
        pos: 'Manager',
        phone: station.phone || '',
        email: '',
      },
      soa: [],
      prices: [{ d: today, Diesel: 124.9, Unleaded: 90, Super: 91 }],
    },
    days: {},
    updated: Date.now(),
  };
}

function buildFeeds(db: DatabaseSchema): Record<string, StationFeed> {
  const feeds: Record<string, StationFeed> = {};

  for (const code of Object.keys(db.imported)) {
    feeds[code] = db.imported[code];
  }

  for (const station of db.stations) {
    const ws = db.workspaces[station.code];
    if (ws && (!feeds[station.code] || ws.updated >= (feeds[station.code].updated || 0))) {
      feeds[station.code] = {
        code: station.code,
        name: station.name,
        addr: station.addr,
        tin: station.tin,
        mgr: {
          name: ws.config.mgr?.name || station.mgr || '',
          phone: ws.config.mgr?.phone || station.phone || '',
        },
        cap: ws.config.cap || 10000,
        prices: ws.config.prices,
        updated: ws.updated,
        days: ws.days,
        live: true,
        demo: ws.demo,
      };
    }
  }

  return feeds;
}

/* ---------- Deterministic Demo Generator ---------- */
function mulberry32(seed: number) {
  return () => {
    let s = (seed |= 0);
    s = (s + 0x6d2b79f5) | 0;
    seed = s;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DEMO_OILS: [string, number][] = [
  ['2T BIG', 95],
  ['2T SMALL', 54],
  ['BRAKE/CLUTCH FLUID 250 ml', 141],
  ['HELIX HX3 40 1LTR', 350],
  ['RIMULA R1 1LTR', 175],
  ['SPIRAX ATF', 210],
];

function createDemoFeed(
  code: string,
  name: string,
  addr: string,
  mgr: string,
  seed: number
): StationFeed {
  const rand = mulberry32(seed * 977 + 13);
  const days: Record<string, DailyReport> = {};
  const scale = 0.7 + rand() * 0.8;
  const price: Record<FuelProduct, number> = {
    Diesel: 124.9,
    Unleaded: 90,
    Super: 91,
  };
  const layout: FuelProduct[] = [
    'Diesel',
    'Diesel',
    'Super',
    'Super',
    'Super',
    'Super',
    'Unleaded',
    'Unleaded',
    'Unleaded',
    'Unleaded',
  ];

  const open = layout.map((_, i) => 150000 + Math.floor(rand() * 200000) + i * 1000);
  const tank: Record<FuelProduct, number> = {
    Diesel: 6000 + rand() * 2000,
    Unleaded: 6000 + rand() * 2000,
    Super: 6000 + rand() * 2000,
  };
  const oils = DEMO_OILS.map((o) => ({
    n: o[0],
    b: 20 + Math.floor(rand() * 50),
    pr: o[1],
  }));

  const end = new Date(`${todayKey()}T00:00`);
  for (let n = 13; n >= 0; n--) {
    const d = new Date(end);
    d.setDate(d.getDate() - n);
    const k = dateKey(d);

    const pumps = layout.map((p, i) => {
      const l = (40 + rand() * 130) * scale * (p === 'Diesel' ? 1.1 : 1);
      const o = open[i];
      const c = o + l;
      open[i] = c;
      return {
        p,
        o: Math.round(o * 100) / 100,
        c: Math.round(c * 100) / 100,
        pr: price[p],
        sl: 0,
      };
    });

    const sold: Record<FuelProduct, number> = { Diesel: 0, Unleaded: 0, Super: 0 };
    pumps.forEach((p) => {
      sold[p.p] += Number(p.c) - p.o;
    });

    const stock = {} as Record<FuelProduct, { b: number; a: number; e: number }>;
    FUEL_PRODUCTS.forEach((p) => {
      const b = tank[p];
      const add = b < 3500 ? 3000 : 0;
      const e = b + add - sold[p] - (rand() - 0.5) * 8;
      stock[p] = {
        b: Math.round(b),
        a: add,
        e: Math.round(e),
      };
      tank[p] = Math.round(e);
    });

    const oo: OilEntry[] = oils.map((o) => {
      const q = Math.floor(rand() * 4);
      const row: OilEntry = { n: o.n, b: o.b, a: 0, q, cq: 0, pr: o.pr };
      o.b = Math.max(5, o.b - q);
      return row;
    });

    const report: DailyReport = {
      name,
      addr,
      tin: `000-000-${100 + seed}-0000`,
      cashier: `Cashier ${seed}`,
      shift: 'First',
      date: k,
      prep: mgr,
      pumps,
      remit: [],
      recv: [],
      other: [],
      disbL: [],
      chargeL: [],
      oils: oo,
      stock,
      disch: [],
      nightOS: 0,
      services: 0,
    };

    if (rand() < 0.5) {
      report.recv = [
        {
          d: k,
          t: '4:10 PM',
          cn: report.cashier,
          a: Math.round(200 + rand() * 2000),
          m: 'Collection',
        },
      ];
    }

    if (rand() < 0.6) {
      const amount = Math.round(150 + rand() * 600);
      report.disbL = [
        {
          d: k,
          t: '2:30 PM',
          cn: report.cashier,
          items: [{ n: 'Supplies', q: 1, u: 'PCS', p: amount, dc: 0, a: amount }],
          a: amount,
        },
      ];
    }

    if (rand() < 0.4) {
      const a = Math.round((1500 + rand() * 4000) * 100) / 100;
      report.chargeL = [
        {
          d: k,
          cu: 'Charge customer',
          inv: String(1000 + n),
          q: Math.round((a / 124.9) * 100) / 100,
          pt: 'Diesel @ 124.90',
          a,
          cn: report.cashier,
          t: '1:00 PM',
        },
      ];
    }

    if (stock.Diesel.a || stock.Super.a || stock.Unleaded.a) {
      FUEL_PRODUCTS.forEach((p) => {
        if (stock[p].a) {
          report.disch!.push({
            p,
            q: stock[p].a,
            c: p === 'Diesel' ? 118 : p === 'Super' ? 86 : 85,
            dr: `Driver ${seed}`,
          });
        }
      });
    }

    const due = calcReport(report).due;
    const tot = Math.round(due + (rand() - 0.55) * 260);
    const first = Math.round(tot / 2);
    report.remit = [
      { d: k, t: '9:30 PM', cn: report.cashier, a: first, m: '' },
      { d: k, t: '10:00 PM', cn: report.cashier, a: tot - first, m: '' },
    ];

    days[k] = report;
  }

  return {
    code,
    name,
    addr,
    mgr: { name: mgr },
    cap: 10000,
    updated: Date.now() - seed * 600000,
    days,
    demo: true,
  };
}

const DEMO_STATIONS: [string, string, string, string][] = [
  ['DEMO-1', 'Toink Fuel Station - Guagua', 'Sto. Niño, Guagua, Pampanga', 'Ariel Canoy'],
  ['DEMO-2', 'Toink Fuel Station - Lubao', 'Lubao, Pampanga', 'Maria Santos'],
  ['DEMO-3', 'Toink Fuel Station - Sasmuan', 'Sasmuan, Pampanga', 'Jose Reyes'],
  ['DEMO-4', 'Toink Fuel Station - Porac', 'Porac, Pampanga', 'Liza Bautista'],
  ['DEMO-5', 'Toink Fuel Station - Floridablanca', 'Floridablanca, Pampanga', 'Ramon Cruz'],
];

/* ---------- Auth Middlewares ---------- */
interface AdminRequest extends Request {
  adminAuth?: {
    adminId?: string;
    isOwner: boolean;
    user?: string;
    exp: number;
  };
}

function requireAdmin(req: AdminRequest, res: Response, next: NextFunction): void {
  const token = extractBearer(req);
  if (!token) {
    res.status(401).json({ error: 'Admin authentication required.' });
    return;
  }
  const payload = verifyToken(token);
  if (!payload || payload.role !== 'admin') {
    res.status(401).json({ error: 'Invalid or expired admin session.' });
    return;
  }
  req.adminAuth = {
    adminId: payload.adminId,
    isOwner: payload.isOwner !== false,
    user: payload.user,
    exp: payload.exp,
  };
  next();
}

function requireOwner(req: AdminRequest, res: Response, next: NextFunction): void {
  requireAdmin(req, res, () => {
    if (!req.adminAuth?.isOwner) {
      res.status(403).json({ error: 'Owner passcode required for this action.' });
      return;
    }
    next();
  });
}

function pruneDeletedStationFromAdmins(db: DatabaseSchema, removedIds: Set<string>): void {
  if (removedIds.size === 0) return;
  for (const adm of db.admins || []) {
    if (Array.isArray(adm.stationIds)) {
      adm.stationIds = adm.stationIds.filter((sid) => !removedIds.has(sid));
    }
  }
}

interface StationRequest extends Request {
  stationAuth?: {
    stationId: string;
    code: string;
    user: string;
    exp: number;
  };
}

function requireStation(req: StationRequest, res: Response, next: NextFunction): void {
  const token = extractBearer(req);
  if (!token) {
    res.status(401).json({ error: 'Station login required.' });
    return;
  }
  const payload = verifyToken(token);
  if (!payload || payload.role !== 'station' || !payload.stationId || !payload.code) {
    res.status(401).json({ error: 'Invalid or expired station session.' });
    return;
  }
  req.stationAuth = {
    stationId: payload.stationId,
    code: payload.code,
    user: payload.user || '',
    exp: payload.exp,
  };
  next();
}

function requireDeveloper(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearer(req);
  if (!token) {
    res.status(401).json({ error: 'Developer authentication required.' });
    return;
  }
  const payload = verifyToken(token);
  if (!payload || payload.role !== 'developer') {
    res.status(401).json({ error: 'Invalid or expired developer session.' });
    return;
  }
  next();
}

/* ---------- Express Server ---------- */
async function startServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  // Admin Auth Status
  app.get(
    '/api/admin/status',
    asyncHandler(async (req, res) => {
      const db = await loadDb();
      const envPass = (process.env.ADMIN_PASSCODE || '').trim();
      const token = extractBearer(req);
      const payload = token ? verifyToken(token) : null;
      let authenticated = Boolean(payload && payload.role === 'admin');
      if (authenticated && payload && payload.isOwner === false && payload.adminId) {
        authenticated = (db.admins || []).some((a) => a.id === payload.adminId);
      }
      res.json({
        needsSetup: !envPass && !db.adminHash,
        envConfigured: Boolean(envPass),
        hasAdminAccounts: (db.admins || []).length > 0,
        authenticated,
      });
    })
  );

  // One-time Owner Setup (only when ADMIN_PASSCODE unset and no adminHash yet)
  app.post(
    '/api/admin/setup',
    asyncHandler(async (req, res) => {
      const db = await loadDb();
      const envPass = (process.env.ADMIN_PASSCODE || '').trim();
      if (envPass || db.adminHash) {
        res.status(409).json({ error: 'Admin passcode is already configured.' });
        return;
      }
      const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
      if (passcode.length < 4) {
        res.status(400).json({ error: 'Choose an owner passcode of at least 4 characters.' });
        return;
      }
      db.adminHash = hashPassword(passcode);
      await saveDb(db);
      const token = signToken({ role: 'admin', isOwner: true, exp: Date.now() + TOKEN_TTL_MS });
      res.json({ token });
    })
  );

  // Owner Passcode OR Developer-Created Admin Account Login
  app.post(
    '/api/admin/login',
    asyncHandler(async (req, res) => {
      const db = await loadDb();
      const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';

      if (username || password) {
        if (!username || !password) {
          res.status(400).json({ error: 'Enter both admin username and password.' });
          return;
        }
        const match = (db.admins || []).find(
          (a) => a.username.toLowerCase() === username.toLowerCase()
        );
        if (!match || !verifyPassword(password, match.passHash)) {
          res.status(401).json({ error: 'Incorrect admin username or password.' });
          return;
        }
        const token = signToken({
          role: 'admin',
          adminId: match.id,
          isOwner: false,
          user: match.username,
          exp: Date.now() + TOKEN_TTL_MS,
        });
        res.json({ token });
        return;
      }

      const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
      if (!passcode) {
        res.status(400).json({ error: 'Enter the owner passcode.' });
        return;
      }

      const envPass = (process.env.ADMIN_PASSCODE || '').trim();
      let valid = false;
      if (envPass) {
        valid = constantTimeEquals(passcode, envPass);
      } else if (db.adminHash) {
        valid = verifyPassword(passcode, db.adminHash);
      } else {
        res.status(400).json({ error: 'Owner passcode has not been set up yet.' });
        return;
      }

      if (!valid) {
        res.status(401).json({ error: 'Incorrect owner passcode.' });
        return;
      }

      const token = signToken({ role: 'admin', isOwner: true, exp: Date.now() + TOKEN_TTL_MS });
      res.json({ token });
    })
  );

  // Admin State (scoped to assigned stations for developer-created admin accounts)
  app.get(
    '/api/admin/state',
    requireAdmin,
    asyncHandler(async (req: AdminRequest, res) => {
      const db = await loadDb();
      const allFeeds = buildFeeds(db);

      if (req.adminAuth && !req.adminAuth.isOwner) {
        const adm = (db.admins || []).find((a) => a.id === req.adminAuth?.adminId);
        if (!adm) {
          res.status(401).json({ error: 'Admin account no longer exists.' });
          return;
        }
        const assignedSet = new Set(Array.isArray(adm.stationIds) ? adm.stationIds : []);
        const scopedStations = db.stations.filter((s) => assignedSet.has(s.id));
        const scopedCodes = new Set(scopedStations.map((s) => s.code));
        const scopedFeeds: Record<string, StationFeed> = {};
        for (const [code, feed] of Object.entries(allFeeds)) {
          if (scopedCodes.has(code)) {
            scopedFeeds[code] = feed;
          }
        }
        res.json({
          stations: scopedStations.map(publicStation),
          feeds: scopedFeeds,
          stationLink: db.stationLink,
          adminProfile: {
            id: adm.id,
            businessName: adm.businessName,
            username: adm.username,
            isOwner: false,
            stationIds: scopedStations.map((s) => s.id),
          },
        });
        return;
      }

      res.json({
        stations: db.stations.map(publicStation),
        feeds: allFeeds,
        stationLink: db.stationLink,
        adminProfile: {
          businessName: 'Owner Console',
          isOwner: true,
        },
      });
    })
  );

  // Create Station
  app.post(
    '/api/admin/stations',
    requireOwner,
    asyncHandler(async (req, res) => {
      const db = await loadDb();
      const body = req.body || {};
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      const addr = typeof body.addr === 'string' ? body.addr.trim() : '';
      const tin = typeof body.tin === 'string' ? body.tin.trim() : '';
      const mgr = typeof body.mgr === 'string' ? body.mgr.trim() : '';
      const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
      const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
      const user = typeof body.user === 'string' ? body.user.trim() : '';
      const pass = typeof body.pass === 'string' ? body.pass.trim() : '';

      if (!name || !code) {
        res.status(400).json({ error: 'Enter a station name and a station code.' });
        return;
      }
      if (!user || !pass) {
        res.status(400).json({ error: 'Enter the manager username and password.' });
        return;
      }
      if (db.stations.some((s) => (s.user || '').toLowerCase() === user.toLowerCase())) {
        res.status(409).json({ error: 'That username is already used by another station.' });
        return;
      }
      if (db.stations.some((s) => s.code === code)) {
        res.status(409).json({ error: 'That station code is already used.' });
        return;
      }

      const created: StoredStation = {
        id: `s${Date.now().toString(36)}${crypto.randomBytes(2).toString('hex')}`,
        name,
        addr,
        tin,
        mgr,
        phone,
        code,
        user,
        passHash: hashPassword(pass),
      };

      db.stations.push(created);
      if (!db.workspaces[code]) {
        db.workspaces[code] = defaultWorkspace(created);
      }
      await saveDb(db);

      res.status(201).json({
        station: publicStation(created),
        state: {
          stations: db.stations.map(publicStation),
          feeds: buildFeeds(db),
          stationLink: db.stationLink,
        },
      });
    })
  );

  // Update Station
  app.put(
    '/api/admin/stations/:id',
    requireOwner,
    asyncHandler(async (req, res) => {
      const db = await loadDb();
      const id = req.params.id;
      const idx = db.stations.findIndex((s) => s.id === id);
      if (idx === -1) {
        res.status(404).json({ error: 'Station not found.' });
        return;
      }

      const existing = db.stations[idx];
      const body = req.body || {};
      const name = typeof body.name === 'string' ? body.name.trim() : existing.name;
      const addr = typeof body.addr === 'string' ? body.addr.trim() : existing.addr;
      const tin = typeof body.tin === 'string' ? body.tin.trim() : existing.tin;
      const mgr = typeof body.mgr === 'string' ? body.mgr.trim() : existing.mgr;
      const phone = typeof body.phone === 'string' ? body.phone.trim() : existing.phone;
      const code =
        typeof body.code === 'string' ? body.code.trim().toUpperCase() : existing.code;
      const user = typeof body.user === 'string' ? body.user.trim() : existing.user || '';
      const pass = typeof body.pass === 'string' ? body.pass.trim() : '';

      if (!name || !code || !user) {
        res.status(400).json({ error: 'Station name, station code, and username are required.' });
        return;
      }
      if (
        db.stations.some(
          (s, i) => i !== idx && (s.user || '').toLowerCase() === user.toLowerCase()
        )
      ) {
        res.status(409).json({ error: 'That username is already used by another station.' });
        return;
      }
      if (db.stations.some((s, i) => i !== idx && s.code === code)) {
        res.status(409).json({ error: 'That station code is already used.' });
        return;
      }

      const oldCode = existing.code;
      const updatedStation: StoredStation = {
        ...existing,
        name,
        addr,
        tin,
        mgr,
        phone,
        code,
        user,
        passHash: pass ? hashPassword(pass) : existing.passHash,
      };

      db.stations[idx] = updatedStation;
      if (oldCode !== code && db.workspaces[oldCode]) {
        db.workspaces[code] = db.workspaces[oldCode];
        delete db.workspaces[oldCode];
      }
      const ws = db.workspaces[code] || defaultWorkspace(updatedStation);
      ws.config.code = code;
      ws.config.mgr.name = mgr || ws.config.mgr.name;
      ws.config.mgr.phone = phone || ws.config.mgr.phone;
      for (const dayKey of Object.keys(ws.days)) {
        ws.days[dayKey].name = name;
        if (addr) ws.days[dayKey].addr = addr;
        if (tin) ws.days[dayKey].tin = tin;
      }
      ws.updated = Date.now();
      db.workspaces[code] = ws;
      await saveDb(db);

      res.json({
        station: publicStation(updatedStation),
        state: {
          stations: db.stations.map(publicStation),
          feeds: buildFeeds(db),
          stationLink: db.stationLink,
        },
      });
    })
  );

  // Delete Station
  app.delete(
    '/api/admin/stations/:id',
    requireOwner,
    asyncHandler(async (req, res) => {
      const db = await loadDb();
      const idx = db.stations.findIndex((s) => s.id === req.params.id);
      if (idx === -1) {
        res.status(404).json({ error: 'Station not found.' });
        return;
      }
      const [removed] = db.stations.splice(idx, 1);
      if (removed) {
        pruneDeletedStationFromAdmins(db, new Set([removed.id]));
      }
      await saveDb(db);
      res.json({
        stations: db.stations.map(publicStation),
        feeds: buildFeeds(db),
        stationLink: db.stationLink,
      });
    })
  );

  // Import Feed JSON
  app.post(
    '/api/admin/import',
    requireOwner,
    asyncHandler(async (req, res) => {
      const db = await loadDb();
      const feed = req.body as StationFeed | undefined;
      if (!feed || typeof feed.code !== 'string' || !feed.days || typeof feed.days !== 'object') {
        res.status(400).json({ error: 'That file is not a valid station data file.' });
        return;
      }
      const code = feed.code.trim().toUpperCase();
      db.imported[code] = { ...feed, code, updated: feed.updated || Date.now() };
      if (!db.stations.some((s) => s.code === code)) {
        const created: StoredStation = {
          id: `s${Date.now().toString(36)}`,
          name: feed.name || code,
          addr: feed.addr || '',
          tin: feed.tin || '',
          mgr: feed.mgr?.name || '',
          phone: feed.mgr?.phone || '',
          code,
        };
        db.stations.push(created);
      }
      await saveDb(db);
      res.json({
        stations: db.stations.map(publicStation),
        feeds: buildFeeds(db),
        stationLink: db.stationLink,
      });
    })
  );

  // Update Admin Settings
  app.put(
    '/api/admin/settings',
    requireOwner,
    asyncHandler(async (req, res) => {
      const db = await loadDb();
      const link = typeof req.body?.stationLink === 'string' ? req.body.stationLink.trim() : '';
      db.stationLink = link || '/';
      await saveDb(db);
      res.json({ stationLink: db.stationLink });
    })
  );

  // Demo Load
  app.post(
    '/api/admin/demo/load',
    requireOwner,
    asyncHandler(async (_req, res) => {
      const db = await loadDb();
      const demoPassHash = hashPassword('1234');

      if (!db.stations.some((s) => s.code === 'STN-1')) {
        const mine: StoredStation = {
          id: 's_live1',
          name: 'Mine Station',
          addr: 'Sto. Niño Guagua, Pampanga',
          tin: '000-000-000-0000',
          mgr: 'Ariel D. Canoy',
          phone: '',
          code: 'STN-1',
          user: 'mine',
          passHash: demoPassHash,
        };
        db.stations.unshift(mine);
        if (!db.workspaces['STN-1']) {
          db.workspaces['STN-1'] = defaultWorkspace(mine);
        }
      }

      DEMO_STATIONS.forEach((x, idx) => {
        const [code, name, addr, mgr] = x;
        const demoFeed = createDemoFeed(code, name, addr, mgr, idx + 1);
        db.imported[code] = demoFeed;
        if (!db.stations.some((s) => s.code === code)) {
          const st: StoredStation = {
            id: `d${idx + 1}`,
            name,
            addr,
            tin: `000-000-${101 + idx}-0000`,
            mgr,
            phone: '',
            code,
            user: `demo${idx + 1}`,
            passHash: demoPassHash,
          };
          db.stations.push(st);
          db.workspaces[code] = {
            config: {
              code,
              cap: 10000,
              cashiers: [`Cashier ${idx + 1}`],
              drivers: [`Driver ${idx + 1}`],
              customers: ['Charge customer'],
              mgr: { name: mgr, pos: 'Manager', phone: '', email: '' },
              soa: [],
              prices: [{ d: todayKey(), Diesel: 124.9, Unleaded: 90, Super: 91 }],
            },
            days: demoFeed.days,
            updated: demoFeed.updated || Date.now(),
            demo: true,
          };
        }
      });

      await saveDb(db);
      res.json({
        stations: db.stations.map(publicStation),
        feeds: buildFeeds(db),
        stationLink: db.stationLink,
      });
    })
  );

  // Demo Clear
  app.post(
    '/api/admin/demo/clear',
    requireOwner,
    asyncHandler(async (_req, res) => {
      const db = await loadDb();
      const demoCodes = new Set(
        Object.keys(db.imported).filter((c) => db.imported[c]?.demo)
      );
      for (const c of demoCodes) {
        delete db.imported[c];
        if (db.workspaces[c]?.demo) {
          delete db.workspaces[c];
        }
      }
      const removedIds = new Set(
        db.stations.filter((s) => demoCodes.has(s.code)).map((s) => s.id)
      );
      db.stations = db.stations.filter((s) => !demoCodes.has(s.code));
      pruneDeletedStationFromAdmins(db, removedIds);
      await saveDb(db);
      res.json({
        stations: db.stations.map(publicStation),
        feeds: buildFeeds(db),
        stationLink: db.stationLink,
      });
    })
  );

  /* ---------- Station Manager Endpoints ---------- */
  app.post(
    '/api/station/login',
    asyncHandler(async (req, res) => {
      const db = await loadDb();
      const username = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';

      if (!db.stations.length) {
        res.status(400).json({
          error: 'No station accounts yet. Ask the owner to create one in Toink Admin.',
        });
        return;
      }

      const station = db.stations.find(
        (s) => (s.user || '').toLowerCase() === username && s.passHash
      );
      if (!station || !station.passHash || !verifyPassword(password, station.passHash)) {
        res.status(401).json({ error: 'Wrong username or password.' });
        return;
      }

      const token = signToken({
        role: 'station',
        stationId: station.id,
        code: station.code,
        user: station.user,
        exp: Date.now() + TOKEN_TTL_MS,
      });

      res.json({
        token,
        station: publicStation(station),
      });
    })
  );

  app.get('/api/auth/check', (req, res) => {
    const token = extractBearer(req);
    const payload = token ? verifyToken(token) : null;
    if (!payload) {
      res.status(401).json({ error: 'Session expired or logged out. Please sign in again.' });
      return;
    }
    res.json({ ok: true, role: payload.role, exp: payload.exp });
  });

  app.get(
    '/api/station/session',
    requireStation,
    asyncHandler(async (req: StationRequest, res) => {
      const db = await loadDb();
      const auth = req.stationAuth!;
      const station = db.stations.find((s) => s.id === auth.stationId);
      if (!station) {
        res.status(401).json({ error: 'Station account no longer exists.' });
        return;
      }
      res.json({ ok: true, exp: auth.exp });
    })
  );

  app.get(
    '/api/station/workspace',
    requireStation,
    asyncHandler(async (req: StationRequest, res) => {
      const db = await loadDb();
      const auth = req.stationAuth!;
      const station = db.stations.find((s) => s.id === auth.stationId);
      if (!station) {
        res.status(401).json({ error: 'Station account no longer exists.' });
        return;
      }

      let ws = db.workspaces[station.code];
      if (!ws) {
        ws = defaultWorkspace(station);
        if (db.imported[station.code]?.days) {
          ws.days = db.imported[station.code].days;
        }
        await saveStationWorkspace(station.code, ws);
      }

      // Keep station identity authoritative from Admin
      ws.config.code = station.code;
      if (station.mgr && !ws.config.mgr.name) {
        ws.config.mgr.name = station.mgr;
      }

      const keys = Object.keys(ws.days).sort((a, b) => {
        const [da, na = '1'] = a.split('#');
        const [db, nb = '1'] = b.split('#');
        if (da !== db) return da.localeCompare(db);
        return (Number(na) || 1) - (Number(nb) || 1);
      });
      const today = todayKey();
      const todayKeys = keys.filter((k) => k === today || k.startsWith(`${today}#`));
      const activeDate = todayKeys.length
        ? todayKeys[todayKeys.length - 1]
        : keys[keys.length - 1] || today;

      const isStationGmailDb = (code: string): boolean => {
        if (db.stationGmailRules && typeof db.stationGmailRules[code] === 'boolean') {
          return db.stationGmailRules[code];
        }
        return db.gmailUseDatabase !== false;
      };
      const gmailUseDatabase = isStationGmailDb(station.code);
      const linkedGmail = (ws.config.linkedGmail || '').trim();
      const devMessages =
        gmailUseDatabase && linkedGmail
          ? (db.devMessages || [])
              .filter(
                (m) =>
                  m.targetMode === 'all' ||
                  (m.targetMode === 'one' && m.targetCode === station.code)
              )
              .sort((a, b) => b.createdAt - a.createdAt)
          : [];

      res.json({
        station: publicStation(station),
        config: ws.config,
        days: ws.days,
        activeDate,
        updated: ws.updated,
        devMessages,
        gmailUseDatabase,
      });
    })
  );

  app.put(
    '/api/station/workspace',
    requireStation,
    asyncHandler(async (req: StationRequest, res) => {
      const db = await loadDb();
      const auth = req.stationAuth!;
      const station = db.stations.find((s) => s.id === auth.stationId);
      if (!station) {
        res.status(401).json({ error: 'Station account no longer exists.' });
        return;
      }

      const body = req.body || {};
      const existing = db.workspaces[station.code] || defaultWorkspace(station);
      let nextConfig =
        body.config && typeof body.config === 'object'
          ? {
              ...existing.config,
              ...body.config,
              code: station.code,
            }
          : existing.config;

      const stationUsesDb =
        db.stationGmailRules && typeof db.stationGmailRules[station.code] === 'boolean'
          ? db.stationGmailRules[station.code]
          : db.gmailUseDatabase !== false;
      if (!stationUsesDb) {
        nextConfig = { ...nextConfig, linkedGmail: existing.config.linkedGmail || '' };
      } else if (typeof nextConfig.linkedGmail === 'string') {
        const cleanGmail = nextConfig.linkedGmail.trim();
        if (cleanGmail && !isValidEmail(cleanGmail)) {
          res.status(400).json({ error: 'Enter a valid Gmail address in Station Settings.' });
          return;
        }
        nextConfig = { ...nextConfig, linkedGmail: cleanGmail };
      }

      const nextDays: Record<string, DailyReport> =
        body.days && typeof body.days === 'object' ? body.days : existing.days;

      // Enforce Admin's authoritative station name/address/tin on every report
      for (const key of Object.keys(nextDays)) {
        if (nextDays[key]) {
          nextDays[key].name = station.name;
          if (station.addr) nextDays[key].addr = station.addr;
          if (station.tin) nextDays[key].tin = station.tin;
        }
      }

      const updated = Date.now();
      const ws: StoredWorkspace = {
        config: nextConfig,
        days: nextDays,
        updated,
        demo: existing.demo,
      };
      await saveStationWorkspace(station.code, ws);

      res.json({
        ok: true,
        updated,
      });
    })
  );

  /* ---------- Toink Developer Endpoints ---------- */
  app.get(
    '/api/developer/status',
    asyncHandler(async (req, res) => {
      const db = await loadDb();
      const envPass = (process.env.DEV_PASSCODE || '').trim();
      const token = extractBearer(req);
      const payload = token ? verifyToken(token) : null;
      res.json({
        needsSetup: !envPass && !db.devHash,
        envConfigured: Boolean(envPass),
        authenticated: Boolean(payload && payload.role === 'developer'),
      });
    })
  );

  app.post(
    '/api/developer/setup',
    asyncHandler(async (req, res) => {
      const db = await loadDb();
      const envPass = (process.env.DEV_PASSCODE || '').trim();
      if (envPass || db.devHash) {
        res.status(409).json({ error: 'Developer passcode is already configured.' });
        return;
      }
      const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
      if (passcode.length < 4) {
        res.status(400).json({ error: 'Choose a developer passcode of at least 4 characters.' });
        return;
      }
      db.devHash = hashPassword(passcode);
      await saveDb(db);
      const token = signToken({ role: 'developer', exp: Date.now() + TOKEN_TTL_MS });
      res.json({ token });
    })
  );

  app.post(
    '/api/developer/login',
    asyncHandler(async (req, res) => {
      const db = await loadDb();
      const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
      if (!passcode) {
        res.status(400).json({ error: 'Enter the developer passcode.' });
        return;
      }

      const envPass = (process.env.DEV_PASSCODE || '').trim();
      let valid = false;
      if (envPass) {
        valid = constantTimeEquals(passcode, envPass);
      } else if (db.devHash) {
        valid = verifyPassword(passcode, db.devHash);
      } else {
        res.status(400).json({ error: 'Developer passcode has not been set up yet.' });
        return;
      }

      if (!valid) {
        res.status(401).json({ error: 'Incorrect developer passcode.' });
        return;
      }

      const token = signToken({ role: 'developer', exp: Date.now() + TOKEN_TTL_MS });
      res.json({ token });
    })
  );

  app.get(
    '/api/developer/overview',
    requireDeveloper,
    asyncHandler(async (_req, res) => {
      const db = await loadDb();
      const isStationGmailDb = (code: string): boolean => {
        if (db.stationGmailRules && typeof db.stationGmailRules[code] === 'boolean') {
          return db.stationGmailRules[code];
        }
        return db.gmailUseDatabase !== false;
      };
      const adminConfigured = Boolean((process.env.ADMIN_PASSCODE || '').trim() || db.adminHash);
      const uniqueCashiers = new Set<string>();
      let totalReports = 0;

      const stationSummaries: DeveloperStationSummary[] = db.stations.map((s) => {
        const ws = db.workspaces[s.code];
        const stationUseDb = isStationGmailDb(s.code);
        const linkedGmail = stationUseDb ? (ws?.config?.linkedGmail || '').trim() : '';
        const cfgCashiers = Array.isArray(ws?.config?.cashiers) ? ws.config.cashiers : [];
        const daysObj = ws?.days || {};
        const dayEntries = Object.values(daysObj);
        totalReports += dayEntries.length;

        for (const c of cfgCashiers) {
          const clean = (c || '').trim().toLowerCase();
          if (clean) uniqueCashiers.add(clean);
        }
        for (const rep of dayEntries) {
          const clean = (rep?.cashier || '').trim().toLowerCase();
          if (clean) uniqueCashiers.add(clean);
        }

        return {
          id: s.id,
          code: s.code,
          name: s.name,
          mgr: ws?.config?.mgr?.name || s.mgr || '',
          user: s.user || '',
          linkedGmail,
          cashierCount: cfgCashiers.length,
          driverCount: Array.isArray(ws?.config?.drivers) ? ws.config.drivers.length : 0,
          reportCount: dayEntries.length,
          demo: Boolean(ws?.demo),
          updated: ws?.updated,
          gmailUseDatabase: stationUseDb,
        };
      });

      const anyDbEnabled =
        stationSummaries.length === 0
          ? db.gmailUseDatabase !== false
          : stationSummaries.some((s) => s.gmailUseDatabase !== false);
      const stationAccounts = db.stations.filter((s) => Boolean((s.user || '').trim())).length;
      const linkedGmails = stationSummaries.filter((s) => Boolean(s.linkedGmail)).length;

      const validStationIds = new Set(db.stations.map((s) => s.id));
      const publicAdmins: DeveloperAdminAccount[] = [...(db.admins || [])]
        .sort((a, b) => b.createdAt - a.createdAt)
        .map((a) => ({
          id: a.id,
          businessName: a.businessName,
          username: a.username,
          createdAt: a.createdAt,
          stationIds: Array.isArray(a.stationIds)
            ? a.stationIds.filter((sid) => validStationIds.has(sid))
            : [],
        }));

      res.json({
        counts: {
          admins: (adminConfigured ? 1 : 0) + publicAdmins.length,
          stations: db.stations.length,
          stationAccounts,
          cashiers: uniqueCashiers.size,
          users: stationAccounts + uniqueCashiers.size,
          linkedGmails,
          reports: totalReports,
        },
        developerGmail: anyDbEnabled ? db.developerGmail || '' : '',
        gmailUseDatabase: anyDbEnabled,
        stations: stationSummaries,
        admins: publicAdmins,
        messages: anyDbEnabled
          ? [...(db.devMessages || [])].sort((a, b) => b.createdAt - a.createdAt)
          : [],
      });
    })
  );

  app.put(
    '/api/developer/rules',
    requireDeveloper,
    asyncHandler(async (req, res) => {
      if (typeof req.body?.gmailUseDatabase !== 'boolean') {
        res.status(400).json({ error: 'Specify gmailUseDatabase as true or false.' });
        return;
      }
      const db = await loadDb();
      db.gmailUseDatabase = req.body.gmailUseDatabase;
      await saveDb(db);
      res.json({ ok: true, gmailUseDatabase: db.gmailUseDatabase });
    })
  );

  app.put(
    '/api/developer/station-rule',
    requireDeveloper,
    asyncHandler(async (req, res) => {
      const code =
        typeof req.body?.code === 'string' ? req.body.code.trim().toUpperCase() : '';
      if (!code || typeof req.body?.gmailUseDatabase !== 'boolean') {
        res.status(400).json({ error: 'Specify station code and gmailUseDatabase boolean.' });
        return;
      }
      const db = await loadDb();
      const station = db.stations.find((s) => s.code === code);
      if (!station) {
        res.status(404).json({ error: 'Station not found.' });
        return;
      }
      db.stationGmailRules = {
        ...(db.stationGmailRules || {}),
        [station.code]: req.body.gmailUseDatabase,
      };
      if (db.stations.length <= 1) {
        db.gmailUseDatabase = req.body.gmailUseDatabase;
      }
      await saveDb(db);
      res.json({
        ok: true,
        code: station.code,
        gmailUseDatabase: req.body.gmailUseDatabase,
      });
    })
  );

  app.put(
    '/api/developer/gmail',
    requireDeveloper,
    asyncHandler(async (req, res) => {
      const db = await loadDb();
      const raw = typeof req.body?.gmail === 'string' ? req.body.gmail.trim() : '';
      if (raw && !isValidEmail(raw)) {
        res.status(400).json({ error: 'Enter a valid Gmail address.' });
        return;
      }
      db.developerGmail = raw;
      await saveDb(db);
      res.json({ ok: true, developerGmail: db.developerGmail });
    })
  );

  app.post(
    '/api/developer/messages',
    requireDeveloper,
    asyncHandler(async (req, res) => {
      const db = await loadDb();
      const isStationGmailDb = (code: string): boolean => {
        if (db.stationGmailRules && typeof db.stationGmailRules[code] === 'boolean') {
          return db.stationGmailRules[code];
        }
        return db.gmailUseDatabase !== false;
      };
      const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : '';
      const bodyText = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
      const targetMode = req.body?.targetMode === 'one' ? 'one' : 'all';
      const targetCode =
        typeof req.body?.targetCode === 'string' ? req.body.targetCode.trim().toUpperCase() : '';

      if (!subject) {
        res.status(400).json({ error: 'Enter a message subject.' });
        return;
      }
      if (!bodyText) {
        res.status(400).json({ error: 'Enter a message body.' });
        return;
      }
      if (subject.length > 160 || bodyText.length > 4000) {
        res.status(400).json({ error: 'Message exceeds maximum allowed length.' });
        return;
      }

      const linkedStations = db.stations
        .filter((s) => isStationGmailDb(s.code))
        .map((s) => ({
          station: s,
          gmail: (db.workspaces[s.code]?.config?.linkedGmail || '').trim(),
        }))
        .filter((item) => Boolean(item.gmail));

      if (linkedStations.length === 0) {
        res.status(400).json({
          error: 'No Database-mode stations have a linked Gmail account yet.',
        });
        return;
      }

      let message: DeveloperMessage;
      if (targetMode === 'one') {
        const match = linkedStations.find((item) => item.station.code === targetCode);
        if (!match) {
          res.status(400).json({
            error: 'Selected station does not have a Database-linked Gmail account.',
          });
          return;
        }
        message = {
          id: `dm${Date.now().toString(36)}${crypto.randomBytes(2).toString('hex')}`,
          subject,
          body: bodyText,
          targetMode: 'one',
          targetCode: match.station.code,
          targetName: match.station.name,
          targetGmail: match.gmail,
          senderGmail: db.developerGmail || undefined,
          createdAt: Date.now(),
        };
      } else {
        message = {
          id: `dm${Date.now().toString(36)}${crypto.randomBytes(2).toString('hex')}`,
          subject,
          body: bodyText,
          targetMode: 'all',
          senderGmail: db.developerGmail || undefined,
          createdAt: Date.now(),
        };
      }

      db.devMessages = [message, ...(db.devMessages || [])].slice(0, 200);
      await saveDb(db);
      res.status(201).json({ ok: true, message });
    })
  );

  app.delete(
    '/api/developer/messages/:id',
    requireDeveloper,
    asyncHandler(async (req, res) => {
      const db = await loadDb();
      const id = String(req.params.id || '').trim();
      const before = (db.devMessages || []).length;
      db.devMessages = (db.devMessages || []).filter((m) => m.id !== id);
      if (db.devMessages.length !== before) {
        await saveDb(db);
      }
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/developer/admins',
    requireDeveloper,
    asyncHandler(async (req, res) => {
      const businessName =
        typeof req.body?.businessName === 'string' ? req.body.businessName.trim() : '';
      const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';

      if (!businessName) {
        res.status(400).json({ error: 'Enter the name of the business.' });
        return;
      }
      if (!username) {
        res.status(400).json({ error: 'Enter a username for the admin.' });
        return;
      }
      if (businessName.length > 120 || username.length > 80) {
        res.status(400).json({ error: 'Business name or username is too long.' });
        return;
      }
      if (password.length < 4) {
        res.status(400).json({ error: 'Choose a password of at least 4 characters.' });
        return;
      }

      const db = await loadDb();
      const duplicate = (db.admins || []).some(
        (a) => a.username.toLowerCase() === username.toLowerCase()
      );
      if (duplicate) {
        res.status(409).json({ error: 'That username is already used by another admin.' });
        return;
      }

      const created: StoredAdminAccount = {
        id: `adm${Date.now().toString(36)}${crypto.randomBytes(2).toString('hex')}`,
        businessName,
        username,
        passHash: hashPassword(password),
        createdAt: Date.now(),
        stationIds: [],
      };

      db.admins = [created, ...(db.admins || [])];
      await saveDb(db);

      const publicAdmin: DeveloperAdminAccount = {
        id: created.id,
        businessName: created.businessName,
        username: created.username,
        createdAt: created.createdAt,
        stationIds: [],
      };
      res.status(201).json({ ok: true, admin: publicAdmin });
    })
  );

  app.post(
    '/api/developer/admins/:id/stations',
    requireDeveloper,
    asyncHandler(async (req, res) => {
      const adminId = String(req.params.id || '').trim();
      const stationId =
        typeof req.body?.stationId === 'string' ? req.body.stationId.trim() : '';
      if (!stationId) {
        res.status(400).json({ error: 'Select a station to assign.' });
        return;
      }

      const db = await loadDb();
      const adm = (db.admins || []).find((a) => a.id === adminId);
      if (!adm) {
        res.status(404).json({ error: 'Admin account not found.' });
        return;
      }
      const station = db.stations.find((s) => s.id === stationId);
      if (!station) {
        res.status(404).json({ error: 'Selected station was not found.' });
        return;
      }

      const current = Array.isArray(adm.stationIds) ? adm.stationIds : [];
      if (!current.includes(station.id)) {
        adm.stationIds = [...current, station.id];
        await saveDb(db);
      }
      res.json({ ok: true, stationIds: adm.stationIds || [] });
    })
  );

  app.delete(
    '/api/developer/admins/:id/stations/:stationId',
    requireDeveloper,
    asyncHandler(async (req, res) => {
      const adminId = String(req.params.id || '').trim();
      const stationId = String(req.params.stationId || '').trim();
      const db = await loadDb();
      const adm = (db.admins || []).find((a) => a.id === adminId);
      if (!adm) {
        res.status(404).json({ error: 'Admin account not found.' });
        return;
      }
      const current = Array.isArray(adm.stationIds) ? adm.stationIds : [];
      const next = current.filter((sid) => sid !== stationId);
      if (next.length !== current.length) {
        adm.stationIds = next;
        await saveDb(db);
      }
      res.json({ ok: true, stationIds: adm.stationIds || [] });
    })
  );

  app.delete(
    '/api/developer/admins/:id',
    requireDeveloper,
    asyncHandler(async (req, res) => {
      const db = await loadDb();
      const id = String(req.params.id || '').trim();
      const before = (db.admins || []).length;
      db.admins = (db.admins || []).filter((a) => a.id !== id);
      if (db.admins.length !== before) {
        await saveDb(db);
      }
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/developer/stations',
    requireDeveloper,
    asyncHandler(async (req, res) => {
      const businessName =
        typeof req.body?.businessName === 'string' ? req.body.businessName.trim() : '';
      const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';

      if (!businessName) {
        res.status(400).json({ error: 'Enter the name of the business.' });
        return;
      }
      if (!username) {
        res.status(400).json({ error: 'Enter a username for the station.' });
        return;
      }
      if (businessName.length > 120 || username.length > 80) {
        res.status(400).json({ error: 'Business name or username is too long.' });
        return;
      }
      if (password.length < 4) {
        res.status(400).json({ error: 'Choose a password of at least 4 characters.' });
        return;
      }

      const db = await loadDb();
      const duplicate = db.stations.some(
        (s) => (s.user || '').toLowerCase() === username.toLowerCase()
      );
      if (duplicate) {
        res.status(409).json({ error: 'That username is already used by another station.' });
        return;
      }

      const code = nextStationCode(db.stations);
      const created: StoredStation = {
        id: `s${Date.now().toString(36)}${crypto.randomBytes(2).toString('hex')}`,
        name: businessName,
        addr: '',
        tin: '',
        mgr: '',
        phone: '',
        code,
        user: username,
        passHash: hashPassword(password),
      };

      db.stations.push(created);
      if (!db.workspaces[code]) {
        db.workspaces[code] = defaultWorkspace(created);
      }
      await saveDb(db);

      res.status(201).json({ ok: true, station: publicStation(created) });
    })
  );

  app.delete(
    '/api/developer/stations/:id',
    requireDeveloper,
    asyncHandler(async (req, res) => {
      const db = await loadDb();
      const id = String(req.params.id || '').trim();
      const before = db.stations.length;
      db.stations = db.stations.filter((s) => s.id !== id);
      if (db.stations.length !== before) {
        pruneDeletedStationFromAdmins(db, new Set([id]));
        await saveDb(db);
      }
      res.json({ ok: true });
    })
  );

  app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('API request error:', err);
    res.status(500).json({ error: 'Storage request failed. Please try again.' });
  });

  /* ---------- Vite / Static Frontend Serving ---------- */
  if (process.env.NODE_ENV !== 'production') {
    const vitePromise = import('vite').then(({ createServer: createViteServer }) =>
      createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      })
    );
    app.use(async (req, res, next) => {
      try {
        const vite = await vitePromise;
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Toink full-stack server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
