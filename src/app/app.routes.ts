import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', title: 'title.home', loadComponent: () => import('./features/swiss/search-page').then(m => m.SearchPage) },
  { path: 'station/:stationId', title: 'title.station', loadComponent: () => import('./features/swiss/station-page').then(m => m.StationPage) },
  { path: '**', title: 'title.notFound', loadComponent: () => import('./features/not-found/not-found-page').then(m => m.NotFoundPage) }
];
