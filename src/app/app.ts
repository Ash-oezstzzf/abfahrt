import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import { I18nService, LANGUAGES } from './core/i18n/i18n.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a class="skip-link" href="#main">{{ i18n.t('nav.skip') }}</a>
    <header class="site-header">
      <a class="brand" routerLink="/">
        <span class="brand-mark" aria-hidden="true">▸</span>
        <span>{{ i18n.t('app.name') }}</span>
      </a>
      <label class="lang-picker">
        <span class="sr-only">{{ i18n.t('nav.language') }}</span>
        <select (change)="i18n.use($any($event.target).value)">
          @for (language of languages; track language.code) {
            <option [value]="language.code" [attr.lang]="language.code" [selected]="language.code === i18n.lang()">{{ language.name }}</option>
          }
        </select>
      </label>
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
  protected readonly languages = LANGUAGES;
  protected readonly sourceCode = 'https://github.com/Ash-oezstzzf/abfahrt';
}
