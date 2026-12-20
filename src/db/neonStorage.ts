import fs from 'node:fs';
import path from 'node:path';
import { neon, type NeonQueryFunction } from '@neondatabase/serverless';
import type {
  DailyReport,
  DeveloperMessage,
  Station,
  StationConfig,
  StationFeed,
} from '../types/toink.ts';

export interface StoredStation extends Station {
  passHash?: string;
}

export interface StoredWorkspace {
  config: StationConfig;
  days: Record<string, DailyReport>;
  updated: number;
  demo?: boolean;
}

export interface StoredAdminAccount {
  id: string;
  businessName: string;
  username: string;
  passHash: string;
  createdAt: number;
  stationIds?: string[];
}

export interface DatabaseSchema {
  adminHash: string | null;
  devHash: string | null;
  developerGmail: string;
  gmailUseDatabase: boolean;
  stationGmailRules: Record<string, boolean>;
  stationLink: string;
  stations: StoredStation[];
  admins: StoredAdminAccount[];
  workspaces: Record<string, StoredWorkspace>;
  imported: Record<string, StationFeed>;
  devMessages: DeveloperMessage[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.resolve(DATA_DIR, 'toink-db.json');

let cachedUrl: string | null = null;
let cachedSql: NeonQueryFunction<false, false> | null = null;
let schemaReadyPromise: Promise<void> | null = null;
let seededFromFile = false;

export function getNeonConnectionString(): string {
  return (process.env.DATABASE_URL || process.env.NEON_DATABASE_URL || '').trim();
}

export function isNeonConfigured(): boolean {
  return getNeonConnectionString().length > 0;
}

function getSql(): NeonQueryFunction<false, false> {
  const url = getNeonConnectionString();
  if (!url) {
    throw new Error('DATABASE_URL is not configured.');
  }
  if (!cachedSql || cachedUrl !== url) {
    cachedUrl = url;
    cachedSql = neon(url);
    schemaReadyPromise = null;
    seededFromFile = false;
  }
  return cachedSql;
}

function emptyDb(): DatabaseSchema {
  return {
    adminHash: null,
    devHash: null,
    developerGmail: '',
    gmailUseDatabase: true,
    stationGmailRules: {},
    stationLink: '/',
    stations: [],
    admins: [],
    workspaces: {},
    imported: {},
    devMessages: [],
  };
}

function parseJsonCol<T>(val: unknown, fallback: T): T {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'string') {
    try {
      return JSON.parse(val) as T;
    } catch {
      return fallback;
    }
  }
  return val as T;
}

/* ---------- Local JSON Fallback (when DATABASE_URL is unset) ---------- */
function readLocalDb(): DatabaseSchema | null {
  if (!fs.existsSync(DB_PATH)) return null;
  try {
    const raw = fs.readFileSync(DB_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<DatabaseSchema>;
    return {
      adminHash: typeof parsed.adminHash === 'string' ? parsed.adminHash : null,
      devHash: typeof parsed.devHash === 'string' ? parsed.devHash : null,
      developerGmail: typeof parsed.developerGmail === 'string' ? parsed.developerGmail : '',
      gmailUseDatabase:
        typeof parsed.gmailUseDatabase === 'boolean' ? parsed.gmailUseDatabase : true,
      stationGmailRules:
        parsed.stationGmailRules && typeof parsed.stationGmailRules === 'object'
          ? parsed.stationGmailRules
          : {},
      stationLink: typeof parsed.stationLink === 'string' ? parsed.stationLink : '/',
      stations: Array.isArray(parsed.stations) ? parsed.stations : [],
      admins: Array.isArray(parsed.admins) ? parsed.admins : [],
      workspaces:
        parsed.workspaces && typeof parsed.workspaces === 'object' ? parsed.workspaces : {},
      imported: parsed.imported && typeof parsed.imported === 'object' ? parsed.imported : {},
      devMessages: Array.isArray(parsed.devMessages) ? parsed.devMessages : [],
    };
  } catch {
    return null;
  }
}

function ensureLocalDb(): DatabaseSchema {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const existing = readLocalDb();
  if (existing) return existing;
  const initial = emptyDb();
  saveLocalDb(initial);
  return initial;
}

function saveLocalDb(db: DatabaseSchema): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = path.resolve(DATA_DIR, `toink-db.${process.pid}.tmp`);
  if (!tmpPath.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid DB path');
  }
  fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmpPath, DB_PATH);
}

