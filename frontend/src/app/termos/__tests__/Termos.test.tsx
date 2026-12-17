import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';

vi.mock('@/components/marketing/PublicNavbar', () => ({ PublicNavbar: () => null }));
vi.mock('@/components/marketing/PublicFooter', () => ({ PublicFooter: () => null }));
vi.mock('@/components/theme/ForcedLight', () => ({ ForcedLight: ({ children }: { children?: React.ReactNode }) => children ?? null }));

const { default: TermosPage } = await import('../page');

describe('Termos de Uso', () => {
  it('fica no tema claro', () => {
    const { container } = render(<TermosPage />);
    expect(container.textContent).toContain('Termos de Uso');
    expect(container.querySelector('.dark')).toBeNull();
    expect(container.querySelector('.section-eyebrow')).toBeNull();
  });

  it('traz a regra de reembolso, com as seções numeradas em sequência', () => {
    const { container } = render(<TermosPage />);
    expect(container.textContent).toContain('até 7 dias corridos do primeiro pagamento');
    const titulos = [...container.querySelectorAll('h2')].map((h) => h.textContent ?? '');
    expect(titulos).toContain('5. Cancelamento e reembolso');
    expect(titulos.map((t) => parseInt(t, 10))).toEqual(titulos.map((_, i) => i + 1));
  });
});
