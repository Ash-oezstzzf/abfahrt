import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { I18nService } from '../../core/i18n/i18n.service';

@Component({
  selector: 'app-not-found-page',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="hero">
      <h1>{{ i18n.t('notFound.heading') }}</h1>
      <p><a routerLink="/">{{ i18n.t('notFound.back') }}</a></p>
    </section>
  `
})
export class NotFoundPage {
  protected readonly i18n = inject(I18nService);
}
