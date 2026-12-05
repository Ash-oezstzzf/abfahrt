import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { map, of, switchMap, timer } from 'rxjs';
import { I18nService } from '../../core/i18n/i18n.service';
import { PollState, SwissBoard, SwissStation, SwissTransport } from './swiss-api';
import { KindLabel, LineBadge } from './swiss-ui';

/** Large stations offered before anything is typed, with their canton. */
export const POPULAR_STATIONS = [
  { id: '8503000', name: 'Zürich HB', canton: 'ZH' },
  { id: '8507000', name: 'Bern', canton: 'BE' },
  { id: '8500010', name: 'Basel SBB', canton: 'BS' },
  { id: '8501008', name: 'Genève', canton: 'GE' },
  { id: '8501120', name: 'Lausanne', canton: 'VD' },
  { id: '8505000', name: 'Luzern', canton: 'LU' },
  { id: '8505300', name: 'Lugano', canton: 'TI' },
  { id: '8506000', name: 'Winterthur', canton: 'ZH' },
  { id: '8506302', name: 'St. Gallen', canton: 'SG' },
  { id: '8509000', name: 'Chur', canton: 'GR' }
] as const;

/** The station whose live board is shown on the home page. */
export const FEATURED_STATION = POPULAR_STATIONS[0];

/** Wait for a pause in typing before asking the API, to keep requests low. */
const TYPING_PAUSE_MS = 250;

type LocationState = 'idle' | 'locating' | 'denied';
const LOADING: PollState<SwissBoard> = { status: 'loading', value: null, at: 0 };

