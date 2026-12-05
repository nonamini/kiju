import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { SettingsProvider } from '../contexts/SettingsContext';
import { HomePage } from './HomePage';

vi.mock('react-i18next', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-i18next')>();
  return {
    ...actual,
    useTranslation: () => ({
      t: (key: string) => key,
      i18n: { language: 'ja' },
    }),
  };
});

describe('HomePage', () => {
  it('renders cockpit launcher, summary strip, and recent games list', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <SettingsProvider>
          <HomePage />
        </SettingsProvider>
      </MemoryRouter>
    );

    expect(html).toContain('home.cards.study_title');
    expect(html).toContain('home.cards.match_title');
    expect(html).toContain('home.cards.quiz_title');
    expect(html).toContain('home.cards.library_title');
    expect(html).toContain('home.summary_streak');
    expect(html).toContain('home.open_stats_btn');
    expect(html).toContain('home.recent_games_title');
  });
});
