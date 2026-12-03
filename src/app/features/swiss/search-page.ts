import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { of, switchMap, timer } from 'rxjs';
import { I18nService } from '../../core/i18n/i18n.service';
import { SwissStation, SwissTransport } from './swiss-api';
import { KindLabel } from './swiss-ui';

/** Large stations offered before anything is typed. */
export const POPULAR_STATIONS = [
  { id: '8503000', name: 'Zürich HB' },
  { id: '8507000', name: 'Bern' },
  { id: '8500010', name: 'Basel SBB' },
  { id: '8501008', name: 'Genève' },
  { id: '8501120', name: 'Lausanne' },
  { id: '8505000', name: 'Luzern' },
  { id: '8505300', name: 'Lugano' },
  { id: '8506000', name: 'Winterthur' },
  { id: '8506302', name: 'St. Gallen' },
  { id: '8509000', name: 'Chur' }
] as const;

/** Wait for a pause in typing before asking the API, to keep requests low. */
const TYPING_PAUSE_MS = 250;

type LocationState = 'idle' | 'locating' | 'denied';

@Component({
  selector: 'app-search-page',
  imports: [RouterLink, KindLabel],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="hero">
      <h1><span class="live-dot" aria-hidden="true"></span> {{ i18n.t('home.heading') }}</h1>
      <p class="lead">{{ i18n.t('home.intro') }}</p>
    </section>

    <section class="search-panel" aria-labelledby="search-label">
      <label id="search-label" for="station-search">{{ i18n.t('search.label') }}</label>
      <div class="search-row">
        <input id="station-search" type="search" autocomplete="off" spellcheck="false" aria-describedby="search-hint"
               [value]="q()" (input)="setQuery($any($event.target).value)" />
        <button type="button" class="secondary" (click)="locate()" [disabled]="location() === 'locating'">{{ i18n.t('search.nearMe') }}</button>
      </div>
      <p id="search-hint" class="hint">{{ i18n.t('search.hint') }}</p>
      @switch (location()) {
        @case ('locating') { <p class="hint" role="status">{{ i18n.t('search.locating') }}</p> }
        @case ('denied') { <p class="notice" role="status">{{ i18n.t('search.locationDenied') }}</p> }
      }
    </section>

    <section aria-live="polite">
      @if (query().length >= 2) {
        @if (results.error()) {
          <p class="notice notice-error" role="alert">{{ i18n.t('search.error') }} <button type="button" (click)="results.reload()">{{ i18n.t('retry') }}</button></p>
        } @else if (results.isLoading()) {
          <p class="hint">{{ i18n.t('search.searching') }}</p>
        } @else if (results.value()?.length === 0) {
          <p class="notice">{{ i18n.t('search.noMatch', { query: query() }) }}</p>
        } @else {
          <ul class="stop-list">
            @for (s of results.value(); track s.id) {
              <li>
                <a class="stop-row" [routerLink]="['/station', s.id]">
                  <span class="stop-name">{{ s.name }}</span>
                  <span class="stop-row-meta"><app-kind-label [kind]="s.kind" /></span>
                </a>
              </li>
            }
          </ul>
        }
      } @else if (position()) {
        <h2>{{ i18n.t('search.nearby') }}</h2>
        @if (nearby.error()) {
          <p class="notice notice-error" role="alert">{{ i18n.t('search.error') }} <button type="button" (click)="nearby.reload()">{{ i18n.t('retry') }}</button></p>
        } @else if (nearby.isLoading()) {
          <p class="hint">{{ i18n.t('search.searching') }}</p>
        } @else {
          <ul class="stop-list">
            @for (s of nearby.value(); track s.id) {
              <li>
                <a class="stop-row" [routerLink]="['/station', s.id]">
                  <span class="stop-name">{{ s.name }}</span>
                  <span class="stop-row-meta">
                    <app-kind-label [kind]="s.kind" />
                    @if (s.distance !== null) { <span>{{ i18n.t('search.away', { distance: i18n.distance(s.distance) }) }}</span> }
                  </span>
                </a>
              </li>
            }
          </ul>
        }
      } @else {
        <h2>{{ i18n.t('search.popular') }}</h2>
        <ul class="city-grid station-grid">
          @for (s of popular; track s.id) {
            <li><a class="city-card station-card" [routerLink]="['/station', s.id]"><span class="city-name">{{ s.name }}</span></a></li>
          }
        </ul>
      }
    </section>
  `
})
export class SearchPage {
  protected readonly i18n = inject(I18nService);
  private readonly api = inject(SwissTransport);
  private readonly router = inject(Router);

  /** Search text, kept in the URL (?q=) so results survive a reload and can be shared. */
  readonly q = input('', { transform: (v: string | undefined) => v ?? '' });
  protected readonly query = computed(() => this.q().trim());
  protected readonly popular = POPULAR_STATIONS;
  protected readonly location = signal<LocationState>('idle');
  protected readonly position = signal<{ lat: number; lon: number } | null>(null);

  protected readonly results = rxResource({
    params: () => (this.query().length >= 2 ? this.query() : undefined),
    stream: ({ params }) => timer(TYPING_PAUSE_MS).pipe(switchMap(() => this.api.search(params)))
  });

  protected readonly nearby = rxResource({
    params: () => this.position() ?? undefined,
    stream: ({ params }) => (params ? this.api.nearby(params.lat, params.lon) : of([] as SwissStation[]))
  });

  protected setQuery(value: string): void {
    void this.router.navigate([], { queryParams: { q: value || null }, replaceUrl: true });
  }

  protected locate(): void {
    if (!navigator.geolocation) {
      this.location.set('denied');
      return;
    }
    this.location.set('locating');
    navigator.geolocation.getCurrentPosition(
      p => {
        this.location.set('idle');
        this.position.set({ lat: p.coords.latitude, lon: p.coords.longitude });
        this.setQuery('');
      },
      () => this.location.set('denied'),
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 }
    );
  }
}
