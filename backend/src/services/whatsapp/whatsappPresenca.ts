/**
 * Mantém a sessão da Evolution "offline" para o celular do negócio continuar recebendo notificações.
 *
 * O WhatsApp segura as notificações do celular enquanto um aparelho conectado parece online. O Baileys
 * 7.0.0-rc.9 se anuncia online a cada atualização das credenciais, mesmo com `alwaysOnline: false`
 * (https://github.com/WhiskeySockets/Baileys/issues/2246). Aqui desfazemos isso ao conectar, depois de
 * cada envio e a cada minuto. Pode sair quando a Evolution usar um Baileys corrigido.
 */
import { prisma } from '../../config/prisma.js';
import logger from '../../utils/logger.js';
import { setInstanceOffline } from '../evolutionApiService.js';

/** Espera o Baileys terminar de se anunciar; envios em sequência viram um aviso só. */
const ESPERA_MS = 3_000;
const agendados = new Map<string, NodeJS.Timeout>();

/** Nunca lança: perder um aviso só atrasa a notificação até a próxima rodada. */
const marcarOffline = async (instanceName: string): Promise<void> => {
  try {
    await setInstanceOffline(instanceName);
  } catch (err) {
    logger.debug({ err, instanceName }, 'Presença: não consegui marcar a instância como offline');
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
      if (whatsappInstanceName?.trim()) await marcarOffline(whatsappInstanceName);
    }
  } catch (err) {
    logger.warn({ err }, 'Presença: falha ao marcar as instâncias conectadas como offline');
  }
};
