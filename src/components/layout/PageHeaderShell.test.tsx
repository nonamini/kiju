import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { PageHeaderShell } from './PageHeaderShell';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

describe('PageHeaderShell', () => {
  it('renders back button, home link, title, badge, subtitle, and actions', () => {
    const onBack = vi.fn();
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <PageHeaderShell
          onBack={onBack}
          icon="🌳"
          title="Joseki Tree"
          titleBadge={<span>v1.6</span>}
          subtitle="Branch overview"
          actions={<button type="button">ActionBtn</button>}
        />
      </MemoryRouter>
    );

    expect(html).toContain('common.back');
    expect(html).toContain('common.home');
    expect(html).toContain('href="/"');
    expect(html).toContain('🌳');
    expect(html).toContain('Joseki Tree');
    expect(html).toContain('v1.6');
    expect(html).toContain('Branch overview');
    expect(html).toContain('ActionBtn');
  });

  it('supports custom leading slot without back/home controls', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <PageHeaderShell
          leading={<span>LOGO</span>}
          title="Kiju"
          subtitle="Portal"
          actions={<span>SETTINGS</span>}
        />
      </MemoryRouter>
    );

    expect(html).toContain('LOGO');
    expect(html).toContain('Kiju');
    expect(html).toContain('Portal');
    expect(html).toContain('SETTINGS');
    expect(html).not.toContain('href="/"');
    expect(html).not.toContain('←');
  });
});