/* ---------- Neon Schema Initialization ---------- */
async function ensureNeonSchema(sql: NeonQueryFunction<false, false>): Promise<void> {
  if (!schemaReadyPromise) {
    schemaReadyPromise = (async () => {
      await sql.transaction((txn) => [
        txn`
          CREATE TABLE IF NOT EXISTS toink_meta (
            id TEXT PRIMARY KEY,
            admin_hash TEXT,
            dev_hash TEXT,
            developer_gmail TEXT NOT NULL DEFAULT '',
            gmail_use_database BOOLEAN NOT NULL DEFAULT TRUE,
            station_gmail_rules JSONB NOT NULL DEFAULT '{}'::jsonb,
            station_link TEXT NOT NULL DEFAULT '/',
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          )
        `,
        txn`ALTER TABLE toink_meta ADD COLUMN IF NOT EXISTS dev_hash TEXT`,
        txn`ALTER TABLE toink_meta ADD COLUMN IF NOT EXISTS developer_gmail TEXT NOT NULL DEFAULT ''`,
        txn`ALTER TABLE toink_meta ADD COLUMN IF NOT EXISTS gmail_use_database BOOLEAN NOT NULL DEFAULT TRUE`,
        txn`ALTER TABLE toink_meta ADD COLUMN IF NOT EXISTS station_gmail_rules JSONB NOT NULL DEFAULT '{}'::jsonb`,
        txn`
          CREATE TABLE IF NOT EXISTS toink_stations (
            id TEXT PRIMARY KEY,
            code TEXT NOT NULL UNIQUE,
            name TEXT NOT NULL,
            addr TEXT NOT NULL DEFAULT '',
            tin TEXT NOT NULL DEFAULT '',
            mgr TEXT NOT NULL DEFAULT '',
            phone TEXT NOT NULL DEFAULT '',
            username TEXT,
            pass_hash TEXT,
            sort_order INTEGER NOT NULL DEFAULT 0,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          )
        `,
        txn`
          CREATE TABLE IF NOT EXISTS toink_workspaces (
            station_code TEXT PRIMARY KEY,
            config JSONB NOT NULL,
            days JSONB NOT NULL,
            updated_ms BIGINT NOT NULL,
            demo BOOLEAN NOT NULL DEFAULT FALSE
          )
        `,
        txn`
          CREATE TABLE IF NOT EXISTS toink_imported_feeds (
            station_code TEXT PRIMARY KEY,
            feed JSONB NOT NULL,
            updated_ms BIGINT NOT NULL
          )
        `,
        txn`
          CREATE TABLE IF NOT EXISTS toink_dev_messages (
            id TEXT PRIMARY KEY,
            payload JSONB NOT NULL,
            created_ms BIGINT NOT NULL
          )
        `,
        txn`
          CREATE TABLE IF NOT EXISTS toink_admins (
            id TEXT PRIMARY KEY,
            business_name TEXT NOT NULL,
            username TEXT NOT NULL UNIQUE,
            pass_hash TEXT NOT NULL,
            created_ms BIGINT NOT NULL,
            station_ids JSONB NOT NULL DEFAULT '[]'::jsonb
          )
        `,
        txn`ALTER TABLE toink_admins ADD COLUMN IF NOT EXISTS station_ids JSONB NOT NULL DEFAULT '[]'::jsonb`,
      ]);
    })().catch((err) => {
      schemaReadyPromise = null;
      throw err;
    });
  }
  await schemaReadyPromise;
}

