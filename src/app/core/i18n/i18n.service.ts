import { DOCUMENT } from '@angular/common';
import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { DE } from './de';
import { EN, TranslationKey } from './en';
import { FR } from './fr';
import { IT } from './it';

/** Interface languages, each named in its own language. */
export const LANGUAGES = [
  { code: 'en', name: 'English', locale: 'en-GB' },
  { code: 'de', name: 'Deutsch', locale: 'de-CH' },
  { code: 'fr', name: 'Français', locale: 'fr-CH' },
  { code: 'it', name: 'Italiano', locale: 'it-CH' }
] as const;

export type Lang = (typeof LANGUAGES)[number]['code'];

const STORAGE_KEY = 'abfahrt-lang';
export const DICTIONARIES: Record<Lang, Record<TranslationKey, string>> = { en: EN, de: DE, fr: FR, it: IT };

export function isLang(value: string | null | undefined): value is Lang {
  return LANGUAGES.some(language => language.code === value);
}

/** Saved choice first, then the browser language, then English. */
export function initialLanguage(saved: string | null, browser: string | undefined): Lang {
  if (isLang(saved)) return saved;
  const prefix = browser?.toLowerCase().slice(0, 2);
  return isLang(prefix) ? prefix : 'en';
}

/**
 * Runtime translations without a library: the language is a signal, so every template that calls
 * t() re-renders when it changes. Values are inserted as text, never as HTML.
 */
@Injectable({ providedIn: 'root' })
export class I18nService {
  private readonly document = inject(DOCUMENT);
  readonly lang = signal<Lang>(initialLanguage(readSaved(), this.document.defaultView?.navigator.language));
  readonly locale = computed(() => LANGUAGES.find(language => language.code === this.lang())!.locale);
  private readonly numbers = computed(() => new Intl.NumberFormat(this.locale()));
  private readonly clockFormat = computed(() => new Intl.DateTimeFormat(this.locale(), { timeZone: 'Europe/Zurich', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }));
  private readonly clockSecondsFormat = computed(() => new Intl.DateTimeFormat(this.locale(), { timeZone: 'Europe/Zurich', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }));

  constructor() {
    effect(() => {
      const lang = this.lang();
      this.document.documentElement.lang = lang;
      try {
        localStorage.setItem(STORAGE_KEY, lang);
      } catch {
        // Storage can be unavailable (private mode); the choice then lasts for this visit only.
      }
    });
  }

  use(lang: string): void {
    if (isLang(lang)) this.lang.set(lang);
  }

  t(key: TranslationKey, params?: Record<string, string | number>): string {
    const text = DICTIONARIES[this.lang()][key] ?? EN[key] ?? key;
    if (!params) return text;
    return text.replace(/\{(\w+)\}/g, (match, name: string) => {
      if (!(name in params)) return match;
      const value = params[name];
      return typeof value === 'number' ? this.numbers().format(value) : value;
    });
  }

  /** "16:05" in Swiss time, whatever the visitor's time zone. */
  clock(ms: number): string {
    return this.clockFormat().format(ms);
  }

  /** "16:05:42" in Swiss time. */
  clockSeconds(ms: number): string {
    return this.clockSecondsFormat().format(ms);
  }

  /** "350 m", "1.2 km" */
  distance(metres: number): string {
    return metres < 1000 ? `${this.numbers().format(Math.round(metres / 10) * 10)} m` : `${new Intl.NumberFormat(this.locale(), { maximumFractionDigits: 1 }).format(metres / 1000)} km`;
  }
}

function readSaved(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}
