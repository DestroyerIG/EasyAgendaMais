import { describe, it, expect } from 'vitest';
import { mensagemAlerta, rotuloAcao, rotuloPlano, rotuloSegmento, ROTULO_STATUS } from '../adminRotulos';

describe('adminRotulos', () => {
  it('a mensagem de alerta usa só o primeiro nome do dono e cita o negócio', () => {
    const texto = mensagemAlerta('whatsapp', 'Carla Renata Silva', 'Studio Aurora');
    expect(texto.startsWith('Oi, Carla!')).toBe(true);
    expect(texto).toContain('Studio Aurora');
  });

  it('cada tipo de alerta tem o texto combinado', () => {
    expect(mensagemAlerta('cobranca', 'Ana', 'Ateliê X')).toBe(
      'Oi, Ana! Aqui é do EasyAgenda+. A mensalidade do Ateliê X ainda não foi confirmada. Quer ajuda para regularizar? Dá para pagar pelo Pix direto no painel.',
    );
    expect(mensagemAlerta('teste_sem_onboarding', 'Ana', 'Ateliê X')).toBe(
      'Oi, Ana! Aqui é do EasyAgenda+. O teste grátis do Ateliê X termina em breve e a configuração ainda não foi concluída. Quer ajuda para terminar?',
    );
    expect(mensagemAlerta('sem_agendamento', '  Ana  Lima', 'Ateliê X')).toBe(
      'Oi, Ana! Aqui é do EasyAgenda+. O Ateliê X não registra agendamentos há alguns dias. Está tudo certo por aí? Podemos ajudar?',
    );
  });

  it('nomes com $ entram como texto, sem virar padrão de substituição', () => {
    const texto = mensagemAlerta('whatsapp', 'R$$ Ana', 'Studio $& $$ Aurora');
    expect(texto.startsWith('Oi, R$$!')).toBe(true);
    expect(texto).toContain('do Studio $& $$ Aurora está');
  });

  it('dono vazio vira só "Oi!"', () => {
    expect(mensagemAlerta('cobranca', '   ', 'Ateliê X').startsWith('Oi! Aqui é do EasyAgenda+. A mensalidade do Ateliê X')).toBe(true);
    expect(mensagemAlerta('cobranca', '', 'Ateliê X').startsWith('Oi! ')).toBe(true);
  });

  it('rótulos de status, plano e segmento', () => {
    expect(ROTULO_STATUS.carencia).toBe('Em carência');
    expect(ROTULO_STATUS.teste_encerrado).toBe('Teste encerrado');
    // O filtro da lista de negócios sai destes rótulos.
    expect(ROTULO_STATUS.cortesia).toBe('Cortesia');
    expect(rotuloPlano('profissional')).toBe('Equipe');
    expect(rotuloPlano('desconhecido')).toBe('desconhecido');
    expect(rotuloSegmento('cilios_sobrancelhas')).toBe('Cílios e sobrancelhas');
  });

  it('rotuloAcao traduz os códigos da auditoria', () => {
    expect(rotuloAcao('TENANT_BLOCKED')).toBe('Conta bloqueada');
    expect(rotuloAcao('TENANT_UNBLOCKED')).toBe('Conta desbloqueada');
    expect(rotuloAcao('TRIAL_EXTENDED')).toBe('Teste grátis estendido');
    expect(rotuloAcao('conta_backup')).toBe('Backup da conta baixado');
  });

  it('rotuloAcao devolve o código quando não conhece e não confunde com propriedades do objeto', () => {
    expect(rotuloAcao('ALGO_NOVO')).toBe('ALGO_NOVO');
    expect(rotuloAcao('constructor')).toBe('constructor');
  });
});
