import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';

vi.mock('@/components/marketing/PublicNavbar', () => ({ PublicNavbar: () => null }));
vi.mock('@/components/marketing/PublicFooter', () => ({ PublicFooter: () => null }));
vi.mock('@/components/theme/ForcedLight', () => ({ ForcedLight: ({ children }: { children?: React.ReactNode }) => children ?? null }));
vi.mock('@/components/embaixadores/FormularioEmbaixador', () => ({
  FormularioEmbaixador: ({ modo }: { modo: string }) => <form data-testid="formulario" data-modo={modo} />,
}));

const { default: EmbaixadoresPage, metadata } = await import('../page');

describe('página /embaixadores', () => {
  it('apresenta o programa e a regra dos 3 pagantes', () => {
    const { container, getByTestId } = render(<EmbaixadoresPage />);
    expect(container.textContent).toContain('Seja embaixador');
    expect(container.textContent).toContain('Como funciona');
    expect(container.textContent).toContain('3 pagantes');
    expect(getByTestId('formulario').getAttribute('data-modo')).toBe('publico');
  });

  it('não promete link de indicação nesta etapa', () => {
    const { container } = render(<EmbaixadoresPage />);
    expect(container.textContent?.toLowerCase()).not.toContain('seu link');
  });

  it('fica no tema claro e tem metadados', () => {
    const { container } = render(<EmbaixadoresPage />);
    expect(container.querySelector('.dark')).toBeNull();
    expect(String(metadata.title)).toContain('Embaixador');
  });
});
