import { useEffect, useState } from 'react';

export type ButtonTheme = 'plain';

const STORAGE_KEY = 'toink_button_theme_v1';

export function getButtonTheme(): ButtonTheme {
  return 'plain';
}

export function applyButtonTheme(_theme: ButtonTheme = 'plain'): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.buttonTheme = 'plain';
  document.documentElement.classList.remove('dark');
}

export function setButtonTheme(_theme: ButtonTheme = 'plain'): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, 'plain');
    window.localStorage.removeItem('toink_admin_dark');
  } catch {
    // Ignore storage errors
  }
  applyButtonTheme('plain');
}

export function initButtonTheme(): ButtonTheme {
  try {
    window.localStorage.setItem(STORAGE_KEY, 'plain');
    window.localStorage.removeItem('toink_admin_dark');
  } catch {
    // Ignore storage errors
  }
  applyButtonTheme('plain');
  return 'plain';
}

export function useButtonTheme(): [ButtonTheme, (next: ButtonTheme) => void] {
  const [theme] = useState<ButtonTheme>('plain');

  useEffect(() => {
    applyButtonTheme('plain');
  }, []);

  return [theme, () => setButtonTheme('plain')];
}
