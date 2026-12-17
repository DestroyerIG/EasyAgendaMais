/**
 * Mantém a sessão da Evolution "offline" para o celular do negócio continuar recebendo notificações.
 *
 * O WhatsApp segura as notificações do celular enquanto um aparelho conectado parece online. O Baileys
 * 7.0.0-rc.9 se anuncia online a cada atualização das credenciais, mesmo com `alwaysOnline: false`
 * (https://github.com/WhiskeySockets/Baileys/issues/2246). Aqui desfazemos isso ao conectar, depois de
 * cada envio e a cada minuto. Pode sair quando a Evolution usar um Baileys corrigido.
 *
 * A rotina de cada minuto também corrige o negócio marcado como conectado cuja instância fechou ou sumiu.
 */
import { prisma } from '../../config/prisma.js';
import logger from '../../utils/logger.js';
import { estadoDaConexao, setInstanceOffline } from '../evolutionApiService.js';
import { registrarDesconexao } from './whatsappDesconexao.js';

/** Espera o Baileys terminar de se anunciar; envios em sequência viram um aviso só. */
const ESPERA_MS = 3_000;
const agendados = new Map<string, NodeJS.Timeout>();

/** Nunca lança: perder um aviso só atrasa a notificação até a próxima rodada. Devolve se deu certo. */
const marcarOffline = async (instanceName: string): Promise<boolean> => {
  try {
    await setInstanceOffline(instanceName);
    return true;
  } catch (err) {
    logger.debug({ err, instanceName }, 'Presença: não consegui marcar a instância como offline');
    return false;
  }
};

export const agendarOffline = (instanceName: string | null | undefined): void => {
  const nome = instanceName?.trim().toLowerCase();
  if (!nome) return;
  clearTimeout(agendados.get(nome));
  const timer = setTimeout(() => {
    agendados.delete(nome);
    void marcarOffline(nome);
  }, ESPERA_MS);
  timer.unref();
  agendados.set(nome, timer);
};

export const marcarConectadasOffline = async (): Promise<void> => {
  try {
    const negocios = await prisma.business.findMany({
      where: { whatsappConnectedAt: { not: null }, whatsappInstanceName: { not: null } },
      select: { whatsappInstanceName: true },
    });
    for (const { whatsappInstanceName } of negocios) {
      if (!whatsappInstanceName?.trim() || await marcarOffline(whatsappInstanceName)) continue;
      // Desconexão que o sistema não viu (instância apagada no Evolution Manager, logout pelo celular sem
      // aviso): o negócio deixa de aparecer como conectado. "connecting" pode ser uma reconexão rápida.
      const estado = await estadoDaConexao(whatsappInstanceName);
      if (estado === 'close' || estado === 'inexistente') {
        logger.info({ instanceName: whatsappInstanceName, estado }, 'Presença: instância marcada como conectada não está; corrigindo');
        await registrarDesconexao(whatsappInstanceName);
      }
    }
  } catch (err) {
    logger.warn({ err }, 'Presença: falha ao marcar as instâncias conectadas como offline');
  }
};
