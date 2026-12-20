import type { DeveloperMessage } from '../types/toink';

export const LOCAL_DEV_GMAIL_KEY = 'toink_dev_local_gmail';
export const LOCAL_DEV_MESSAGES_KEY = 'toink_dev_local_messages';
export const LOCAL_STATION_GMAILS_KEY = 'toink_station_local_gmails';
export const LOCAL_STATION_GMAIL_RULE_PREFIX = 'toink_station_gmail_db_';

export interface LocalStationGmailRecord {
  code: string;
  name: string;
  gmail: string;
  updatedAt: number;
}

export function loadLocalDeveloperGmail(): string {
  try {
    return (localStorage.getItem(LOCAL_DEV_GMAIL_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function saveLocalDeveloperGmail(gmail: string): void {
  try {
    const cleaned = gmail.trim();
    if (cleaned) {
      localStorage.setItem(LOCAL_DEV_GMAIL_KEY, cleaned);
    } else {
      localStorage.removeItem(LOCAL_DEV_GMAIL_KEY);
    }
  } catch {
    // ignore storage quota errors
  }
}

export function loadLocalDeveloperMessages(): DeveloperMessage[] {
  try {
    const raw = localStorage.getItem(LOCAL_DEV_MESSAGES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as DeveloperMessage[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalDeveloperMessages(messages: DeveloperMessage[]): void {
  try {
    localStorage.setItem(LOCAL_DEV_MESSAGES_KEY, JSON.stringify(messages.slice(0, 200)));
  } catch {
    // ignore storage quota errors
  }
}

export function loadAllLocalStationGmails(): Record<string, LocalStationGmailRecord> {
  try {
    const raw = localStorage.getItem(LOCAL_STATION_GMAILS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, LocalStationGmailRecord>)
      : {};
  } catch {
    return {};
  }
}

export function getLocalStationGmail(code: string): string {
  const all = loadAllLocalStationGmails();
  return (all[code]?.gmail || '').trim();
}

export function setLocalStationGmail(code: string, name: string, gmail: string): void {
  try {
    const all = loadAllLocalStationGmails();
    const cleaned = gmail.trim();
    if (cleaned) {
      all[code] = { code, name, gmail: cleaned, updatedAt: Date.now() };
    } else {
      delete all[code];
    }
    localStorage.setItem(LOCAL_STATION_GMAILS_KEY, JSON.stringify(all));
  } catch {
    // ignore storage quota errors
  }
}

export function loadStationGmailLocalPref(code: string): boolean {
  try {
    const raw = localStorage.getItem(`${LOCAL_STATION_GMAIL_RULE_PREFIX}${code}`);
    if (raw === 'off') return false;
    return true;
  } catch {
    return true;
  }
}

export function saveStationGmailLocalPref(code: string, useDb: boolean): void {
  try {
    localStorage.setItem(`${LOCAL_STATION_GMAIL_RULE_PREFIX}${code}`, useDb ? 'on' : 'off');
  } catch {
    // ignore storage quota errors
  }
}
