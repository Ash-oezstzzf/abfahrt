import { ChangeDetectionStrategy, Component, DOCUMENT, afterNextRender, inject } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import { I18nService, LANGUAGES } from './core/i18n/i18n.service';
import { ThemeService } from './core/theme.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a class="skip-link" href="#main">{{ i18n.t('nav.skip') }}</a>
    <!-- Soft glows and a faint grid behind every page; they drift slowly as you scroll. -->
    <div class="backdrop" aria-hidden="true">
      <div class="orb orb-red"></div>
      <div class="orb orb-blue"></div>
      <div class="orb orb-green"></div>
      <div class="grid-layer"></div>
    </div>
    <header class="site-header">
      <a class="brand" routerLink="/">
        <span class="brand-mark" aria-hidden="true">▸</span>
        <span>{{ i18n.t('app.name') }}</span>
      </a>
      <div class="header-tools">
        <label class="lang-picker">
          <span class="sr-only">{{ i18n.t('nav.language') }}</span>
          <select (change)="i18n.use($any($event.target).value)">
            @for (language of languages; track language.code) {
              <option [value]="language.code" [attr.lang]="language.code" [selected]="language.code === i18n.lang()">{{ language.name }}</option>
            }
          </select>
        </label>
        <button type="button" class="theme-toggle" (click)="theme.toggle()"
          [attr.aria-label]="i18n.t(theme.theme() === 'dark' ? 'theme.toLight' : 'theme.toDark')">
          @if (theme.theme() === 'dark') {
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.5" /><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8" /></svg>
          } @else {
            <svg viewBox="0 0 24 24" aria-hidden="true"><path class="fill" d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" /></svg>
          }
        </button>
      </div>
    </header>
    <main id="main" tabindex="-1">
      <router-outlet />
    </main>
    <footer class="site-footer">
      <p>{{ i18n.t('footer.data') }} {{ i18n.t('footer.map') }}</p>
      <p><a [href]="sourceCode" rel="noopener">{{ i18n.t('footer.code') }}</a></p>
    </footer>
  `
})
export class App {
  protected readonly i18n = inject(I18nService);
  protected readonly theme = inject(ThemeService);
  protected readonly languages = LANGUAGES;
  protected readonly sourceCode = 'https://github.com/Ash-oezstzzf/abfahrt';

  constructor() {
    const document = inject(DOCUMENT);
    // Parallax: publish the scroll position as --sy (once per frame); the CSS moves the glows and
    // the Alps by a fraction of it. Nothing moves for visitors who prefer reduced motion.
    afterNextRender(() => {
      const view = document.defaultView;
      if (!view || view.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const root = document.documentElement;
      let queued = false;
      const update = () => {
        queued = false;
        root.style.setProperty('--sy', String(Math.round(view.scrollY)));
      };
      view.addEventListener('scroll', () => {
        if (!queued) {
          queued = true;
          view.requestAnimationFrame(update);
        }
      }, { passive: true });
      update();
    });
  }
}
