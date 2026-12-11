import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { RouterStateSnapshot, TitleStrategy } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { TranslatedTitleStrategy } from './translated-title.strategy';

function setup() {
  TestBed.configureTestingModule({ providers: [{ provide: TitleStrategy, useExisting: TranslatedTitleStrategy }] });
  const strategy = TestBed.inject(TranslatedTitleStrategy);
  const title = TestBed.inject(Title);
  const navigate = (key: string) => {
    strategy.buildTitle = () => key;
    strategy.updateTitle({} as RouterStateSnapshot);
    TestBed.tick();
  };
  return { strategy, title, navigate };
}

describe('TranslatedTitleStrategy', () => {
  it('is the router title strategy itself, so pages can add to the title', () => {
    const { strategy } = setup();
    expect(TestBed.inject(TitleStrategy)).toBe(strategy);
  });

  it('puts the station name first and drops it on the next navigation', () => {
    const { strategy, title, navigate } = setup();
    navigate('title.station');
    expect(title.getTitle()).toBe('Live departures · Abfahrt');
    strategy.setSubject('Lugano');
    TestBed.tick();
    expect(title.getTitle()).toBe('Lugano: Live departures · Abfahrt');
    navigate('title.home');
    expect(title.getTitle()).toBe('Abfahrt: live departures across Switzerland');
  });
});
