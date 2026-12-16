import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { SettingsProvider } from '../contexts/SettingsContext';
import { StatsPage } from './StatsPage';

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

describe('StatsPage', () => {
  it('renders header, MotivationDashboardSection, and maintenance section', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <SettingsProvider>
          <StatsPage />
        </SettingsProvider>
      </MemoryRouter>
    );

    expect(html).toContain('stats_page.title');
    expect(html).toContain('dashboard.section_title');
    expect(html).toContain('stats_page.maintenance_title');
    expect(html).toContain('stats_page.maintenance_empty');
  });
});