async function persistFullDbToNeon(
  sql: NeonQueryFunction<false, false>,
  db: DatabaseSchema
): Promise<void> {
  await ensureNeonSchema(sql);

  await sql.transaction((txn) => {
    const queries = [
      txn`
        INSERT INTO toink_meta (id, admin_hash, dev_hash, developer_gmail, gmail_use_database, station_gmail_rules, station_link, updated_at)
        VALUES (
          'default',
          ${db.adminHash},
          ${db.devHash},
          ${db.developerGmail || ''},
          ${Boolean(db.gmailUseDatabase)},
          ${JSON.stringify(db.stationGmailRules || {})}::jsonb,
          ${db.stationLink || '/'},
          NOW()
        )
        ON CONFLICT (id) DO UPDATE SET
          admin_hash = EXCLUDED.admin_hash,
          dev_hash = EXCLUDED.dev_hash,
          developer_gmail = EXCLUDED.developer_gmail,
          gmail_use_database = EXCLUDED.gmail_use_database,
          station_gmail_rules = EXCLUDED.station_gmail_rules,
          station_link = EXCLUDED.station_link,
          updated_at = NOW()
      `,
      txn`DELETE FROM toink_stations`,
      txn`DELETE FROM toink_admins`,
      txn`DELETE FROM toink_workspaces`,
      txn`DELETE FROM toink_imported_feeds`,
      txn`DELETE FROM toink_dev_messages`,
    ];

    db.stations.forEach((s, idx) => {
      queries.push(
        txn`
          INSERT INTO toink_stations (
            id, code, name, addr, tin, mgr, phone, username, pass_hash, sort_order, updated_at
          )
          VALUES (
            ${s.id},
            ${s.code},
            ${s.name},
            ${s.addr || ''},
            ${s.tin || ''},
            ${s.mgr || ''},
            ${s.phone || ''},
            ${s.user ?? null},
            ${s.passHash ?? null},
            ${idx},
            NOW()
          )
        `
      );
    });

    for (const adm of db.admins || []) {
      if (!adm) continue;
      const stationIds = Array.isArray(adm.stationIds) ? adm.stationIds : [];
      queries.push(
        txn`
          INSERT INTO toink_admins (id, business_name, username, pass_hash, created_ms, station_ids)
          VALUES (
            ${adm.id},
            ${adm.businessName},
            ${adm.username},
            ${adm.passHash},
            ${Math.trunc(adm.createdAt || Date.now())},
            ${JSON.stringify(stationIds)}::jsonb
          )
        `
      );
    }

    for (const [code, ws] of Object.entries(db.workspaces)) {
      if (!ws) continue;
      queries.push(
        txn`
          INSERT INTO toink_workspaces (station_code, config, days, updated_ms, demo)
          VALUES (
            ${code},
            ${JSON.stringify(ws.config)}::jsonb,
            ${JSON.stringify(ws.days)}::jsonb,
            ${Math.trunc(ws.updated || Date.now())},
            ${Boolean(ws.demo)}
          )
        `
      );
    }

    for (const [code, feed] of Object.entries(db.imported)) {
      if (!feed) continue;
      queries.push(
        txn`
          INSERT INTO toink_imported_feeds (station_code, feed, updated_ms)
          VALUES (
            ${code},
            ${JSON.stringify(feed)}::jsonb,
            ${Math.trunc(feed.updated || Date.now())}
          )
        `
      );
    }

    for (const msg of db.devMessages || []) {
      if (!msg) continue;
      queries.push(
        txn`
          INSERT INTO toink_dev_messages (id, payload, created_ms)
          VALUES (
            ${msg.id},
            ${JSON.stringify(msg)}::jsonb,
            ${Math.trunc(msg.createdAt || Date.now())}
          )
        `
      );
    }

    return queries;
  });
}

