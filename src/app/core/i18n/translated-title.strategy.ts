import { Injectable, effect, inject, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterStateSnapshot, TitleStrategy } from '@angular/router';
import { TranslationKey } from './en';
import { I18nService } from './i18n.service';

/**
 * Route titles are translation keys; the browser tab title follows the current language.
 * A page can name what it shows (a station), which then leads the title: "Lugano: Live departures · Abfahrt".
 */
@Injectable({ providedIn: 'root' })
export class TranslatedTitleStrategy extends TitleStrategy {
  private readonly title = inject(Title);
  private readonly i18n = inject(I18nService);
  private readonly key = signal<TranslationKey | null>(null);
  private readonly subject = signal<string | null>(null);

  constructor() {
    super();
    effect(() => {
      const key = this.key();
      if (!key) return;
      const subject = this.subject();
      const base = key === 'title.home' ? this.i18n.t(key) : `${this.i18n.t(key)} · ${this.i18n.t('app.name')}`;
      this.title.setTitle(subject ? `${subject}: ${base}` : base);
    });
  }

  override updateTitle(snapshot: RouterStateSnapshot): void {
    const key = this.buildTitle(snapshot) as TranslationKey | undefined;
    if (key) this.key.set(key);
    this.subject.set(null);
  }

  /** Names what the current page shows; cleared on the next navigation. */
  setSubject(subject: string | null): void {
    this.subject.set(subject);
  }
}
