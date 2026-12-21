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
  it('apresenta o programa e a regra dos 3 ativos', () => {
    const { container, getByTestId } = render(<EmbaixadoresPage />);
    expect(container.textContent).toContain('Seja embaixador');
    expect(container.textContent).toContain('Como funciona');
    expect(container.textContent).toContain('3 indicados ativos');
    expect(container.textContent).toContain('30 dias para repor');
    expect(container.textContent).not.toMatch(/a cada período|novos negócios pagantes/);
    expect(getByTestId('formulario').getAttribute('data-modo')).toBe('publico');
  });

  it('explica o link, os 60 dias e os 30% do indicado', () => {
    const { container } = render(<EmbaixadoresPage />);
    expect(container.textContent?.toLowerCase()).toContain('seu link');
    expect(container.textContent).toContain('60 dias');
    expect(container.textContent).toContain('30%');
    expect(container.textContent).toContain('Indicar o próprio negócio');
  });

  it('promete a resposta por e-mail, que é o aviso que sai sozinho', () => {
    const { container } = render(<EmbaixadoresPage />);
    expect(container.textContent).toContain('Você recebe a resposta por e-mail');
    expect(container.textContent).not.toMatch(/respo(sta|nde) pelo WhatsApp/);
  });

  it('fica no tema claro e tem metadados', () => {
    const { container } = render(<EmbaixadoresPage />);
    expect(container.querySelector('.dark')).toBeNull();
    expect(String(metadata.title)).toContain('Embaixador');
  });

  it('promete só o que o painel entrega: resultados, textos e artes', () => {
    const { container } = render(<EmbaixadoresPage />);
    expect(container.textContent).toContain('no menu "Embaixador" do seu painel');
    expect(container.textContent).not.toMatch(/vídeo/i);
    expect(container.textContent).toContain('também pode usar suas próprias fotos');
  });
});
