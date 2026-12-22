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
    expect(container.textContent).toContain(
      'No plano anual, o pagamento é único e libera 12 meses de acesso. Ele não renova sozinho. Você pode desistir em até 7 dias corridos do pagamento, na compra e em cada renovação anual, com devolução integral. Depois desse prazo, não há devolução proporcional, salvo quando a lei exigir, e o acesso continua até o fim do período pago.'
    );
    expect(titulos.map((t) => parseInt(t, 10))).toEqual(titulos.map((_, i) => i + 1));
  });
});
