import { neon } from '@neondatabase/serverless';
import type { NeonQueryFunction } from '@neondatabase/serverless';
import {
  loadDb,
  saveDb,
  saveStationWorkspace,
  setActiveDbUrl,
  type DatabaseSchema,
  type StoredStation,
  type StoredWorkspace,
} from './db/workerStorage.ts';
import {
  calcReport,
  dateKey,
  nextStationCode,
  todayKey,
} from './lib/toinkEngine.ts';
import type {
  DailyReport,
  DeveloperAdminAccount,
  DeveloperMessage,
  DeveloperStationSummary,
  FuelProduct,
  OilEntry,
  Station,
  StationFeed,
} from './types/toink.ts';
import { FUEL_PRODUCTS } from './types/toink.ts';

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

const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

function asyncHandler(
  fn: (req: Request, ctx: Ctx) => Promise<Response>
) {
  return async (req: Request, ctx: Ctx): Promise<Response> => {
    try {
      return await fn(req, ctx);
    } catch (err) {
      console.error('API error:', err);
      return json({ error: 'Storage request failed. Please try again.' }, 500);
    }
  };
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlDecode(str: string): Uint8Array {
  str = str.replace(/-/g, '+').replace(/_/g, '/');
  while (str.length % 4) str += '=';
  const binary = atob(str);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function hashPassword(plain: string): Promise<string> {
  const salt = Array.from(crypto.getRandomValues(new Uint8Array(16)))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
  const encoder = new TextEncoder();
  const data = encoder.encode(salt + plain);
  const hash = await crypto.subtle.digest('SHA-256', data);
  const hexHash = Array.from(new Uint8Array(hash))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
  return `${salt}:${hexHash}`;
}

async function verifyPassword(plain: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, hexHash] = parts;
  if (!salt || !hexHash) return false;
  const encoder = new TextEncoder();
  const data = encoder.encode(salt + plain);
  const hash = await crypto.subtle.digest('SHA-256', data);
  const actualHex = Array.from(new Uint8Array(hash))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
  return actualHex === hexHash;
}

function constantTimeEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return result === 0;
}

async function signToken(payload: TokenPayload, secret: string): Promise<string> {
  const encoder = new TextEncoder();
  const encoded = base64UrlEncode(encoder.encode(JSON.stringify(payload)));
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(encoded));
  const sigB64 = base64UrlEncode(new Uint8Array(sig));
  return `${encoded}.${sigB64}`;
}

async function verifyToken(token: string, secret: string): Promise<TokenPayload | null> {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify']
  );
  const sigBytes = base64UrlDecode(sig);
  const valid = await crypto.subtle.verify('HMAC', key, sigBytes, encoder.encode(encoded));
  if (!valid) return null;
  try {
    const decoded = base64UrlDecode(encoded);
    const text = new TextDecoder().decode(decoded);
    const parsed = JSON.parse(text) as TokenPayload;
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function extractBearer(req: Request): string | null {
  const header = req.headers.get('authorization');
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice(7).trim() || null;
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
  });
}

async function readBody(req: Request): Promise<any> {
  const ct = req.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    return req.json();
  }
  return null;
}

interface Ctx {
  env: Env;
  sql: NeonQueryFunction<false, false>;
  db: DatabaseSchema;
  secret: string;
}

interface Env {
  DATABASE_URL?: string;
  ADMIN_PASSCODE?: string;
  DEV_PASSCODE?: string;
  SESSION_SECRET?: string;
}

let cachedSql: NeonQueryFunction<false, false> | null = null;
let cachedUrl: string | null = null;

function getSql(env: Env): NeonQueryFunction<false, false> {
  const url = env.DATABASE_URL || '';
  if (!url) throw new Error('DATABASE_URL is not configured.');
  if (!cachedSql || cachedUrl !== url) {
    cachedUrl = url;
    cachedSql = neon(url);
  }
  return cachedSql;
}

