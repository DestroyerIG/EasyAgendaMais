import { emailService } from '../../services/emailService.js';
import logger from '../../utils/logger.js';
import { conectarBackblaze } from './backblaze.js';
import { gerarCopia } from './copia.js';

// O agendamento de banco do EasyPanel exige licença paga e, sem ela, não roda nem avisa.
// Pasta separada das cópias manuais do painel, que têm retenção própria.
const PASTA = 'easyagenda/diario';
const HORA_INICIAL = 2;

const agoraNoFuso = (d: Date, timeZone: string): { dia: string; hora: string; minuto: string } => {
  const partes = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    }).formatToParts(d).map((p) => [p.type, p.value])
  );
  return { dia: `${partes.year}-${partes.month}-${partes.day}`, hora: partes.hour, minuto: partes.minute };
};

const mensagem = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export const backupConfigurado = (env: NodeJS.ProcessEnv = process.env): boolean =>
  Boolean(env.BACKUP_B2_KEY_ID && env.BACKUP_B2_APPLICATION_KEY);

/**
 * Rotina de hora em hora: a partir das 2h, faz a cópia do dia de cada banco que ainda não a tem
 * no Backblaze. Quem diz se já foi feita é o próprio bucket, então uma falha, uma queda ou um
 * deploy na madrugada só atrasam a cópia. Nunca lança.
 */
export const criarBackupDiario = ({ env = process.env, copiar = gerarCopia, conectar = conectarBackblaze } = {}) => {
  let diaDoAviso = '';

  return async (agora = new Date()): Promise<void> => {
    if (!backupConfigurado(env)) return;
    const { dia, hora, minuto } = agoraNoFuso(agora, env.BUSINESS_TIMEZONE || env.APP_TIMEZONE || 'America/Sao_Paulo');
    if (Number(hora) < HORA_INICIAL) return;

    const bancos = [
      { nome: 'db', url: env.DATABASE_URL },
      { nome: 'evolution-db', url: env.BACKUP_EVOLUTION_DATABASE_URL },
    ];
    const falhas: string[] = [];

    try {
      const backblaze = await conectar(env.BACKUP_B2_KEY_ID!, env.BACKUP_B2_APPLICATION_KEY!);
      for (const { nome, url } of bancos) {
        if (!url) continue;
        try {
          const doDia = `${PASTA}/${nome}/${dia}`;
          if (await backblaze.existe(doDia)) continue;
          const copia = await copiar(url);
          const arquivo = `${doDia}_${hora}-${minuto}.sql.gz`;
          await backblaze.enviar(arquivo, copia);
          logger.info({ arquivo, bytes: copia.length }, 'Backup do banco enviado ao Backblaze');
        } catch (err) {
          logger.error({ err, banco: nome }, 'Falha no backup do banco');
          falhas.push(`${nome}: ${mensagem(err)}`);
        }
      }
    } catch (err) {
      logger.error({ err }, 'Falha no backup: sem acesso ao Backblaze');
      falhas.push(mensagem(err));
    }

    if (falhas.length === 0 || diaDoAviso === dia || !env.BACKUP_ALERTA_EMAIL) return;
    try {
      await emailService.sendAlertaBackup({ to: env.BACKUP_ALERTA_EMAIL, dia, falhas });
      diaDoAviso = dia;
    } catch (err) {
      logger.error({ err }, 'Aviso de falha no backup não enviado');
    }
  };
};

export const backupDiario = criarBackupDiario();