/* ---------- Public Async Storage API ---------- */
export async function loadDb(): Promise<DatabaseSchema> {
  if (!isNeonConfigured()) {
    return ensureLocalDb();
  }

  const sql = getSql();
  await ensureNeonSchema(sql);

  const [metaRows, stationRows, adminRows, wsRows, importedRows, devMsgRows] = await Promise.all([
    sql`SELECT admin_hash, dev_hash, developer_gmail, gmail_use_database, station_gmail_rules, station_link FROM toink_meta WHERE id = 'default' LIMIT 1`,
    sql`SELECT id, code, name, addr, tin, mgr, phone, username, pass_hash FROM toink_stations ORDER BY sort_order ASC, id ASC`,
    sql`SELECT id, business_name, username, pass_hash, created_ms, station_ids FROM toink_admins ORDER BY created_ms DESC`,
    sql`SELECT station_code, config, days, updated_ms, demo FROM toink_workspaces`,
    sql`SELECT station_code, feed, updated_ms FROM toink_imported_feeds`,
    sql`SELECT id, payload, created_ms FROM toink_dev_messages ORDER BY created_ms DESC`,
  ]);

  const isNeonEmpty =
    metaRows.length === 0 &&
    stationRows.length === 0 &&
    adminRows.length === 0 &&
    wsRows.length === 0 &&
    importedRows.length === 0 &&
    devMsgRows.length === 0;

  if (isNeonEmpty && !seededFromFile) {
    seededFromFile = true;
    const local = readLocalDb();
    if (
      local &&
      (local.adminHash ||
        local.devHash ||
        local.stations.length > 0 ||
        local.admins.length > 0 ||
        Object.keys(local.workspaces).length > 0 ||
        Object.keys(local.imported).length > 0 ||
        local.devMessages.length > 0)
    ) {
      await persistFullDbToNeon(sql, local);
      return local;
    }
  }

  const meta = metaRows[0];
  const stations: StoredStation[] = stationRows.map((row) => ({
    id: String(row.id),
    code: String(row.code),
    name: String(row.name),
    addr: String(row.addr || ''),
    tin: String(row.tin || ''),
    mgr: String(row.mgr || ''),
    phone: String(row.phone || ''),
    ...(row.username ? { user: String(row.username) } : {}),
    ...(row.pass_hash ? { passHash: String(row.pass_hash) } : {}),
  }));

  const admins: StoredAdminAccount[] = adminRows.map((row) => ({
    id: String(row.id),
    businessName: String(row.business_name || ''),
    username: String(row.username || ''),
    passHash: String(row.pass_hash || ''),
    createdAt: Number(row.created_ms) || Date.now(),
    stationIds: parseJsonCol<string[]>(row.station_ids, []).filter(
      (sid) => typeof sid === 'string' && sid.length > 0
    ),
  }));

  const workspaces: Record<string, StoredWorkspace> = {};
  for (const row of wsRows) {
    const code = String(row.station_code);
    workspaces[code] = {
      config: parseJsonCol<StationConfig>(row.config, {} as StationConfig),
      days: parseJsonCol<Record<string, DailyReport>>(row.days, {}),
      updated: Number(row.updated_ms) || Date.now(),
      ...(row.demo ? { demo: true } : {}),
    };
  }

  const imported: Record<string, StationFeed> = {};
  for (const row of importedRows) {
    const code = String(row.station_code);
    const feed = parseJsonCol<StationFeed>(row.feed, {} as StationFeed);
    if (!feed.updated && row.updated_ms) {
      feed.updated = Number(row.updated_ms);
    }
    imported[code] = feed;
  }

  const devMessages: DeveloperMessage[] = devMsgRows.map((row) =>
    parseJsonCol<DeveloperMessage>(row.payload, {
      id: String(row.id),
      subject: '',
      body: '',
      targetMode: 'all',
      createdAt: Number(row.created_ms) || Date.now(),
    })
  );

  return {
    adminHash: meta?.admin_hash ? String(meta.admin_hash) : null,
    devHash: meta?.dev_hash ? String(meta.dev_hash) : null,
    developerGmail: meta?.developer_gmail ? String(meta.developer_gmail) : '',
    gmailUseDatabase:
      typeof meta?.gmail_use_database === 'boolean' ? meta.gmail_use_database : true,
    stationGmailRules: parseJsonCol<Record<string, boolean>>(
      meta?.station_gmail_rules,
      {}
    ),
    stationLink: meta?.station_link ? String(meta.station_link) : '/',
    stations,
    admins,
    workspaces,
    imported,
    devMessages,
  };
}

export async function saveDb(db: DatabaseSchema): Promise<void> {
  if (!isNeonConfigured()) {
    saveLocalDb(db);
    return;
  }
  const sql = getSql();
  await persistFullDbToNeon(sql, db);
}

export async function saveStationWorkspace(
  stationCode: string,
  ws: StoredWorkspace
): Promise<void> {
  if (!isNeonConfigured()) {
    const db = ensureLocalDb();
    db.workspaces[stationCode] = ws;
    saveLocalDb(db);
    return;
  }

  const sql = getSql();
  await ensureNeonSchema(sql);
  await sql`
    INSERT INTO toink_workspaces (station_code, config, days, updated_ms, demo)
    VALUES (
      ${stationCode},
      ${JSON.stringify(ws.config)}::jsonb,
      ${JSON.stringify(ws.days)}::jsonb,
      ${Math.trunc(ws.updated || Date.now())},
      ${Boolean(ws.demo)}
    )
    ON CONFLICT (station_code) DO UPDATE SET
      config = EXCLUDED.config,
      days = EXCLUDED.days,
      updated_ms = EXCLUDED.updated_ms,
      demo = EXCLUDED.demo
  `;
}
