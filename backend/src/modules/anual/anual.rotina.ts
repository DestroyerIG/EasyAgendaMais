import { PLAN_CATALOG } from '../../config/planCatalog.js';
import { valorAnual } from '../../config/valorPlano.js';
import { emailService } from '../../services/emailService.js';
import logger from '../../utils/logger.js';
import { dataBr } from '../cortesias/cortesias.rules.js';
import { notificationsService } from '../notifications/notifications.service.js';
import { anualRepository } from './anual.repository.js';
import { limparMensal } from './anual.webhook.js';

const DIA_MS = 86_400_000;
const reais = (v: number): string => `R$ ${v.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;

export const anualRotina = {
  /** Termina o que o Asaas não deixou concluir na hora do pagamento. Devolve quantos ficaram prontos. */
  async limparPendentes(): Promise<number> {
    let prontos = 0;
    for (const c of await anualRepository.comLimpezaPendente()) {
      if (await limparMensal(c)) prontos += 1;
    }
    return prontos;
  },

  /** O anual não renova sozinho: avisa 30 e 7 dias antes do fim, uma vez cada, por e-mail e no sino. */
  async avisarRenovacoes(agora: Date = new Date()): Promise<{ enviados: number }> {
    let enviados = 0;
    for (const l of await anualRepository.aAvisar(agora)) {
      const janela = l.fim.getTime() - agora.getTime() <= 7 * DIA_MS ? 7 : 30;
      if (janela === 7 ? l.aviso7Em : l.aviso30Em) continue;
      try {
        // Marca antes de enviar: com duas rotinas ao mesmo tempo, só uma segue.
        if (!(await anualRepository.marcarAviso(l.contratoId, janela))) continue;
        const valor = valorAnual({ plan: l.plano, metadata: l.metadata }, l.plano);
        const title = janela === 7 ? 'Última semana do seu plano anual' : `Seu plano anual vai até ${dataBr(l.fim)}`;
        // Antes do e-mail: um endereço com problema não pode deixar a dona sem aviso nenhum.
        if (!(await notificationsService.jaAvisado(l.businessId, 'plano_anual', title, l.pagoEm))) {
          await notificationsService.notify(l.businessId, {
            type: 'plano_anual',
            title,
            description: `${valor === null ? 'Fale com a gente para renovar.' : `Renove por ${reais(valor)}.`} Ele acaba em ${dataBr(l.fim)} e não renova sozinho.`,
            link: '/planos',
          });
        }
        const { delivered } = await emailService.sendRenovacaoAnual({
          to: l.email,
          nome: l.nome,
          plano: PLAN_CATALOG[l.plano].nome,
          fim: l.fim,
          dias: janela,
          valor,
          link: `${process.env.FRONTEND_URL || 'http://localhost:3000'}/dashboard/planos`,
        });
        if (!delivered) throw new Error('Envio de e-mail não configurado');
        enviados += 1;
      } catch (err) {
        logger.error({ err, businessId: l.businessId, contratoId: l.contratoId }, 'Aviso de renovação do anual não enviado; tenta amanhã');
        await anualRepository.desmarcarAviso(l.contratoId, janela).catch((e: unknown) => {
          logger.error({ err: e, contratoId: l.contratoId }, 'Falha ao desmarcar o aviso de renovação');
        });
      }
    }
    return { enviados };
  },
};