async function loadDbWithSql(sql: NeonQueryFunction<false, false>): Promise<DatabaseSchema> {
  return loadDb();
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
  const price: Record<FuelProduct, number> = { Diesel: 124.9, Unleaded: 90, Super: 91 };
  const layout: FuelProduct[] = [
    'Diesel', 'Diesel', 'Super', 'Super', 'Super', 'Super',
    'Unleaded', 'Unleaded', 'Unleaded', 'Unleaded',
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
      return { p, o: Math.round(o * 100) / 100, c: Math.round(c * 100) / 100, pr: price[p], sl: 0 };
    });
    const sold: Record<FuelProduct, number> = { Diesel: 0, Unleaded: 0, Super: 0 };
    pumps.forEach((p) => { sold[p.p] += Number(p.c) - p.o; });
    const stock = {} as Record<FuelProduct, { b: number; a: number; e: number }>;
    FUEL_PRODUCTS.forEach((p) => {
      const b = tank[p];
      const add = b < 3500 ? 3000 : 0;
      const e = b + add - sold[p] - (rand() - 0.5) * 8;
      stock[p] = { b: Math.round(b), a: add, e: Math.round(e) };
      tank[p] = Math.round(e);
    });
    const oo: OilEntry[] = oils.map((o) => {
      const q = Math.floor(rand() * 4);
      const row: OilEntry = { n: o.n, b: o.b, a: 0, q, cq: 0, pr: o.pr };
      o.b = Math.max(5, o.b - q);
      return row;
    });
    const report: DailyReport = {
      name, addr, tin: `000-000-${100 + seed}-0000`, cashier: `Cashier ${seed}`, shift: 'First',
      date: k, prep: mgr, pumps, remit: [], recv: [], other: [], disbL: [], chargeL: [], oils: oo,
      stock, disch: [], nightOS: 0, services: 0,
    };
    if (rand() < 0.5) {
      report.recv = [{ d: k, t: '4:10 PM', cn: report.cashier, a: Math.round(200 + rand() * 2000), m: 'Collection' }];
    }
    if (rand() < 0.6) {
      const amount = Math.round(150 + rand() * 600);
      report.disbL = [{ d: k, t: '2:30 PM', cn: report.cashier, items: [{ n: 'Supplies', q: 1, u: 'PCS', p: amount, dc: 0, a: amount }], a: amount }];
    }
    if (rand() < 0.4) {
      const a = Math.round((1500 + rand() * 4000) * 100) / 100;
      report.chargeL = [{ d: k, cu: 'Charge customer', inv: String(1000 + n), q: Math.round((a / 124.9) * 100) / 100, pt: 'Diesel @ 124.90', a, cn: report.cashier, t: '1:00 PM' }];
    }
    if (stock.Diesel.a || stock.Super.a || stock.Unleaded.a) {
      FUEL_PRODUCTS.forEach((p) => {
        if (stock[p].a) {
          report.disch!.push({ p, q: stock[p].a, c: p === 'Diesel' ? 118 : p === 'Super' ? 86 : 85, dr: `Driver ${seed}` });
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
  return { code, name, addr, mgr: { name: mgr }, cap: 10000, updated: Date.now() - seed * 600000, days, demo: true };
}

const DEMO_STATIONS: [string, string, string, string][] = [
  ['DEMO-1', 'Toink Fuel Station - Guagua', 'Sto. Niño, Guagua, Pampanga', 'Ariel Canoy'],
  ['DEMO-2', 'Toink Fuel Station - Lubao', 'Lubao, Pampanga', 'Maria Santos'],
  ['DEMO-3', 'Toink Fuel Station - Sasmuan', 'Sasmuan, Pampanga', 'Jose Reyes'],
  ['DEMO-4', 'Toink Fuel Station - Porac', 'Porac, Pampanga', 'Liza Bautista'],
  ['DEMO-5', 'Toink Fuel Station - Floridablanca', 'Floridablanca, Pampanga', 'Ramon Cruz'],
];

function pruneDeletedStationFromAdmins(db: DatabaseSchema, removedIds: Set<string>): void {
  if (removedIds.size === 0) return;
  for (const adm of db.admins || []) {
    if (Array.isArray(adm.stationIds)) {
      adm.stationIds = adm.stationIds.filter((sid) => !removedIds.has(sid));
    }
  }
}

/* ---------- Router ---------- */
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;

    const secret = env.SESSION_SECRET || crypto.randomUUID();

    setActiveDbUrl(env.DATABASE_URL || '');

    let sql: NeonQueryFunction<false, false>;
    try {
      sql = getSql(env);
    } catch {
      if (path.startsWith('/api/')) {
        return json({ error: 'DATABASE_URL is not configured.' }, 500);
      }
      return new Response('Not found', { status: 404 });
    }

    const ctx: Ctx = { env, sql, db: await loadDb(), secret };

    const db = ctx.db;

    // CORS preflight
    if (method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        },
      });
    }

    // Health
    if (path === '/api/admin/status' && method === 'GET') {
      const token = extractBearer(request);
      const payload = token ? await await verifyToken(token, secret) : null;
      const envPass = (env.ADMIN_PASSCODE || '').trim();
      let authenticated = Boolean(payload && payload.role === 'admin');
      if (authenticated && payload && payload.isOwner === false && payload.adminId) {
        authenticated = (db.admins || []).some((a) => a.id === payload.adminId);
      }
      return json({
        needsSetup: !envPass && !db.adminHash,
        envConfigured: Boolean(envPass),
        hasAdminAccounts: (db.admins || []).length > 0,
        authenticated,
      });
    }

    // === ADMIN ROUTES ===
    if (path === '/api/admin/setup' && method === 'POST') {
      const envPass = (env.ADMIN_PASSCODE || '').trim();
      if (envPass || db.adminHash) {
        return json({ error: 'Admin passcode is already configured.' }, 409);
      }
      const body = await readBody(request);
      const passcode = typeof body?.passcode === 'string' ? body.passcode.trim() : '';
      if (passcode.length < 4) {
        return json({ error: 'Choose an owner passcode of at least 4 characters.' }, 400);
      }
      db.adminHash = await hashPassword(passcode);
      await saveDb(db);
      const token = await signToken({ role: 'admin', isOwner: true, exp: Date.now() + TOKEN_TTL_MS }, secret);
      return json({ token });
    }

    if (path === '/api/admin/login' && method === 'POST') {
      const body = await readBody(request);
      const username = typeof body?.username === 'string' ? body.username.trim() : '';
      const password = typeof body?.password === 'string' ? body.password : '';
      if (username || password) {
        if (!username || !password) {
          return json({ error: 'Enter both admin username and password.' }, 400);
        }
        const match = (db.admins || []).find((a) => a.username.toLowerCase() === username.toLowerCase());
        if (!match || !(await verifyPassword(password, match.passHash))) {
          return json({ error: 'Incorrect admin username or password.' }, 401);
        }
        const token = await signToken({ role: 'admin', adminId: match.id, isOwner: false, user: match.username, exp: Date.now() + TOKEN_TTL_MS }, secret);
        return json({ token });
      }
      const passcode = typeof body?.passcode === 'string' ? body.passcode.trim() : '';
      if (!passcode) {
        return json({ error: 'Enter the owner passcode.' }, 400);
      }
      const envPass = (env.ADMIN_PASSCODE || '').trim();
      let valid = false;
      if (envPass) {
        valid = constantTimeEquals(passcode, envPass);
      } else if (db.adminHash) {
        valid = await verifyPassword(passcode, db.adminHash);
      } else {
        return json({ error: 'Owner passcode has not been set up yet.' }, 400);
      }
      if (!valid) {
        return json({ error: 'Incorrect owner passcode.' }, 401);
      }
      const token = await signToken({ role: 'admin', isOwner: true, exp: Date.now() + TOKEN_TTL_MS }, secret);
      return json({ token });
    }

    if (path === '/api/admin/state' && method === 'GET') {
      const token = extractBearer(request);
      const payload = token ? await await verifyToken(token, secret) : null;
      if (!payload || payload.role !== 'admin') {
        return json({ error: 'Invalid or expired admin session.' }, 401);
      }
      const isOwner = payload.isOwner !== false;
      if (!isOwner && payload.adminId) {
        const adm = (db.admins || []).find((a) => a.id === payload.adminId);
        if (!adm) {
          return json({ error: 'Admin account no longer exists.' }, 401);
        }
        const assignedSet = new Set(Array.isArray(adm.stationIds) ? adm.stationIds : []);
        const scopedStations = db.stations.filter((s) => assignedSet.has(s.id));
        const scopedCodes = new Set(scopedStations.map((s) => s.code));
        const allFeeds = buildFeeds(db);
        const scopedFeeds: Record<string, StationFeed> = {};
        for (const [code, feed] of Object.entries(allFeeds)) {
          if (scopedCodes.has(code)) scopedFeeds[code] = feed;
        }
        return json({
          stations: scopedStations.map(publicStation),
          feeds: scopedFeeds,
          stationLink: db.stationLink,
          adminProfile: { id: adm.id, businessName: adm.businessName, username: adm.username, isOwner: false, stationIds: scopedStations.map((s) => s.id) },
        });
      }
      return json({
        stations: db.stations.map(publicStation),
        feeds: buildFeeds(db),
        stationLink: db.stationLink,
        adminProfile: { businessName: 'Owner Console', isOwner: true },
      });
    }

    if (path === '/api/admin/stations' && method === 'POST') {
      const token = extractBearer(request);
      const payload = token ? await verifyToken(token, secret) : null;
      if (!payload || payload.role !== 'admin' || !payload.isOwner) {
        return json({ error: 'Owner authentication required.' }, 401);
      }
      const body = await readBody(request);
      const name = typeof body?.name === 'string' ? body.name.trim() : '';
      const addr = typeof body?.addr === 'string' ? body.addr.trim() : '';
      const tin = typeof body?.tin === 'string' ? body.tin.trim() : '';
      const mgr = typeof body?.mgr === 'string' ? body.mgr.trim() : '';
      const phone = typeof body?.phone === 'string' ? body.phone.trim() : '';
      const code = typeof body?.code === 'string' ? body.code.trim().toUpperCase() : '';
      const user = typeof body?.user === 'string' ? body.user.trim() : '';
      const pass = typeof body?.pass === 'string' ? body.pass.trim() : '';
      if (!name || !code) {
        return json({ error: 'Enter a station name and a station code.' }, 400);
      }
      if (!user || !pass) {
        return json({ error: 'Enter the manager username and password.' }, 400);
      }
      if (db.stations.some((s) => (s.user || '').toLowerCase() === user.toLowerCase())) {
        return json({ error: 'That username is already used by another station.' }, 409);
      }
      if (db.stations.some((s) => s.code === code)) {
        return json({ error: 'That station code is already used.' }, 409);
      }
      const created: StoredStation = {
        id: `s${Date.now().toString(36)}${crypto.getRandomValues(new Uint8Array(2)).toString('hex')}`,
        name, addr, tin, mgr, phone, code, user, passHash: await hashPassword(pass),
      };
      db.stations.push(created);
      if (!db.workspaces[code]) {
        db.workspaces[code] = defaultWorkspace(created);
      }
      await saveDb(db);
      return json({ station: publicStation(created), state: { stations: db.stations.map(publicStation), feeds: buildFeeds(db), stationLink: db.stationLink } }, 201);
    }

    if (path.match(/^\/api\/admin\/stations\/[^/]+$/) && method === 'PUT') {
      const token = extractBearer(request);
      const payload = token ? await verifyToken(token, secret) : null;
      if (!payload || payload.role !== 'admin' || !payload.isOwner) {
        return json({ error: 'Owner authentication required.' }, 401);
      }
      const id = path.split('/').pop()!;
      const idx = db.stations.findIndex((s) => s.id === id);
      if (idx === -1) {
        return json({ error: 'Station not found.' }, 404);
      }
      const existing = db.stations[idx];
      const body = await readBody(request);
      const name = typeof body?.name === 'string' ? body.name.trim() : existing.name;
      const addr = typeof body?.addr === 'string' ? body.addr.trim() : existing.addr;
      const tin = typeof body?.tin === 'string' ? body.tin.trim() : existing.tin;
      const mgr = typeof body?.mgr === 'string' ? body.mgr.trim() : existing.mgr;
      const phone = typeof body?.phone === 'string' ? body.phone.trim() : existing.phone;
      const code = typeof body?.code === 'string' ? body.code.trim().toUpperCase() : existing.code;
      const user = typeof body?.user === 'string' ? body.user.trim() : existing.user || '';
      const pass = typeof body?.pass === 'string' ? body.pass.trim() : '';
      if (!name || !code || !user) {
        return json({ error: 'Station name, station code, and username are required.' }, 400);
      }
      if (db.stations.some((s, i) => i !== idx && (s.user || '').toLowerCase() === user.toLowerCase())) {
        return json({ error: 'That username is already used by another station.' }, 409);
      }
      if (db.stations.some((s, i) => i !== idx && s.code === code)) {
        return json({ error: 'That station code is already used.' }, 409);
      }
      const oldCode = existing.code;
      const updatedStation: StoredStation = { ...existing, name, addr, tin, mgr, phone, code, user, passHash: pass ? await hashPassword(pass) : existing.passHash };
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
      return json({ station: publicStation(updatedStation), state: { stations: db.stations.map(publicStation), feeds: buildFeeds(db), stationLink: db.stationLink } });
    }

    if (path.match(/^\/api\/admin\/stations\/[^/]+$/) && method === 'DELETE') {
      const token = extractBearer(request);
      const payload = token ? await verifyToken(token, secret) : null;
      if (!payload || payload.role !== 'admin' || !payload.isOwner) {
        return json({ error: 'Owner authentication required.' }, 401);
      }
      const id = path.split('/').pop()!;
      const idx = db.stations.findIndex((s) => s.id === id);
      if (idx === -1) {
        return json({ error: 'Station not found.' }, 404);
      }
      const [removed] = db.stations.splice(idx, 1);
      if (removed) {
        pruneDeletedStationFromAdmins(db, new Set([removed.id]));
      }
      await saveDb(db);
      return json({ stations: db.stations.map(publicStation), feeds: buildFeeds(db), stationLink: db.stationLink });
    }

    if (path === '/api/admin/import' && method === 'POST') {
      const token = extractBearer(request);
      const payload = token ? await verifyToken(token, secret) : null;
      if (!payload || payload.role !== 'admin' || !payload.isOwner) {
        return json({ error: 'Owner authentication required.' }, 401);
      }
      const feed = await readBody(request);
      if (!feed || typeof feed.code !== 'string' || !feed.days || typeof feed.days !== 'object') {
        return json({ error: 'That file is not a valid station data file.' }, 400);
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
      return json({ stations: db.stations.map(publicStation), feeds: buildFeeds(db), stationLink: db.stationLink });
    }

    if (path === '/api/admin/settings' && method === 'PUT') {
      const token = extractBearer(request);
      const payload = token ? await verifyToken(token, secret) : null;
      if (!payload || payload.role !== 'admin' || !payload.isOwner) {
        return json({ error: 'Owner authentication required.' }, 401);
      }
      const body = await readBody(request);
      const link = typeof body?.stationLink === 'string' ? body.stationLink.trim() : '';
      db.stationLink = link || '/';
      await saveDb(db);
      return json({ stationLink: db.stationLink });
    }

    if (path === '/api/admin/demo/load' && method === 'POST') {
      const token = extractBearer(request);
      const payload = token ? await verifyToken(token, secret) : null;
      if (!payload || payload.role !== 'admin' || !payload.isOwner) {
        return json({ error: 'Owner authentication required.' }, 401);
      }
      const demoPassHash = await hashPassword('1234');
      if (!db.stations.some((s) => s.code === 'STN-1')) {
        const mine: StoredStation = {
          id: 's_live1', name: 'Mine Station', addr: 'Sto. Niño Guagua, Pampanga',
          tin: '000-000-000-0000', mgr: 'Ariel D. Canoy', phone: '', code: 'STN-1', user: 'mine', passHash: demoPassHash,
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
            id: `d${idx + 1}`, name, addr, tin: `000-000-${101 + idx}-0000`, mgr, phone: '',
            code, user: `demo${idx + 1}`, passHash: demoPassHash,
          };
          db.stations.push(st);
          db.workspaces[code] = {
            config: { code, cap: 10000, cashiers: [`Cashier ${idx + 1}`], drivers: [`Driver ${idx + 1}`], customers: ['Charge customer'], mgr: { name: mgr, pos: 'Manager', phone: '', email: '' }, soa: [], prices: [{ d: todayKey(), Diesel: 124.9, Unleaded: 90, Super: 91 }] },
            days: demoFeed.days,
            updated: demoFeed.updated || Date.now(),
            demo: true,
          };
        }
      });
      await saveDb(db);
      return json({ stations: db.stations.map(publicStation), feeds: buildFeeds(db), stationLink: db.stationLink });
    }

    if (path === '/api/admin/demo/clear' && method === 'POST') {
      const token = extractBearer(request);
      const payload = token ? await verifyToken(token, secret) : null;
      if (!payload || payload.role !== 'admin' || !payload.isOwner) {
        return json({ error: 'Owner authentication required.' }, 401);
      }
      const demoCodes = new Set(Object.keys(db.imported).filter((c) => db.imported[c]?.demo));
      for (const c of demoCodes) {
        delete db.imported[c];
        if (db.workspaces[c]?.demo) {
          delete db.workspaces[c];
        }
      }
      const removedIds = new Set(db.stations.filter((s) => demoCodes.has(s.code)).map((s) => s.id));
      db.stations = db.stations.filter((s) => !demoCodes.has(s.code));
      pruneDeletedStationFromAdmins(db, removedIds);
      await saveDb(db);
      return json({ stations: db.stations.map(publicStation), feeds: buildFeeds(db), stationLink: db.stationLink });
    }

    // === STATION ROUTES ===
    if (path === '/api/station/login' && method === 'POST') {
      const body = await readBody(request);
      const username = typeof body?.username === 'string' ? body.username.trim().toLowerCase() : '';
      const password = typeof body?.password === 'string' ? body.password : '';
      if (!db.stations.length) {
        return json({ error: 'No station accounts yet. Ask the owner to create one in Toink Admin.' }, 400);
      }
      const station = db.stations.find((s) => (s.user || '').toLowerCase() === username && s.passHash);
      if (!station || !station.passHash || !(await verifyPassword(password, station.passHash))) {
        return json({ error: 'Wrong username or password.' }, 401);
      }
      const token = await signToken({ role: 'station', stationId: station.id, code: station.code, user: station.user, exp: Date.now() + TOKEN_TTL_MS }, secret);
      return json({ token, station: publicStation(station) });
    }

    if (path === '/api/auth/check' && method === 'GET') {
      const token = extractBearer(request);
      const payload = token ? await verifyToken(token, secret) : null;
      if (!payload) {
        return json({ error: 'Session expired or logged out. Please sign in again.' }, 401);
      }
      return json({ ok: true, role: payload.role, exp: payload.exp });
    }

    if (path === '/api/station/session' && method === 'GET') {
      const token = extractBearer(request);
      const payload = token ? await verifyToken(token, secret) : null;
      if (!payload || payload.role !== 'station' || !payload.stationId || !payload.code) {
        return json({ error: 'Invalid or expired station session.' }, 401);
      }
      const station = db.stations.find((s) => s.id === payload.stationId);
      if (!station) {
        return json({ error: 'Station account no longer exists.' }, 401);
      }
      return json({ ok: true, exp: payload.exp });
    }

    if (path === '/api/station/workspace' && method === 'GET') {
      const token = extractBearer(request);
      const payload = token ? await verifyToken(token, secret) : null;
      if (!payload || payload.role !== 'station' || !payload.stationId || !payload.code) {
        return json({ error: 'Invalid or expired station session.' }, 401);
      }
      const station = db.stations.find((s) => s.id === payload.stationId);
      if (!station) {
        return json({ error: 'Station account no longer exists.' }, 401);
      }
      let ws = db.workspaces[station.code];
      if (!ws) {
        ws = defaultWorkspace(station);
        if (db.imported[station.code]?.days) {
          ws.days = db.imported[station.code].days;
        }
        await saveStationWorkspace(station.code, ws);
      }
      ws.config.code = station.code;
      if (station.mgr && !ws.config.mgr.name) {
        ws.config.mgr.name = station.mgr;
      }
      const keys = Object.keys(ws.days).sort((a, b) => {
        const [da, na = '1'] = a.split('#');
        const [db_, nb = '1'] = b.split('#');
        if (da !== db_) return da.localeCompare(db_);
        return (Number(na) || 1) - (Number(nb) || 1);
      });
      const today = todayKey();
      const todayKeys = keys.filter((k) => k === today || k.startsWith(`${today}#`));
      const activeDate = todayKeys.length ? todayKeys[todayKeys.length - 1] : keys[keys.length - 1] || today;
      const isStationGmailDb = (code: string): boolean => {
        if (db.stationGmailRules && typeof db.stationGmailRules[code] === 'boolean') {
          return db.stationGmailRules[code];
        }
        return db.gmailUseDatabase !== false;
      };
      const gmailUseDatabase = isStationGmailDb(station.code);
      const linkedGmail = (ws.config.linkedGmail || '').trim();
      const devMessages = gmailUseDatabase && linkedGmail
        ? (db.devMessages || [])
            .filter((m) => m.targetMode === 'all' || (m.targetMode === 'one' && m.targetCode === station.code))
            .sort((a, b) => b.createdAt - a.createdAt)
        : [];
      return json({ station: publicStation(station), config: ws.config, days: ws.days, activeDate, updated: ws.updated, devMessages, gmailUseDatabase });
    }

    if (path === '/api/station/workspace' && method === 'PUT') {
      const token = extractBearer(request);
      const payload = token ? await verifyToken(token, secret) : null;
      if (!payload || payload.role !== 'station' || !payload.stationId) {
        return json({ error: 'Invalid or expired station session.' }, 401);
      }
      const station = db.stations.find((s) => s.id === payload.stationId);
      if (!station) {
        return json({ error: 'Station account no longer exists.' }, 401);
      }
      const body = await readBody(request);
      const existing = db.workspaces[station.code] || defaultWorkspace(station);
      let nextConfig = body?.config && typeof body.config === 'object'
        ? { ...existing.config, ...body.config, code: station.code }
        : existing.config;
      const stationUsesDb = db.stationGmailRules && typeof db.stationGmailRules[station.code] === 'boolean'
        ? db.stationGmailRules[station.code]
        : db.gmailUseDatabase !== false;
      if (!stationUsesDb) {
        nextConfig = { ...nextConfig, linkedGmail: existing.config.linkedGmail || '' };
      } else if (typeof nextConfig.linkedGmail === 'string') {
        const cleanGmail = nextConfig.linkedGmail.trim();
        if (cleanGmail && !isValidEmail(cleanGmail)) {
          return json({ error: 'Enter a valid Gmail address in Station Settings.' }, 400);
        }
        nextConfig = { ...nextConfig, linkedGmail: cleanGmail };
      }
      const nextDays = body?.days && typeof body.days === 'object' ? body.days : existing.days;
      for (const key of Object.keys(nextDays)) {
        if (nextDays[key]) {
          nextDays[key].name = station.name;
          if (station.addr) nextDays[key].addr = station.addr;
          if (station.tin) nextDays[key].tin = station.tin;
        }
      }
      const updated = Date.now();
      const ws: StoredWorkspace = { config: nextConfig, days: nextDays, updated, demo: existing.demo };
      await saveStationWorkspace(station.code, ws);
      return json({ ok: true, updated });
    }

    // === DEVELOPER ROUTES ===
    if (path === '/api/developer/status' && method === 'GET') {
      const token = extractBearer(request);
      const payload = token ? await verifyToken(token, secret) : null;
      const envPass = (env.DEV_PASSCODE || '').trim();
      return json({
        needsSetup: !envPass && !db.devHash,
        envConfigured: Boolean(envPass),
        authenticated: Boolean(payload && payload.role === 'developer'),
      });
    }

    if (path === '/api/developer/setup' && method === 'POST') {
      const envPass = (env.DEV_PASSCODE || '').trim();
      if (envPass || db.devHash) {
        return json({ error: 'Developer passcode is already configured.' }, 409);
      }
      const body = await readBody(request);
      const passcode = typeof body?.passcode === 'string' ? body.passcode.trim() : '';
      if (passcode.length < 4) {
        return json({ error: 'Choose a developer passcode of at least 4 characters.' }, 400);
      }
      db.devHash = await hashPassword(passcode);
      await saveDb(db);
      const token = await signToken({ role: 'developer', exp: Date.now() + TOKEN_TTL_MS }, secret);
      return json({ token });
    }

    if (path === '/api/developer/login' && method === 'POST') {
      const body = await readBody(request);
      const passcode = typeof body?.passcode === 'string' ? body.passcode.trim() : '';
      if (!passcode) {
        return json({ error: 'Enter the developer passcode.' }, 400);
      }
      const envPass = (env.DEV_PASSCODE || '').trim();
      let valid = false;
      if (envPass) {
        valid = constantTimeEquals(passcode, envPass);
      } else if (db.devHash) {
        valid = await verifyPassword(passcode, db.devHash);
      } else {
        return json({ error: 'Developer passcode has not been set up yet.' }, 400);
      }
      if (!valid) {
        return json({ error: 'Incorrect developer passcode.' }, 401);
      }
      const token = await signToken({ role: 'developer', exp: Date.now() + TOKEN_TTL_MS }, secret);
      return json({ token });
    }

    if (path === '/api/developer/overview' && method === 'GET') {
      const token = extractBearer(request);
      const payload = token ? await verifyToken(token, secret) : null;
      if (!payload || payload.role !== 'developer') {
        return json({ error: 'Invalid or expired developer session.' }, 401);
      }
      const isStationGmailDb = (code: string): boolean => {
        if (db.stationGmailRules && typeof db.stationGmailRules[code] === 'boolean') {
          return db.stationGmailRules[code];
        }
        return db.gmailUseDatabase !== false;
      };
      const adminConfigured = Boolean((env.ADMIN_PASSCODE || '').trim() || db.adminHash);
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
          id: s.id, code: s.code, name: s.name,
          mgr: ws?.config?.mgr?.name || s.mgr || '',
          user: s.user || '', linkedGmail,
          cashierCount: cfgCashiers.length,
          driverCount: Array.isArray(ws?.config?.drivers) ? ws.config.drivers.length : 0,
          reportCount: dayEntries.length,
          demo: Boolean(ws?.demo),
          updated: ws?.updated,
          gmailUseDatabase: stationUseDb,
        };
      });
      const anyDbEnabled = stationSummaries.length === 0
        ? db.gmailUseDatabase !== false
        : stationSummaries.some((s) => s.gmailUseDatabase !== false);
      const stationAccounts = db.stations.filter((s) => Boolean((s.user || '').trim())).length;
      const linkedGmails = stationSummaries.filter((s) => Boolean(s.linkedGmail)).length;
      const validStationIds = new Set(db.stations.map((s) => s.id));
      const publicAdmins: DeveloperAdminAccount[] = [...(db.admins || [])]
        .sort((a, b) => b.createdAt - a.createdAt)
        .map((a) => ({
          id: a.id, businessName: a.businessName, username: a.username, createdAt: a.createdAt,
          stationIds: Array.isArray(a.stationIds) ? a.stationIds.filter((sid) => validStationIds.has(sid)) : [],
        }));
      return json({
        counts: { admins: (adminConfigured ? 1 : 0) + publicAdmins.length, stations: db.stations.length, stationAccounts, cashiers: uniqueCashiers.size, users: stationAccounts + uniqueCashiers.size, linkedGmails, reports: totalReports },
        developerGmail: anyDbEnabled ? db.developerGmail || '' : '',
        gmailUseDatabase: anyDbEnabled,
        stations: stationSummaries,
        admins: publicAdmins,
        messages: anyDbEnabled ? [...(db.devMessages || [])].sort((a, b) => b.createdAt - a.createdAt) : [],
      });
    }

    if (path === '/api/developer/rules' && method === 'PUT') {
      const token = extractBearer(request);
      const payload = token ? await verifyToken(token, secret) : null;
      if (!payload || payload.role !== 'developer') {
        return json({ error: 'Invalid or expired developer session.' }, 401);
      }
      const body = await readBody(request);
      if (typeof body?.gmailUseDatabase !== 'boolean') {
        return json({ error: 'Specify gmailUseDatabase as true or false.' }, 400);
      }
      db.gmailUseDatabase = body.gmailUseDatabase;
      await saveDb(db);
      return json({ ok: true, gmailUseDatabase: db.gmailUseDatabase });
    }

    if (path === '/api/developer/station-rule' && method === 'PUT') {
      const token = extractBearer(request);
      const payload = token ? await verifyToken(token, secret) : null;
      if (!payload || payload.role !== 'developer') {
        return json({ error: 'Invalid or expired developer session.' }, 401);
      }
      const body = await readBody(request);
      const code = typeof body?.code === 'string' ? body.code.trim().toUpperCase() : '';
      if (!code || typeof body?.gmailUseDatabase !== 'boolean') {
        return json({ error: 'Specify station code and gmailUseDatabase boolean.' }, 400);
      }
      const station = db.stations.find((s) => s.code === code);
      if (!station) {
        return json({ error: 'Station not found.' }, 404);
      }
      db.stationGmailRules = { ...(db.stationGmailRules || {}), [station.code]: body.gmailUseDatabase };
      if (db.stations.length <= 1) {
        db.gmailUseDatabase = body.gmailUseDatabase;
      }
      await saveDb(db);
      return json({ ok: true, code: station.code, gmailUseDatabase: body.gmailUseDatabase });
    }

    if (path === '/api/developer/gmail' && method === 'PUT') {
      const token = extractBearer(request);
      const payload = token ? await verifyToken(token, secret) : null;
      if (!payload || payload.role !== 'developer') {
        return json({ error: 'Invalid or expired developer session.' }, 401);
      }
      const body = await readBody(request);
      const raw = typeof body?.gmail === 'string' ? body.gmail.trim() : '';
      if (raw && !isValidEmail(raw)) {
        return json({ error: 'Enter a valid Gmail address.' }, 400);
      }
      db.developerGmail = raw;
      await saveDb(db);
      return json({ ok: true, developerGmail: db.developerGmail });
    }

    if (path === '/api/developer/messages' && method === 'POST') {
      const token = extractBearer(request);
      const payload = token ? await verifyToken(token, secret) : null;
      if (!payload || payload.role !== 'developer') {
        return json({ error: 'Invalid or expired developer session.' }, 401);
      }
      const body = await readBody(request);
      const subject = typeof body?.subject === 'string' ? body.subject.trim() : '';
      const bodyText = typeof body?.body === 'string' ? body.body.trim() : '';
      const targetMode = body?.targetMode === 'one' ? 'one' : 'all';
      const targetCode = typeof body?.targetCode === 'string' ? body.targetCode.trim().toUpperCase() : '';
      if (!subject) {
        return json({ error: 'Enter a message subject.' }, 400);
      }
      if (!bodyText) {
        return json({ error: 'Enter a message body.' }, 400);
      }
      if (subject.length > 160 || bodyText.length > 4000) {
        return json({ error: 'Message exceeds maximum allowed length.' }, 400);
      }
      const isStationGmailDb = (code: string): boolean => {
        if (db.stationGmailRules && typeof db.stationGmailRules[code] === 'boolean') {
          return db.stationGmailRules[code];
        }
        return db.gmailUseDatabase !== false;
      };
      const linkedStations = db.stations
        .filter((s) => isStationGmailDb(s.code))
        .map((s) => ({ station: s, gmail: (db.workspaces[s.code]?.config?.linkedGmail || '').trim() }))
        .filter((item) => Boolean(item.gmail));
      if (linkedStations.length === 0) {
        return json({ error: 'No Database-mode stations have a linked Gmail account yet.' }, 400);
      }
      let message: DeveloperMessage;
      if (targetMode === 'one') {
        const match = linkedStations.find((item) => item.station.code === targetCode);
        if (!match) {
          return json({ error: 'Selected station does not have a Database-linked Gmail account.' }, 400);
        }
        message = {
          id: `dm${Date.now().toString(36)}${crypto.getRandomValues(new Uint8Array(2)).toString('hex')}`,
          subject, body: bodyText, targetMode: 'one', targetCode: match.station.code,
          targetName: match.station.name, targetGmail: match.gmail, senderGmail: db.developerGmail || undefined, createdAt: Date.now(),
        };
      } else {
        message = {
          id: `dm${Date.now().toString(36)}${crypto.getRandomValues(new Uint8Array(2)).toString('hex')}`,
          subject, body: bodyText, targetMode: 'all', senderGmail: db.developerGmail || undefined, createdAt: Date.now(),
        };
      }
      db.devMessages = [message, ...(db.devMessages || [])].slice(0, 200);
      await saveDb(db);
      return json({ ok: true, message }, 201);
    }

    if (path.match(/^\/api\/developer\/messages\/[^/]+$/) && method === 'DELETE') {
      const token = extractBearer(request);
      const payload = token ? await verifyToken(token, secret) : null;
      if (!payload || payload.role !== 'developer') {
        return json({ error: 'Invalid or expired developer session.' }, 401);
      }
      const id = path.split('/').pop()!;
      const before = (db.devMessages || []).length;
      db.devMessages = (db.devMessages || []).filter((m) => m.id !== id);
      if (db.devMessages.length !== before) {
        await saveDb(db);
      }
      return json({ ok: true });
    }

    if (path === '/api/developer/admins' && method === 'POST') {
      const token = extractBearer(request);
      const payload = token ? await verifyToken(token, secret) : null;
      if (!payload || payload.role !== 'developer') {
        return json({ error: 'Invalid or expired developer session.' }, 401);
      }
      const body = await readBody(request);
      const businessName = typeof body?.businessName === 'string' ? body.businessName.trim() : '';
      const username = typeof body?.username === 'string' ? body.username.trim() : '';
      const password = typeof body?.password === 'string' ? body.password : '';
      if (!businessName) {
        return json({ error: 'Enter the name of the business.' }, 400);
      }
      if (!username) {
        return json({ error: 'Enter a username for the admin.' }, 400);
      }
      if (businessName.length > 120 || username.length > 80) {
        return json({ error: 'Business name or username is too long.' }, 400);
      }
      if (password.length < 4) {
        return json({ error: 'Choose a password of at least 4 characters.' }, 400);
      }
      const duplicate = (db.admins || []).some((a) => a.username.toLowerCase() === username.toLowerCase());
      if (duplicate) {
        return json({ error: 'That username is already used by another admin.' }, 409);
      }
      const created: StoredAdminAccount = {
        id: `adm${Date.now().toString(36)}${crypto.getRandomValues(new Uint8Array(2)).toString('hex')}`,
        businessName, username, passHash: await hashPassword(password), createdAt: Date.now(), stationIds: [],
      };
      db.admins = [created, ...(db.admins || [])];
      await saveDb(db);
      const publicAdmin: DeveloperAdminAccount = { id: created.id, businessName: created.businessName, username: created.username, createdAt: created.createdAt, stationIds: [] };
      return json({ ok: true, admin: publicAdmin }, 201);
    }

    if (path.match(/^\/api\/developer\/admins\/[^/]+\/stations$/) && method === 'POST') {
      const token = extractBearer(request);
      const payload = token ? await verifyToken(token, secret) : null;
      if (!payload || payload.role !== 'developer') {
        return json({ error: 'Invalid or expired developer session.' }, 401);
      }
      const adminId = path.split('/')[4];
      const body = await readBody(request);
      const stationId = typeof body?.stationId === 'string' ? body.stationId.trim() : '';
      if (!stationId) {
        return json({ error: 'Select a station to assign.' }, 400);
      }
      const adm = (db.admins || []).find((a) => a.id === adminId);
      if (!adm) {
        return json({ error: 'Admin account not found.' }, 404);
      }
      const station = db.stations.find((s) => s.id === stationId);
      if (!station) {
        return json({ error: 'Selected station was not found.' }, 404);
      }
      const current = Array.isArray(adm.stationIds) ? adm.stationIds : [];
      if (!current.includes(station.id)) {
        adm.stationIds = [...current, station.id];
        await saveDb(db);
      }
      return json({ ok: true, stationIds: adm.stationIds || [] });
    }

    if (path.match(/^\/api\/developer\/admins\/[^/]+\/stations\/[^/]+$/) && method === 'DELETE') {
      const token = extractBearer(request);
      const payload = token ? await verifyToken(token, secret) : null;
      if (!payload || payload.role !== 'developer') {
        return json({ error: 'Invalid or expired developer session.' }, 401);
      }
      const parts = path.split('/');
      const adminId = parts[4];
      const stationId = parts[6];
      const adm = (db.admins || []).find((a) => a.id === adminId);
      if (!adm) {
        return json({ error: 'Admin account not found.' }, 404);
      }
      const current = Array.isArray(adm.stationIds) ? adm.stationIds : [];
      const next = current.filter((sid) => sid !== stationId);
      if (next.length !== current.length) {
        adm.stationIds = next;
        await saveDb(db);
      }
      return json({ ok: true, stationIds: adm.stationIds || [] });
    }

    if (path.match(/^\/api\/developer\/admins\/[^/]+$/) && method === 'DELETE') {
      const token = extractBearer(request);
      const payload = token ? await verifyToken(token, secret) : null;
      if (!payload || payload.role !== 'developer') {
        return json({ error: 'Invalid or expired developer session.' }, 401);
      }
      const id = path.split('/').pop()!;
      const before = (db.admins || []).length;
      db.admins = (db.admins || []).filter((a) => a.id !== id);
      if (db.admins.length !== before) {
        await saveDb(db);
      }
      return json({ ok: true });
    }

    if (path === '/api/developer/stations' && method === 'POST') {
      const token = extractBearer(request);
      const payload = token ? await verifyToken(token, secret) : null;
      if (!payload || payload.role !== 'developer') {
        return json({ error: 'Invalid or expired developer session.' }, 401);
      }
      const body = await readBody(request);
      const businessName = typeof body?.businessName === 'string' ? body.businessName.trim() : '';
      const username = typeof body?.username === 'string' ? body.username.trim() : '';
      const password = typeof body?.password === 'string' ? body.password : '';
      if (!businessName) {
        return json({ error: 'Enter the name of the business.' }, 400);
      }
      if (!username) {
        return json({ error: 'Enter a username for the station.' }, 400);
      }
      if (businessName.length > 120 || username.length > 80) {
        return json({ error: 'Business name or username is too long.' }, 400);
      }
      if (password.length < 4) {
        return json({ error: 'Choose a password of at least 4 characters.' }, 400);
      }
      const duplicate = db.stations.some((s) => (s.user || '').toLowerCase() === username.toLowerCase());
      if (duplicate) {
        return json({ error: 'That username is already used by another station.' }, 409);
      }
      const code = nextStationCode(db.stations);
      const created: StoredStation = {
        id: `s${Date.now().toString(36)}${crypto.getRandomValues(new Uint8Array(2)).toString('hex')}`,
        name: businessName, addr: '', tin: '', mgr: '', phone: '', code, user: username, passHash: await hashPassword(password),
      };
      db.stations.push(created);
      if (!db.workspaces[code]) {
        db.workspaces[code] = defaultWorkspace(created);
      }
      await saveDb(db);
      return json({ ok: true, station: publicStation(created) }, 201);
    }

    if (path.match(/^\/api\/developer\/stations\/[^/]+$/) && method === 'DELETE') {
      const token = extractBearer(request);
      const payload = token ? await verifyToken(token, secret) : null;
      if (!payload || payload.role !== 'developer') {
        return json({ error: 'Invalid or expired developer session.' }, 401);
      }
      const id = path.split('/').pop()!;
      const before = db.stations.length;
      db.stations = db.stations.filter((s) => s.id !== id);
      if (db.stations.length !== before) {
        pruneDeletedStationFromAdmins(db, new Set([id]));
        await saveDb(db);
      }
      return json({ ok: true });
    }

    return json({ error: 'Not found' }, 404);
  },
} satisfies ExportedHandler<Env>;