@Component({
  selector: 'app-search-page',
  imports: [RouterLink, KindLabel, LineBadge],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="hero-band">
      <div class="hero-inner">
        <p class="eyebrow"><span class="live-dot" aria-hidden="true"></span> {{ i18n.t('home.eyebrow') }}</p>
        <h1>{{ i18n.t('home.heading') }}</h1>
        <p class="lead">{{ i18n.t('home.intro') }}</p>

        <div class="search-panel" role="search">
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
        </div>
      </div>
      <svg class="alps" viewBox="0 0 1440 220" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">
        <path class="alps-far" d="M0 170 L90 120 L150 140 L240 70 L300 110 L360 90 L430 40 L520 110 L600 80 L680 125 L760 60 L840 100 L910 75 L1000 130 L1080 55 L1150 95 L1220 70 L1300 115 L1380 85 L1440 110 L1440 220 L0 220 Z" />
        <path class="alps-snow" d="M430 40 L452 58 L440 56 L428 66 L416 58 L405 62 Z M760 60 L782 80 L768 77 L757 88 L746 78 L738 82 Z M1080 55 L1104 77 L1090 74 L1078 86 L1066 76 L1058 80 Z M240 70 L258 86 L247 84 L238 92 L229 85 L222 87 Z" />
        <path class="alps-near" d="M0 200 L120 150 L210 175 L330 130 L420 170 L520 140 L640 180 L760 135 L880 172 L990 145 L1110 182 L1230 150 L1340 176 L1440 155 L1440 220 L0 220 Z" />
        <path class="alps-rail" d="M0 205 C 240 190, 420 214, 700 200 S 1180 188, 1440 202" />
        <path class="alps-sleepers" d="M0 205 C 240 190, 420 214, 700 200 S 1180 188, 1440 202" />
      </svg>
    </section>

    @if (query().length >= 2) {
      <section class="results" aria-live="polite">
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
      </section>
    } @else if (position()) {
      <section class="results" aria-live="polite">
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
      </section>
    } @else {
      <div class="home-grid">
        <section class="now-panel" aria-labelledby="now-heading">
          <div class="panel-head">
            <h2 id="now-heading"><span class="live-dot" aria-hidden="true"></span> {{ i18n.t('home.nowAt', { station: featured.name }) }}</h2>
            <a [routerLink]="['/station', featured.id]">{{ i18n.t('home.fullBoard') }} →</a>
          </div>
          <div class="board board-compact" tabindex="0" role="region" [attr.aria-label]="i18n.t('board.caption', { station: featured.name })">
            <table>
              <caption class="sr-only">{{ i18n.t('board.caption', { station: featured.name }) }}</caption>
              <thead>
                <tr>
                  <th scope="col">{{ i18n.t('board.time') }}</th>
                  <th scope="col">{{ i18n.t('board.line') }}</th>
                  <th scope="col">{{ i18n.t('board.to') }}</th>
                  <th scope="col" class="num">{{ i18n.t('board.platform') }}</th>
                </tr>
              </thead>
              <tbody>
                @for (d of preview(); track d.key) {
                  <tr>
                    <td class="time">
                      {{ i18n.clock(d.planned) }}
                      @if (d.delay && d.delay > 0) {
                        <span class="delay" aria-hidden="true">+{{ d.delay }}</span><span class="sr-only">{{ i18n.t('board.late', { count: d.delay }) }}</span>
                      }
                    </td>
                    <td><app-line-badge [line]="d.line" [kind]="d.kind" /></td>
                    <td class="towards">{{ d.to }}</td>
                    <td class="num platform">
                      @if (d.newPlatform) { <span class="platform-changed">{{ d.newPlatform }}</span> } @else { {{ d.platform }} }
                    </td>
                  </tr>
                } @empty {
                  <tr><td colspan="4" class="empty">{{ featuredBoard().status === 'loading' ? i18n.t('board.loading') : i18n.t('board.none') }}</td></tr>
                }
              </tbody>
            </table>
          </div>
          @if (featuredBoard().at) {
            <p class="hint">{{ i18n.t('board.updated', { time: i18n.clockSeconds(featuredBoard().at) }) }}</p>
          }
        </section>

        <section aria-labelledby="popular-heading">
          <h2 id="popular-heading">{{ i18n.t('search.popular') }}</h2>
          <ul class="station-grid">
            @for (s of popular; track s.id) {
              <li>
                <a class="station-card" [routerLink]="['/station', s.id]">
                  <span class="station-card-name">{{ s.name }}</span>
                  <span class="canton">{{ s.canton }}</span>
                </a>
              </li>
            }
          </ul>
        </section>
      </div>

      <section class="features" aria-labelledby="features-heading">
        <h2 id="features-heading" class="sr-only">{{ i18n.t('home.featuresHeading') }}</h2>
        <ul class="feature-grid">
          <li class="feature">
            <span class="feature-icon" aria-hidden="true">⏱</span>
            <h3>{{ i18n.t('feature.liveTitle') }}</h3>
            <p>{{ i18n.t('feature.liveBody') }}</p>
          </li>
          <li class="feature">
            <span class="feature-icon" aria-hidden="true">🗺</span>
            <h3>{{ i18n.t('feature.mapTitle') }}</h3>
            <p>{{ i18n.t('feature.mapBody') }}</p>
          </li>
          <li class="feature">
            <span class="feature-icon" aria-hidden="true">🗣</span>
            <h3>{{ i18n.t('feature.langTitle') }}</h3>
            <p>{{ i18n.t('feature.langBody') }}</p>
          </li>
        </ul>
      </section>
    }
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
  protected readonly featured = FEATURED_STATION;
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

  /** A live sample board on the home page, refreshed like the full board. */
  protected readonly featuredBoard = toSignal(this.api.liveBoard(FEATURED_STATION.id, 12), { initialValue: LOADING });
  private readonly now = toSignal(timer(0, 15_000).pipe(map(() => Date.now())), { initialValue: Date.now() });
  protected readonly preview = computed(() => {
    const now = this.now();
    return (this.featuredBoard().value?.departures ?? []).filter(d => d.expected > now - 30_000).slice(0, 7);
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
