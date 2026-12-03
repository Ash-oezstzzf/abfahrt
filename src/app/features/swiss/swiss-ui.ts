import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { I18nService } from '../../core/i18n/i18n.service';
import { SwissKind } from './swiss-api';

/** Colour per kind of vehicle; white text on each meets WCAG AA (4.5:1). */
export const KIND_COLOURS: Record<SwissKind, string> = {
  train: '#2b3445',
  tram: '#1e5aa8',
  bus: '#2f6f4f',
  boat: '#0b6577',
  cableway: '#6b3fa0',
  other: '#5b6270'
};

const GLYPHS: Record<SwissKind, string> = { train: '🚆', tram: '🚋', bus: '🚌', boat: '⛴', cableway: '🚡', other: '•' };

export const kindKey = (kind: SwissKind | 'all') => `kind.${kind}` as const;

/** Line number in the colour of its kind, for example "S3" or "IR55". */
@Component({
  selector: 'app-line-badge',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="route-badge" [style.background]="colour()" style="color: #fff" [attr.title]="i18n.t(label())">{{ line() }}</span>`
})
export class LineBadge {
  protected readonly i18n = inject(I18nService);
  readonly line = input.required<string>();
  readonly kind = input.required<SwissKind>();
  protected readonly colour = computed(() => KIND_COLOURS[this.kind()]);
  protected readonly label = computed(() => kindKey(this.kind()));
}

/** Small label with an icon; the text is always there for screen readers. */
@Component({
  selector: 'app-kind-label',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="mode"><span aria-hidden="true">{{ glyph() }}</span> {{ i18n.t(label()) }}</span>`
})
export class KindLabel {
  protected readonly i18n = inject(I18nService);
  readonly kind = input.required<SwissKind>();
  protected readonly glyph = computed(() => GLYPHS[this.kind()]);
  protected readonly label = computed(() => kindKey(this.kind()));
}
