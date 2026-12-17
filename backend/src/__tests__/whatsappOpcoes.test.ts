import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_OPCOES_LISTA, botoesLigados, codigoDaSessao, lerToque, montarBotaoDePagamento, montarEnvioInterativo, opcaoVoltar, opcoesDeHorarios,
  opcoesDeServicos, opcoesDeTextos, opcoesDoMenu, opcoesRemarcarOuCancelar, textoSemNumeros,
} from '../services/whatsapp/whatsappOpcoes.js';

const CODIGO = 'abcdef012345';
type Linha = { title: string; rowId: string; description?: string };
const secoes = (e: ReturnType<typeof montarEnvioInterativo>) => e?.corpo.sections as Array<{ title: string; rows: Linha[] }>;

describe('código da sessão', () => {
  const base = { id: 's1', step: 'choose_time', data: { availableSlots: ['09:00'] } };

  it('é o mesmo para a mesma pergunta', () => {
    expect(codigoDaSessao({ ...base })).toBe(codigoDaSessao({ ...base, data: { availableSlots: ['09:00'] } }));
  });

  it('muda com outra sessão, outra etapa ou outras opções', () => {
    const codigos = [
      base, { ...base, id: 's2' }, { ...base, step: 'choose_date' }, { ...base, data: { availableSlots: ['10:00'] } }, { ...base, data: null },
    ].map(codigoDaSessao);
    expect(new Set(codigos).size).toBe(5);
  });

  it('lê só ids do robô', () => {
    expect(lerToque(`ea:${CODIGO}:24`)).toEqual({ codigo: CODIGO, numero: 24 });
    for (const id of ['1', 'a24:24', `ea:${CODIGO}:`, `ea:${CODIGO}:100`, '', null, undefined]) expect(lerToque(id)).toBeNull();
  });
});

