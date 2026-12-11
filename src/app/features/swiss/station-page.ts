import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, effect, inject, input, viewChild
} from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import type * as Leaflet from 'leaflet';
import { map, switchMap, timer } from 'rxjs';
import { I18nService } from '../../core/i18n/i18n.service';
import { TranslatedTitleStrategy } from '../../core/i18n/translated-title.strategy';
import { EstimatedPosition, estimatePosition } from './estimate';
import { PollState, SwissBoard, SwissDeparture, SwissKind, SwissTransport } from './swiss-api';
import { KIND_COLOURS, LineBadge, kindKey } from './swiss-ui';

/** How often countdowns and map positions are recomputed from the data already loaded (no request). */
export const TICK_MS = 5_000;
const KIND_ORDER: SwissKind[] = ['train', 'tram', 'bus', 'boat', 'cableway', 'other'];
const LOADING: PollState<SwissBoard> = { status: 'loading', value: null, at: 0 };

interface Vehicle {
  departure: SwissDeparture;
  position: EstimatedPosition;
}

@Component({
  selector: 'app-station-page',
  imports: [RouterLink, LineBadge],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nav class="crumbs" aria-label="Breadcrumb"><a routerLink="/">{{ i18n.t('nav.home') }}</a></nav>

    @switch (live().status) {
      @case ('loading') { <p class="hint" role="status">{{ i18n.t('board.loading') }}</p> }
      @case ('error') {
        @if (!live().value) {
          <p class="notice notice-error" role="alert">{{ i18n.t('board.error') }}</p>
        }
      }
    }

    @let b = live().value;
    @if (b) {
      @if (!b.station) {
        <p class="notice">{{ i18n.t('board.unknown') }} <a routerLink="/">{{ i18n.t('notFound.back') }}</a></p>
      } @else {
        <section class="hero hero-stop">
          <h1>{{ b.station.name }}</h1>
          @if (b.station.lat !== null) {
            <p class="stop-sub"><a [href]="osmUrl(b.station.lat, b.station.lon!)" rel="noopener">{{ i18n.t('board.map') }}</a></p>
          }
        </section>

        @if (kinds().length > 1) {
          <div class="chips" role="group" [attr.aria-label]="i18n.t('kind.all')">
            @for (k of kindOptions(); track k) {
              <button type="button" class="chip" [attr.aria-pressed]="activeKind() === k" (click)="setKind(k)">{{ i18n.t(kindKey(k)) }}</button>
            }
          </div>
        }
      }
    }

    <!-- The map element stays in the page (hidden until there is a station) so Leaflet is created once. -->
    <div class="station-layout" [hidden]="!b?.station">
      <div class="board-col">
        @if (b?.station; as station) {
        <div class="board" tabindex="0" role="region" [attr.aria-label]="i18n.t('board.caption', { station: station.name })">
          <table>
            <caption class="sr-only">{{ i18n.t('board.caption', { station: station.name }) }}</caption>
            <thead>
              <tr>
                <th scope="col">{{ i18n.t('board.time') }}</th>
                <th scope="col">{{ i18n.t('board.line') }}</th>
                <th scope="col">{{ i18n.t('board.to') }}</th>
                <th scope="col">{{ i18n.t('board.platform') }}</th>
                <th scope="col" class="num">{{ i18n.t('board.in') }}</th>
              </tr>
            </thead>
            <tbody>
              @for (d of departures(); track d.key) {
                @let away = minutesAway(d);
                <tr [class.soon]="away < 2">
                  <td class="time">
                    {{ i18n.clock(d.planned) }}
                    @if (d.delay === null) {
                      <span class="sr-only">{{ i18n.t('board.noLive') }}</span>
                    } @else if (d.delay > 0) {
                      <span class="delay" aria-hidden="true">+{{ d.delay }}</span><span class="sr-only">{{ i18n.t('board.late', { count: d.delay }) }}</span>
                    } @else {
                      <span class="sr-only">{{ i18n.t('board.onTime') }}</span>
                    }
                  </td>
                  <td><app-line-badge [line]="d.line" [kind]="d.kind" /></td>
                  <td class="towards">
                    {{ d.to }}
                    @if (d.occupancy2nd; as occ) {
                      <span class="occ" role="img" [attr.data-level]="occ" [attr.aria-label]="i18n.t(occKey(occ))" [attr.title]="i18n.t(occKey(occ))"><i></i><i></i><i></i></span>
                    }
                  </td>
                  <td class="platform">
                    @if (d.newPlatform) {
                      <span class="platform-changed" [attr.title]="i18n.t('board.platformChanged', { platform: d.newPlatform })">{{ d.newPlatform }}</span>
                      <span class="sr-only">{{ i18n.t('board.platformChanged', { platform: d.newPlatform }) }}</span>
                    } @else {
                      {{ d.platform }}
                    }
                  </td>
                  <td class="num">{{ away < 1 ? i18n.t('board.now') : away < 60 ? i18n.t('board.minutes', { count: away }) : '' }}</td>
                </tr>
              } @empty {
                <tr><td colspan="5" class="empty">{{ activeKind() === 'all' ? i18n.t('board.none') : i18n.t('board.noneKind') }}</td></tr>
              }
            </tbody>
          </table>
        </div>
        <p class="hint" role="status">
          @if (live().status === 'error') {
            <span class="text-warn">{{ i18n.t('board.stale', { time: i18n.clockSeconds(live().at) }) }}</span>
          } @else {
            {{ i18n.t('board.updated', { time: i18n.clockSeconds(live().at) }) }} · {{ i18n.t('board.refresh') }}
          }
        </p>
        }
      </div>
      <aside class="map-col">
        @if (b?.station) {
        <section class="map-section" aria-labelledby="map-heading">
          <h2 id="map-heading">{{ i18n.t('map.heading') }}</h2>
          <p class="hint">{{ i18n.t('map.note') }}</p>
          <p class="hint" role="status">
            @if (recent().status === 'loading') { {{ i18n.t('map.loading') }} } @else { {{ i18n.t('map.count', { count: vehicles().length }) }} }
          </p>
        </section>
        }
        <div #map class="live-map" role="region" [attr.aria-label]="i18n.t('map.label')"></div>
      </aside>
    </div>
  `
})
export class StationPage {
  protected readonly i18n = inject(I18nService);
  private readonly api = inject(SwissTransport);
  private readonly router = inject(Router);
  private readonly titles = inject(TranslatedTitleStrategy);
  private readonly mapEl = viewChild.required<ElementRef<HTMLElement>>('map');
  private readonly destroyRef = inject(DestroyRef);

  readonly stationId = input.required<string>();
  /** Kind filter from the query string (?kind=tram). */
  readonly kind = input('', { transform: (v: string | undefined) => v ?? '' });

  protected readonly kindKey = kindKey;
  protected readonly now = toSignal(timer(0, TICK_MS).pipe(map(() => Date.now())), { initialValue: Date.now() });

  private readonly stationId$ = toObservable(this.stationId);
  protected readonly live = toSignal(this.stationId$.pipe(switchMap(id => this.api.liveBoard(id))), { initialValue: LOADING });
  protected readonly recent = toSignal(this.stationId$.pipe(switchMap(id => this.api.recentJourneys(id))), { initialValue: LOADING });

  protected readonly kinds = computed(() => {
    const present = new Set((this.live().value?.departures ?? []).map(d => d.kind));
    return KIND_ORDER.filter(k => present.has(k));
  });
  protected readonly kindOptions = computed<(SwissKind | 'all')[]>(() => ['all', ...this.kinds()]);
  protected readonly activeKind = computed<SwissKind | 'all'>(() => {
    const k = this.kind() as SwissKind;
    return this.kinds().includes(k) ? k : 'all';
  });

  /** Upcoming departures; ones that have left since the last refresh disappear without waiting for it. */
  protected readonly departures = computed(() => {
    const now = this.now(), kind = this.activeKind();
    return (this.live().value?.departures ?? []).filter(d => d.expected > now - 30_000 && (kind === 'all' || d.kind === kind)).slice(0, 25);
  });

  /** Vehicles that left this station recently, placed where they probably are now. */
  protected readonly vehicles = computed<Vehicle[]>(() => {
    const now = this.now(), kind = this.activeKind();
    const out: Vehicle[] = [];
    for (const departure of this.recent().value?.departures ?? []) {
      if (kind !== 'all' && departure.kind !== kind) continue;
      const position = estimatePosition(departure.stops, now);
      if (position) out.push({ departure, position });
    }
    return out;
  });

  private leaflet: typeof Leaflet | null = null;
  private map: Leaflet.Map | null = null;
  private lines: Leaflet.LayerGroup | null = null;
  private readonly markers = new Map<string, Leaflet.CircleMarker>();
  private centredOn = '';

  constructor() {
    afterNextRender(async () => {
      // Leaflet is CommonJS: production builds put its API on the default export, the dev server on the module itself.
      const module = await import('leaflet');
      const L = ((module as unknown as { default?: typeof Leaflet }).default ?? module) as typeof Leaflet;
      this.leaflet = L;
      this.map = L.map(this.mapEl().nativeElement, { preferCanvas: true, center: [46.8, 8.2], zoom: 8 });
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
      }).addTo(this.map);
      this.lines = L.layerGroup().addTo(this.map);
      // The map element is hidden until the first board arrives; Leaflet must re-measure when it appears or resizes.
      const resize = new ResizeObserver(() => {
        this.map?.invalidateSize();
        this.centre();
      });
      resize.observe(this.mapEl().nativeElement);
      this.destroyRef.onDestroy(() => resize.disconnect());
      this.centre();
      this.drawLines();
      this.drawVehicles(this.vehicles());
    });
    effect(() => {
      this.live();
      this.centre();
    });
    effect(() => {
      this.recent();
      this.activeKind();
      this.drawLines();
    });
    effect(() => this.drawVehicles(this.vehicles()));
    // The tab (and a bookmark) names the station once it is known.
    effect(() => this.titles.setSubject(this.live().value?.station?.name ?? null));
    this.destroyRef.onDestroy(() => this.map?.remove());
  }

  protected minutesAway(d: SwissDeparture): number {
    return Math.max(0, Math.floor((d.expected - this.now()) / 60_000));
  }

  protected occKey(level: number) {
    return `board.occ${level as 1 | 2 | 3}` as const;
  }

  protected osmUrl(lat: number, lon: number): string {
    return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=16/${lat}/${lon}`;
  }

  protected setKind(kind: SwissKind | 'all'): void {
    void this.router.navigate([], { queryParams: { kind: kind === 'all' ? null : kind }, replaceUrl: true });
  }

  /** Centre on the station once per station, then leave the view to the visitor. */
  private centre(): void {
    const station = this.live().value?.station;
    const el = this.mapEl().nativeElement;
    if (!this.map || !station || station.lat === null || station.lon === null || this.centredOn === station.id || !el.offsetWidth) return;
    this.centredOn = station.id;
    this.map.invalidateSize();
    this.map.setView([station.lat, station.lon], 12);
  }

  /** Faint straight lines along each recent journey's stops. */
  private drawLines(): void {
    const L = this.leaflet;
    if (!L || !this.lines) return;
    this.lines.clearLayers();
    const kind = this.activeKind();
    for (const d of this.recent().value?.departures ?? []) {
      if (kind !== 'all' && d.kind !== kind) continue;
      const points = d.stops.filter(s => s.lat !== null && s.lon !== null).map(s => [s.lat!, s.lon!] as [number, number]);
      if (points.length > 1) L.polyline(points, { color: KIND_COLOURS[d.kind], weight: 2, opacity: 0.25, interactive: false }).addTo(this.lines);
    }
  }

  /** Markers are moved, not recreated, so an open popup stays open between ticks. Popup text is set as text, never HTML. */
  private drawVehicles(vehicles: Vehicle[]): void {
    const L = this.leaflet, mapRef = this.map;
    if (!L || !mapRef) return;
    const seen = new Set<string>();
    for (const { departure: d, position: p } of vehicles) {
      seen.add(d.key);
      let marker = this.markers.get(d.key);
      if (!marker) {
        marker = L.circleMarker([p.lat, p.lon], { radius: 7, weight: 2, color: '#fff', fillColor: KIND_COLOURS[d.kind], fillOpacity: 1 })
          .bindTooltip(d.line, { permanent: true, direction: 'right', offset: [6, 0], className: 'vehicle-label' })
          .addTo(mapRef);
        this.markers.set(d.key, marker);
      } else {
        marker.setLatLng([p.lat, p.lon]);
      }
      marker.bindPopup(() => this.popup(d, p));
    }
    for (const [key, marker] of this.markers) {
      if (!seen.has(key)) {
        marker.remove();
        this.markers.delete(key);
      }
    }
  }

  private popup(d: SwissDeparture, p: EstimatedPosition): HTMLElement {
    const box = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = `${d.line} → ${d.to}`;
    const where = document.createElement('div');
    where.textContent = p.atStop ? this.i18n.t('map.at', { stop: p.from }) : this.i18n.t('map.next', { stop: p.to ?? '' });
    const delay = document.createElement('div');
    delay.textContent = d.delay === null ? this.i18n.t('board.noLive') : d.delay > 0 ? this.i18n.t('board.late', { count: d.delay }) : this.i18n.t('board.onTime');
    box.append(title, where, delay);
    return box;
  }
}