describe('montarEnvioInterativo', () => {
  it('lista de serviços: ids, preço na descrição e voltar no fim', () => {
    const texto = '✅ Olá, *Ana*!\n\n📋 *Escolha o serviço:*\n\n*1* • 💈 *Corte* — R$ 50.00 (30 min)\n\n*0* • ↩️ Voltar ao menu';
    const envio = montarEnvioInterativo(texto, opcoesDeServicos([{ name: 'Corte', price: '50', duracao: 30 }]), CODIGO);
    expect(envio).toEqual({
      rota: 'sendList',
      corpo: {
        title: '✅ Olá, Ana!',
        description: '📋 *Escolha o serviço:*',
        buttonText: 'Ver serviços',
        footerText: 'Toque no botão para escolher',
        sections: [
          { title: 'Opções', rows: [{ title: 'Corte', rowId: `ea:${CODIGO}:1`, description: 'R$ 50.00 (30 min)' }] },
          { title: 'Outras opções', rows: [{ title: '↩️ Voltar ao menu', rowId: `ea:${CODIGO}:0` }] },
        ],
      },
    });
  });

  it('botões: no máximo 3, com título e corpo preenchidos', () => {
    const envio = montarEnvioInterativo(
      'O que deseja fazer com o agendamento de 18/12/2026 às 14:00?\n\n*1* • 🔄 Remarcar\n*2* • ❌ Cancelar\n\n*0* • ↩️ Voltar ao menu',
      opcoesRemarcarOuCancelar(), CODIGO,
    );
    expect(envio?.rota).toBe('sendButtons');
    expect(envio?.corpo.title).toBe('O que deseja fazer com o agendamento de 18/12/2026 às 14:00?');
    expect(envio?.corpo.description).toBeTruthy();
    expect((envio?.corpo.buttons as Array<{ id: string }>).map((b) => b.id)).toEqual([1, 2, 0].map((n) => `ea:${CODIGO}:${n}`));
  });

  it('nome longo é cortado no título e aparece inteiro na descrição', () => {
    const nome = 'Design de sobrancelha com henna';
    const linha = secoes(montarEnvioInterativo('x', opcoesDeServicos([{ name: nome, price: 35, duracao: 20 }]), CODIGO))[0]!.rows[0]!;
    expect(Array.from(linha.title).length).toBeLessThanOrEqual(24);
    expect(linha.description).toBe(`${nome} · R$ 35.00 (20 min)`);
  });

  it('horários saem em seções, sem seção vazia', () => {
    const envio = montarEnvioInterativo('x', opcoesDeHorarios(['09:00', '11:30', '12:00', '18:00']), CODIGO);
    expect(secoes(envio).map((s) => [s.title, s.rows.length])).toEqual([['Manhã', 2], ['Tarde', 1], ['Noite', 1], ['Outras opções', 1]]);
    expect(secoes(montarEnvioInterativo('x', opcoesDeHorarios(['09:00']), CODIGO)).map((s) => s.title)).toEqual(['Manhã', 'Outras opções']);
  });

  it('um dia de 48 horários (de 15 em 15 min) vai em lista; com 49 vai em texto', () => {
    const dia = (q: number) => Array.from({ length: q }, (_, i) => {
      const m = 8 * 60 + i * 15;
      return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    });
    const texto = (horas: string[]) => ['Escolha um horário:', ...horas.map((h, i) => `*${i + 1}* • ${h}`), '*0* • Voltar ao menu'].join('\n');
    const envio = montarEnvioInterativo(texto(dia(48)), opcoesDeHorarios(dia(48)), CODIGO);
    expect(secoes(envio).flatMap((s) => s.rows)).toHaveLength(49);
    expect(montarEnvioInterativo(texto(dia(49)), opcoesDeHorarios(dia(49)), CODIGO)).toBeNull();
  });

  it('não monta quando passa do limite, falta opção ou o texto é longo demais', () => {
    const n = (q: number) => opcoesDeTextos(Array.from({ length: q }, (_, i) => `Opção ${i}`));
    expect(montarEnvioInterativo('x', n(MAX_OPCOES_LISTA - 1), CODIGO)).not.toBeNull();
    expect(montarEnvioInterativo('x', n(MAX_OPCOES_LISTA), CODIGO)).toBeNull();
    expect(montarEnvioInterativo('x', opcoesDoMenu([]), CODIGO)).toBeNull();
    expect(montarEnvioInterativo('a'.repeat(1100), opcaoVoltar(), CODIGO)).toBeNull();
  });

  it('tira só as linhas das opções; lista numerada do próprio negócio fica', () => {
    expect(textoSemNumeros('Promoções\n1 • Corte em dobro\n\n*0* • ↩️ Voltar ao menu', [0])).toBe('Promoções\n1 • Corte em dobro');
  });
});

describe('montarBotaoDePagamento', () => {
  it('abre o link e mantém o link no texto', () => {
    const url = 'https://pay.exemplo/abc';
    expect(montarBotaoDePagamento(`Pague aqui: ${url}`, url)).toEqual({
      rota: 'sendButtons',
      corpo: { title: '💳 Pagamento do sinal', description: `Pague aqui: ${url}`, buttons: [{ type: 'url', displayText: 'Pagar sinal', url }] },
    });
  });

  it('sem endereço web ou com texto longo demais, vai só em texto', () => {
    expect(montarBotaoDePagamento('x', 'pagar')).toBeNull();
    expect(montarBotaoDePagamento('a'.repeat(1100), 'https://pay.exemplo/abc')).toBeNull();
  });
});

describe('botoesLigados', () => {
  afterEach(() => vi.unstubAllEnvs());
  it('só para os negócios da variável; vazia desliga para todos', () => {
    vi.stubEnv('WHATSAPP_BOTOES_BUSINESS_IDS', '');
    expect(botoesLigados('b1')).toBe(false);
    vi.stubEnv('WHATSAPP_BOTOES_BUSINESS_IDS', 'b1, B2');
    expect([botoesLigados('b1'), botoesLigados('b2'), botoesLigados('b3'), botoesLigados(null)]).toEqual([true, true, false, false]);
  });
});
