/**
 * whatsappFlowService.ts — CORRIGIDO
 *
 * BUGS CORRIGIDOS:
 * Bug 2: INCOMING_MESSAGE_EVENTS sincronizado com whatsapp.js
 * Bug 3: resolveConnectedNumber() com null-safe fallback
 * Bug 4: updateSession uma única vez com todos os dados antes do send
 * Bug 5: datas no fuso do estabelecimento (proximosDiasAgendaveis) e formatDateBR sem UTC
 * Bug 6: updateSession com newSlots salvo antes de retornar no race condition
 */

import type { Request, Response } from 'express';
import logger from '../../utils/logger.js';
import { prisma } from '../../config/prisma.js';
import { Prisma } from '@prisma/client';
import { sendWhatsAppMessage, buildWelcomeMessage, formatMessage, type FormatMessageData } from './whatsappMessageService.js';
import { inboxRecorder } from '../../modules/whatsappInbox/inbox.recorder.js';
import type { SendWhatsAppMessageContext } from './whatsappMessageService.js';
import { getWhatsAppStatus, getWhatsAppStatusByInstance, getConnectedNumberCached } from '../whatsappClient.js';
import { getConnectedNumber as getCachedConnectedNumber } from './whatsappInstanceCache.js';
import {
  normalizeWhatsAppNumber,
  isSelfMessage,
  extractWhatsAppPhoneFromWebhookDetailed,
  extractWhatsAppInstanceNumbersFromWebhook,
  extractWhatsAppRemoteJidFromWebhook,
  resolveSafeReplyDestination,
} from '../../utils/whatsapp.js';
import { evaluateGreetingMessage } from '../../utils/whatsappGreeting.js';
import {
  getSession,
  isSessionExpired,
  createSession,
  updateSession,
  deleteSession,
} from './whatsappSessionService.js';
import type { WhatsAppSession } from './whatsappSessionService.js';
import { getBotConfig, type MenuOptionRow } from './whatsappConfigService.js';
import { carregarMenuVisivel, resolverEscolha } from './whatsappMenu.js';
import { STEPS, AVISO_TESTE } from './whatsappConstants.js';
import {
  AVISO_TOQUE_ANTIGO,
  ENTRADA_TOQUE_ANTIGO,
  botoesLigados,
  codigoDaSessao,
  lerToque,
  montarEnvioInterativo,
  opcaoVoltar,
  opcoesDeHorarios,
  opcoesDeNomes,
  opcoesDeServicos,
  opcoesDeTextos,
  opcoesDepoisDosServicos,
  opcoesDoMenu,
  opcoesListaDeEspera,
  type MensagemDoRobo,
} from './whatsappOpcoes.js';
import type { BotConfig } from './whatsappConstants.js';
import { formatTimeHm } from './utils/timeUtils.js';
import { cruzaAlgum, paraMinutos } from '../../utils/periodos.js';
import { agoraNoFuso, proximosDiasAgendaveis } from './utils/diasAgendaveis.js';
import {
  handleCancelAppointment,
  handleConfirmCancel,
  handleRescheduleAppointment,
  handleConfirmReschedule,
  handleManageAppointments,
  handleManageChoose,
  handleManageAction,
  ID_SIMULADOR,
} from './whatsappBookingService.js';
import {
  getBusinessScheduleSettings,
  isWithinBusinessHours,
  isBusinessOpenOnDate,
  generateAvailableTimeSlots,
  formatBusinessHoursRange,
} from '../scheduleSettingsService.js';
import { appointmentService } from '../appointmentService.js';
import { ConflictError, NotFoundError, ForbiddenError } from '../../utils/errors.js';
import { appointmentsPrismaRepository } from '../../modules/appointments/appointments.repository.js';
import { businessSettingsRepository } from '../../repositories/businessSettingsRepository.js';
import { estadoContaService } from '../../modules/conta/estadoConta.service.js';
import { waitlistService } from '../../modules/waitlist/waitlist.service.js';
import { googleAgendaService } from '../../modules/googleAgenda/googleAgenda.service.js';
import {
  reservarComSinalSeAtivo,
  enviarPedidoDoSinal,
  simularPedidoDoSinal,
  reservaEmEspera,
  cancelarEsperaDoSinal,
  minutosRestantes,
  type SinalDoRobo,
} from './whatsappSinalService.js';

// ==================== LOCAL INTERFACES ====================

interface ServiceRow {
  id: string;
  name: string;
  price: string | number;
  duration_minutes: number;
}

interface ProfessionalRow {
  id: string;
  name: string;
}

export interface PhoneExtraction {
  [key: string]: unknown;
  phone: string | null;
  fromMe?: boolean;
  sourcePath?: string;
  candidateType?: string;
  confidence?: string;
  resolutionRule?: string;
  remoteJidOriginal?: string;
  instanceNumbers?: string[];
  rejections?: unknown[];
  lidJid?: string | null;
  allowLidDirect?: boolean;
}

interface ResolveIncomingMessageResult {
  normalizedPhone: string | null;
  normalizedText: string;
  remoteJidOriginal: string | null;
  payloadSummary: ReturnType<typeof buildWebhookPayloadSummary> | null;
  phoneExtraction: PhoneExtraction | null;
  knownInstanceNumbers: string[];
  instanceName: string | null;
}

interface HandleIncomingMessageOptions {
  businessId?: string;
  businessContextSource?: string;
  simulationMode?: boolean;
  eventName?: string;
  messageId?: string;
  dedupeKey?: string;
  preExtractedPhone?: string;
  preExtractedText?: string;
  /** Id da opção tocada (botão ou lista). */
  opcaoId?: string;
  preExtractedInstanceName?: string;
  preExtractedInstanceNumbers?: string[];
  preResolvedAuthorExtraction?: PhoneExtraction | null;
  now?: Date;
  captureCollector?: (msg: string) => void;
  responseCollector?: string[];
  allowLidDirect?: boolean;
  lidJid?: string | null;
  connectedNumber?: string;
  knownInstanceNumbers?: string[];
  phone?: string;
  instanceName?: string;
  source?: string;
}

interface FlowResult {
  ok: boolean;
  ignored?: boolean;
  reason?: string | null;
  error?: string;
}

interface BusinessSettings {
  openingTime: string;
  closingTime: string;
  timezone?: string;
  allowWalkins?: boolean;
  autoConfirmAppointments?: boolean;
  slotIntervalMinutes?: number;
  [key: string]: unknown;
}

// ==================== HELPERS INTERNOS ====================

const normalizeText = (value: unknown): string => {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number') return String(value).trim();
  return '';
};

const normalizeWebhookEventName = (value: unknown): string =>
  String(value || '')
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .replace(/[._\s]+/g, '-')
    .replace(/-+/g, '-');

const isWebhookBooleanTrue = (value: unknown): boolean => {
  if (value === true || value === 1) return true;
  if (typeof value !== 'string') return false;
  return value.trim().toLowerCase() === 'true' || value.trim().toLowerCase() === '1';
};

const isWebhookBooleanFalse = (value: unknown): boolean => {
  if (value === false || value === 0) return true;
  if (typeof value !== 'string') return false;
  return value.trim().toLowerCase() === 'false' || value.trim().toLowerCase() === '0';
};

/**
 * FIX Bug 2 — set sincronizado com INCOMING_WEBHOOK_EVENTS de whatsapp.js.
 * Removidos "messages-set" e "messageset": existiam aqui mas não no router,
 * então o router descartava esses eventos antes de chegarem ao flow.
 */
const INCOMING_MESSAGE_EVENTS = new Set([
  'messages-upsert',
  'messagesupsert',
  'message-upsert',
  'messageupsert',
  'messages',
  'message',
  'new-message',
  'incoming-message',
  'message-received',
  'messagereceived',
]);

export const normalizeChoice = (text: string): number | null => {
  const cleaned = normalizeText(text).toLowerCase();
  if (!cleaned) return null;
  const numericMatch = cleaned.match(/^(\d{1,2})$/);
  if (numericMatch) return Number(numericMatch[1] ?? '0');
  const emojiMap: Record<string, number> = {
    '0️⃣': 0, '1️⃣': 1, '2️⃣': 2, '3️⃣': 3, '4️⃣': 4, '5️⃣': 5,
    '6️⃣': 6, '7️⃣': 7, '8️⃣': 8, '9️⃣': 9, '🔟': 10,
  };
  return emojiMap[cleaned] ?? null;
};

const isFromMe = (payload: Record<string, unknown> = {}): boolean => {
  const data = payload?.data as Record<string, unknown> | undefined;
  const dataMsgs = data?.messages as Record<string, unknown>[] | undefined;
  const msgs = payload?.messages as Record<string, unknown>[] | undefined;

  const candidates = [
    payload?.fromMe,
    (payload?.key as Record<string, unknown>)?.fromMe,
    data?.fromMe,
    (data?.key as Record<string, unknown>)?.fromMe,
    ((dataMsgs?.[0]?.message as Record<string, unknown>)?.key as Record<string, unknown>)?.fromMe,
    dataMsgs?.[0]?.fromMe,
    ((msgs?.[0]?.message as Record<string, unknown>)?.key as Record<string, unknown>)?.fromMe,
    msgs?.[0]?.fromMe,
  ];
  return candidates.some((v) => isWebhookBooleanTrue(v));
};

/**
 * Returns true if fromMe is explicitly true, false if explicitly false, undefined if field absent.
 * Distinguishes "not from me" from "unknown" to avoid false-positive self-reply blocks.
 */
const isFromMeExplicit = (payload: Record<string, unknown> = {}): boolean | undefined => {
  const data = payload?.data as Record<string, unknown> | undefined;
  const dataMsgs = data?.messages as Record<string, unknown>[] | undefined;
  const msgs = payload?.messages as Record<string, unknown>[] | undefined;

  const candidates: unknown[] = [
    payload?.fromMe,
    (payload?.key as Record<string, unknown>)?.fromMe,
    data?.fromMe,
    (data?.key as Record<string, unknown>)?.fromMe,
    (dataMsgs?.[0]?.key as Record<string, unknown>)?.fromMe,       // Evolution API: data.messages[0].key.fromMe
    dataMsgs?.[0]?.fromMe,
    ((dataMsgs?.[0]?.message as Record<string, unknown>)?.key as Record<string, unknown>)?.fromMe,
    (msgs?.[0]?.key as Record<string, unknown>)?.fromMe,           // messages[0].key.fromMe
    msgs?.[0]?.fromMe,
    ((msgs?.[0]?.message as Record<string, unknown>)?.key as Record<string, unknown>)?.fromMe,
  ];
  if (candidates.some(isWebhookBooleanTrue)) return true;
  if (candidates.some(isWebhookBooleanFalse)) return false;
  return undefined;
};

const isIncomingMessageEvent = (payload: Record<string, unknown> = {}): boolean => {
  const eventName = normalizeWebhookEventName(
    payload?.event ?? (payload?.data as Record<string, unknown>)?.event ?? payload?.type ?? (payload?.data as Record<string, unknown>)?.type ?? ''
  );
  if (!eventName) return true;
  return INCOMING_MESSAGE_EVENTS.has(eventName);
};

const WEBHOOK_MESSAGE_WRAPPER_KEYS = [
  'ephemeralMessage',
  'viewOnceMessage',
  'viewOnceMessageV2',
  'viewOnceMessageV2Extension',
  'documentWithCaptionMessage',
] as const;

const extractTextFromMessageContent = (messageContent: unknown, depth = 0): string => {
  if (!messageContent || typeof messageContent !== 'object' || depth > 8) {
    return '';
  }

  const mc = messageContent as Record<string, unknown>;

  const directText = [
    mc?.conversation,
    (mc?.extendedTextMessage as Record<string, unknown>)?.text,
    (mc?.extendedTextMessage as Record<string, unknown>)?.caption,
    (mc?.imageMessage as Record<string, unknown>)?.caption,
    (mc?.videoMessage as Record<string, unknown>)?.caption,
    (mc?.documentMessage as Record<string, unknown>)?.caption,
    ((mc?.documentWithCaptionMessage as Record<string, unknown>)?.message as Record<string, unknown>)?.documentMessage
      ? (((mc?.documentWithCaptionMessage as Record<string, unknown>)?.message as Record<string, unknown>)?.documentMessage as Record<string, unknown>)?.caption
      : undefined,
  ].find((value) => typeof value === 'string' && (value as string).trim());

  if (directText) {
    return (directText as string).trim();
  }

  const editedMessage = (mc?.protocolMessage as Record<string, unknown>)?.editedMessage;
  if (editedMessage && typeof editedMessage === 'object') {
    const editedText = extractTextFromMessageContent(editedMessage, depth + 1);
    if (editedText) {
      return editedText;
    }
  }

  for (const wrapperKey of WEBHOOK_MESSAGE_WRAPPER_KEYS) {
    const wrapperNode = mc?.[wrapperKey];
    if (!wrapperNode || typeof wrapperNode !== 'object') {
      continue;
    }

    const wn = wrapperNode as Record<string, unknown>;
    const nestedMessage = wn?.message && typeof wn.message === 'object'
      ? wn.message
      : wrapperNode;

    const nestedText = extractTextFromMessageContent(nestedMessage, depth + 1);
    if (nestedText) {
      return nestedText;
    }
  }

  return '';
};

const extractTextFromWebhook = (payload: Record<string, unknown> = {}): string => {
  const data = payload?.data as Record<string, unknown> | undefined;
  const msg = payload?.message as Record<string, unknown> | undefined;
  const dataMsg = data?.message as Record<string, unknown> | undefined;
  const dataMsgs0 = (data?.messages as Record<string, unknown>[])?.[0];
  const msgs0 = (payload?.messages as Record<string, unknown>[])?.[0];

  const candidates = [
    payload?.text, payload?.body, payload?.message, payload?.content,
    data?.text, data?.body, data?.message,
    msg?.conversation, (msg?.extendedTextMessage as Record<string, unknown>)?.text,
    dataMsg?.conversation, (dataMsg?.extendedTextMessage as Record<string, unknown>)?.text,
    (dataMsgs0?.message as Record<string, unknown>)?.conversation,
    ((dataMsgs0?.message as Record<string, unknown>)?.extendedTextMessage as Record<string, unknown>)?.text,
    (msgs0?.message as Record<string, unknown>)?.conversation,
    ((msgs0?.message as Record<string, unknown>)?.extendedTextMessage as Record<string, unknown>)?.text,
  ];
  for (const c of candidates) {
    const n = normalizeText(c);
    if (n) return n;
  }

  const messageNodes = [
    msg,
    dataMsg,
    dataMsgs0?.message,
    msgs0?.message,
  ];

  for (const messageNode of messageNodes) {
    const extractedText = extractTextFromMessageContent(messageNode);
    if (extractedText) {
      return extractedText;
    }
  }

  return '';
};

const buildWebhookPayloadSummary = (payload: Record<string, unknown> = {}) => ({
  event: payload?.event ?? (payload?.data as Record<string, unknown>)?.event ?? payload?.type ?? (payload?.data as Record<string, unknown>)?.type ?? null,
  keyRemoteJid: (payload?.key as Record<string, unknown>)?.remoteJid ?? (payload?.data as Record<string, unknown> & { key?: Record<string, unknown> })?.key?.remoteJid ?? null,
  sender: payload?.sender ?? (payload?.data as Record<string, unknown>)?.sender ?? null,
  fromMe: payload?.fromMe ?? (payload?.key as Record<string, unknown>)?.fromMe ?? (payload?.data as Record<string, unknown>)?.fromMe ?? null,
});

const mergeKnownInstanceNumbers = (values: (string | null | undefined)[] = []): string[] => {
  const s = new Set<string>();
  for (const v of values) {
    const p = normalizeWhatsAppNumber(v);
    if (p) s.add(p);
  }
  return Array.from(s);
};

const SESSION_LOOKUP_WINDOW_MS_DEFAULT = 30 * 60 * 1000;
const INSTANCE_BUSINESS_MAP_ENV_KEY = 'WHATSAPP_INSTANCE_BUSINESS_MAP';

const normalizeFlowInstanceName = (value: unknown): string | null => {
  if (typeof value !== 'string') {
    return null;
  }

  const normalized = value.trim().toLowerCase();
  return normalized || null;
};

const resolveWebhookInstanceNameCandidate = (value: unknown): string | null => {
  if (typeof value === 'string') {
    return normalizeFlowInstanceName(value);
  }

  if (!value || typeof value !== 'object') {
    return null;
  }

  const v = value as Record<string, unknown>;
  const nestedCandidates = [
    v.instanceName,
    v.instance,
    v.name,
    v.instance_id,
    v.instanceId,
  ];

  for (const candidate of nestedCandidates) {
    const normalized = normalizeFlowInstanceName(candidate);
    if (normalized) {
      return normalized;
    }
  }

  return null;
};

const WEBHOOK_INSTANCE_NAME_CANDIDATES: Array<(payload: Record<string, unknown>) => unknown> = [
  (payload) => payload?.instanceName,
  (payload) => payload?.instance,
  (payload) => payload?.owner,
  (payload) => payload?.instanceData,
  (payload) => (payload?.data as Record<string, unknown>)?.instanceName,
  (payload) => (payload?.data as Record<string, unknown>)?.instance,
  (payload) => (payload?.data as Record<string, unknown>)?.owner,
  (payload) => (payload?.data as Record<string, unknown>)?.instanceData,
  (payload) => (payload?.message as Record<string, unknown>)?.instanceName,
  (payload) => (payload?.message as Record<string, unknown>)?.instance,
  (payload) => (payload?.message as Record<string, unknown>)?.owner,
  (payload) => (payload?.message as Record<string, unknown>)?.instanceData,
  (payload) => ((payload?.data as Record<string, unknown>)?.messages as Record<string, unknown>[])?.[0]?.instanceName,
  (payload) => ((payload?.data as Record<string, unknown>)?.messages as Record<string, unknown>[])?.[0]?.instance,
  (payload) => ((payload?.data as Record<string, unknown>)?.messages as Record<string, unknown>[])?.[0]?.owner,
  (payload) => (payload?.messages as Record<string, unknown>[])?.[0]?.instanceName,
  (payload) => (payload?.messages as Record<string, unknown>[])?.[0]?.instance,
  (payload) => (payload?.messages as Record<string, unknown>[])?.[0]?.owner,
];

const extractWebhookInstanceName = (payload: Record<string, unknown> = {}): string | null => {
  for (const resolver of WEBHOOK_INSTANCE_NAME_CANDIDATES) {
    const resolved = resolveWebhookInstanceNameCandidate(resolver(payload));
    if (resolved) {
      return resolved;
    }
  }

  return null;
};

let instanceBusinessMapCacheRaw: string | null = null;
let instanceBusinessMapCache: Map<string, string> = new Map();

const normalizeFlowBusinessId = (value: unknown): string | null => {
  if (typeof value !== 'string') {
    return null;
  }

  const normalized = value.trim();
  return normalized || null;
};

const readInstanceBusinessMapFromEnv = (): Map<string, string> => {
  const raw = String(process.env[INSTANCE_BUSINESS_MAP_ENV_KEY] || '').trim();
  const defaultInstanceName = normalizeFlowInstanceName(process.env.EVOLUTION_INSTANCE_NAME);
  const defaultBusinessId = normalizeFlowBusinessId(process.env.WHATSAPP_DEFAULT_BUSINESS_ID);
  const cacheKey = `${raw}::${defaultInstanceName || ''}::${defaultBusinessId || ''}`;

  if (cacheKey === instanceBusinessMapCacheRaw) {
    return instanceBusinessMapCache;
  }

  const resolved = new Map<string, string>();

  if (raw) {
    if (raw.startsWith('{')) {
      try {
        const parsed = JSON.parse(raw) as unknown;

        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          for (const [instanceName, businessId] of Object.entries(parsed as Record<string, unknown>)) {
            const normalizedInstanceName = normalizeFlowInstanceName(instanceName);
            const normalizedBusinessId = normalizeFlowBusinessId(businessId);

            if (normalizedInstanceName && normalizedBusinessId) {
              resolved.set(normalizedInstanceName, normalizedBusinessId);
            }
          }
        }
      } catch (error) {
        logger.warn(
          {
            err: error,
            envKey: INSTANCE_BUSINESS_MAP_ENV_KEY,
          },
          'Falha ao interpretar mapa de instancia->business (JSON)'
        );
      }
    } else {
      for (const entry of raw.split(/[\n,;]+/)) {
        const token = entry.trim();
        if (!token) {
          continue;
        }

        const separator = token.includes('=') ? '=' : token.includes(':') ? ':' : null;

        if (!separator) {
          continue;
        }

        const [instanceName, businessId] = token.split(separator, 2);
        const normalizedInstanceName = normalizeFlowInstanceName(instanceName);
        const normalizedBusinessId = normalizeFlowBusinessId(businessId);

        if (normalizedInstanceName && normalizedBusinessId) {
          resolved.set(normalizedInstanceName, normalizedBusinessId);
        }
      }
    }
  }

  if (defaultInstanceName && defaultBusinessId && !resolved.has(defaultInstanceName)) {
    resolved.set(defaultInstanceName, defaultBusinessId);
  }

  instanceBusinessMapCacheRaw = cacheKey;
  instanceBusinessMapCache = resolved;

  return resolved;
};

const resolveBusinessFromInstanceName = (instanceName: string | null): string | null => {
  const normalizedInstanceName = normalizeFlowInstanceName(instanceName);

  if (!normalizedInstanceName) {
    return null;
  }

  return readInstanceBusinessMapFromEnv().get(normalizedInstanceName) ?? null;
};

interface BusinessFromInstance {
  businessId: string;
  instanceName: string;
  source: string;
}

const resolveBusinessFromInstanceNameInDatabase = async (instanceName: string | null): Promise<BusinessFromInstance | null> => {
  const normalizedInstanceName = normalizeFlowInstanceName(instanceName);

  if (!normalizedInstanceName) {
    return null;
  }

  try {
    const business = await businessSettingsRepository.findByWhatsAppInstanceName(normalizedInstanceName);

    if (!(business as { id?: string })?.id) {
      const diagnostics = await businessSettingsRepository.findWhatsAppInstanceNameDiagnostics(
        normalizedInstanceName
      ) as Array<{ id: string; name: string; active: boolean; whatsapp?: string; whatsappInstanceName?: string }>;

      logger.warn(
        {
          instanceName: normalizedInstanceName,
          lookupFound: false,
          lookupMatches: diagnostics.length,
          activeMatches: diagnostics.filter((item) => item.active === true).length,
          matches: diagnostics.map((item) => ({
            businessId: item.id,
            name: item.name,
            active: item.active,
            whatsapp: item.whatsapp || null,
            whatsappInstanceName: item.whatsappInstanceName,
          })),
        },
        'Lookup de instanceName no banco nao encontrou negocio ativo vinculado'
      );
      return null;
    }

    const bs = business as { id: string; whatsappInstanceName?: string };

    logger.info(
      {
        instanceName: normalizedInstanceName,
        lookupFound: true,
        businessId: bs.id,
        whatsappInstanceName: bs.whatsappInstanceName,
      },
      'Lookup de instanceName no banco resolveu negocio'
    );

    return {
      businessId: bs.id,
      instanceName: normalizedInstanceName,
      source: 'instance_db',
    };
  } catch (error) {
    logger.warn(
      {
        err: error,
        instanceName: normalizedInstanceName,
      },
      'Falha ao resolver business por instanceName no banco'
    );
    return null;
  }
};

const buildLookupNumbers = (values: (string | null | undefined)[] = []): string[] => {
  const normalized = new Set<string>();

  for (const value of values) {
    const phone = normalizeWhatsAppNumber(value);
    if (!phone) {
      continue;
    }

    normalized.add(phone);

    if (phone.startsWith('55')) {
      const withoutCountry = phone.slice(2);
      if (withoutCountry.length >= 10) {
        normalized.add(withoutCountry);
      }
    } else if (phone.length >= 10) {
      normalized.add(`55${phone}`);
    }
  }

  return Array.from(normalized);
};

interface BusinessFromNumbers {
  businessId: string;
  matchedNumber: string | null;
}

const resolveBusinessFromKnownNumbers = async (values: string[] = []): Promise<BusinessFromNumbers | null> => {
  const lookupNumbers = buildLookupNumbers(values);

  if (!lookupNumbers.length) {
    return null;
  }

  try {
    const rows = await prisma.$queryRaw<Array<{ id: string; whatsapp_digits: string }>>(
      Prisma.sql`
        SELECT id,
               regexp_replace(COALESCE(whatsapp,''),'\D','','g') AS whatsapp_digits
          FROM businesses
         WHERE regexp_replace(COALESCE(whatsapp,''),'\D','','g') = ANY(${lookupNumbers}::text[])
         ORDER BY created_at ASC NULLS LAST, id ASC
         LIMIT 3
      `
    );

    if (!rows.length) {
      return null;
    }

    if (rows.length > 1) {
      logger.warn(
        {
          lookupNumbers,
          matches: rows.map((row) => ({
            businessId: row.id,
            whatsappDigits: row.whatsapp_digits,
          })),
        },
        'Resolucao de business por numero da instancia ambigua; aguardando mapeamento explicito'
      );
      return null;
    }

    const firstRow = rows[0];
    return {
      businessId: firstRow!.id,
      matchedNumber: firstRow!.whatsapp_digits || null,
    };
  } catch (error) {
    logger.warn(
      {
        err: error,
        lookupNumbers,
      },
      'Falha ao resolver business por numeros conhecidos da instancia'
    );
    return null;
  }
};

const resolveSessionLookupWindowMs = (): number => {
  const parsed = Number.parseInt(
    process.env.WHATSAPP_SESSION_TIMEOUT_MS || String(SESSION_LOOKUP_WINDOW_MS_DEFAULT),
    10
  );

  if (!Number.isFinite(parsed) || parsed <= 0) {
    return SESSION_LOOKUP_WINDOW_MS_DEFAULT;
  }

  return Math.max(parsed, 5 * 60 * 1000);
};

const resolveBusinessFromSessionContext = async (phone: unknown): Promise<string | null> => {
  const normalizedPhone = normalizeWhatsAppNumber(phone);

  if (!normalizedPhone) {
    return null;
  }

  const lookupWindowMs = resolveSessionLookupWindowMs();

  try {
    const rows = await prisma.$queryRaw<Array<{ business_id: string; last_updated_at: Date }>>(
      Prisma.sql`
        SELECT business_id,
               MAX(updated_at) AS last_updated_at
          FROM whatsapp_sessions
         WHERE phone = ${normalizedPhone}
           AND updated_at >= NOW() - (${lookupWindowMs}::bigint * INTERVAL '1 millisecond')
         GROUP BY business_id
         ORDER BY last_updated_at DESC
         LIMIT 2
      `
    );

    if (!rows.length) {
      return null;
    }

    if (rows.length > 1) {
      logger.warn(
        {
          phone: normalizedPhone,
          lookupWindowMs,
          matches: rows.map((row) => row.business_id),
        },
        'Contexto de sessao WhatsApp ambiguo para resolver business'
      );
      return null;
    }

    return rows[0]?.business_id || null;
  } catch (error) {
    logger.warn(
      {
        err: error,
        phone: normalizedPhone,
        lookupWindowMs,
      },
      'Falha ao resolver business pelo contexto de sessao WhatsApp'
    );
    return null;
  }
};

/**
 * FIX Bug 3 — null-safe: retorna null se status ainda não foi sincronizado.
 * Evita que a guard self_target rejeite mensagens de terceiros durante startup.
 */
const resolveConnectedNumber = (instanceName: string | null = null): string | null => {
  // 1. Cache dedicado por instância (whatsappInstanceCache) — fonte principal
  const cached = getCachedConnectedNumber(instanceName);
  if (cached) return cached;

  // 2. Cache unificado (getConnectedNumberCached) — também acessa o cache dedicado
  //    mais o fallback para o estado legado waStateByInstance
  const unified = getConnectedNumberCached(instanceName);
  if (unified) return unified;

  // 3. Fallback: estado legado direto por instância
  const status = instanceName ? getWhatsAppStatusByInstance(instanceName) : getWhatsAppStatus();
  if ((status as { connectedNumber?: unknown })?.connectedNumber) {
    return normalizeWhatsAppNumber((status as { connectedNumber: unknown }).connectedNumber) || null;
  }

  // 4. Último fallback: variável de ambiente
  const envPhone = process.env.WHATSAPP_PHONE || process.env.EVOLUTION_PHONE;
  if (envPhone) {
    return normalizeWhatsAppNumber(envPhone) || null;
  }

  return null;
};

// ==================== UTILITÁRIOS DE DATA (FIX Bug 5) ====================


/** Formata "YYYY-MM-DD" para pt-BR sem conversão UTC. */
const formatDateBR = (dateStr: string, options: Intl.DateTimeFormatOptions = {}): string => {
  const [year, month, day] = dateStr.split('-').map(Number);
  return new Date(year ?? 0, (month ?? 1) - 1, day ?? 1).toLocaleDateString('pt-BR', options);
};

// ==================== RESOLUÇÃO DE BUSINESS ====================

const resolveFlowBusinessId = async (options: HandleIncomingMessageOptions = {}): Promise<string | null> => {
  const explicitBusinessId = normalizeFlowBusinessId(options?.businessId);

  if (explicitBusinessId) {
    logger.info(
      {
        businessId: explicitBusinessId,
        source: options?.source || 'explicit',
        simulationMode: Boolean(options?.simulationMode),
      },
      'Business resolvido por contexto explicito no fluxo WhatsApp'
    );

    return explicitBusinessId;
  }

  const instanceName = normalizeFlowInstanceName(options?.instanceName);
  const businessFromInstanceDb = await resolveBusinessFromInstanceNameInDatabase(instanceName);

  if (businessFromInstanceDb?.businessId) {
    logger.info(
      {
        businessId: businessFromInstanceDb.businessId,
        instanceName,
        source: 'instance_db',
      },
      'Business resolvido por mapeamento de instancia no banco'
    );
    return businessFromInstanceDb.businessId;
  }

  const businessFromInstanceMap = resolveBusinessFromInstanceName(instanceName);

  if (businessFromInstanceMap) {
    logger.info(
      {
        businessId: businessFromInstanceMap,
        instanceName,
        source: 'instance_map_legacy_env',
        deprecated: true,
      },
      'Business resolvido por mapeamento legado de instancia (.env deprecated)'
    );
    return businessFromInstanceMap;
  }

  if (instanceName) {
    logger.warn(
      {
        instanceName,
        source: 'instance_db',
        hasLegacyEnvMap: readInstanceBusinessMapFromEnv().size > 0,
        legacyEnvFallbackTried: false,
        finalBusinessId: null,
      },
      'Falha ao resolver business por instanceName (fail closed)'
    );
    return null;
  }

  const connectedNumber = normalizeWhatsAppNumber(options?.connectedNumber) || resolveConnectedNumber();
  const knownInstanceNumbers = mergeKnownInstanceNumbers([
    connectedNumber,
    ...(Array.isArray(options?.knownInstanceNumbers) ? options.knownInstanceNumbers : []),
  ]);

  const businessFromKnownNumbers = await resolveBusinessFromKnownNumbers(knownInstanceNumbers);

  if (businessFromKnownNumbers?.businessId) {
    logger.info(
      {
        businessId: businessFromKnownNumbers.businessId,
        matchedNumber: businessFromKnownNumbers.matchedNumber,
        knownInstanceNumbers,
        source: 'instance_numbers',
      },
      'Business resolvido por numero conhecido da instancia'
    );
    return businessFromKnownNumbers.businessId;
  }

  const businessFromSession = await resolveBusinessFromSessionContext(options?.phone);

  if (businessFromSession) {
    logger.info(
      {
        businessId: businessFromSession,
        phone: normalizeWhatsAppNumber(options?.phone),
        source: 'session_context',
      },
      'Business resolvido por contexto de sessao ativa'
    );
    return businessFromSession;
  }

  const configuredId = process.env.WHATSAPP_DEFAULT_BUSINESS_ID?.trim() || null;
  if (configuredId) return configuredId;

  logger.warn(
    {
      instanceName,
      knownInstanceNumbers,
      phone: normalizeWhatsAppNumber(options?.phone),
      connectedNumber,
      hasDefaultBusinessId: Boolean(configuredId),
      hasInstanceMapConfig: readInstanceBusinessMapFromEnv().size > 0,
    },
    'Falha ao resolver business de forma segura; fallback automatico desativado'
  );

  return null;
};

// ==================== CONSTRUÇÃO DO MENU ====================

// Usado quando o nome do negócio não está disponível. Nunca a marca da
// plataforma: o bot fala em nome do próprio negócio.
const BUSINESS_NAME_FALLBACK = 'nossa equipe';

const getBusinessName = async (businessId: string): Promise<string> => {
  if (!businessId) return BUSINESS_NAME_FALLBACK;
  try {
    const business = await prisma.business.findFirst({
      where: { id: businessId },
      select: { name: true },
    });
    return business?.name || BUSINESS_NAME_FALLBACK;
  } catch {
    return BUSINESS_NAME_FALLBACK;
  }
};

/**
 * Envia a pergunta da etapa. Com botões ligados para o negócio, a versão clicável vai junto com o código da
 * sessão: chame sempre depois de gravar a etapa nova.
 */
const enviar = async (
  phone: string,
  businessId: string,
  { message, opcoes }: MensagemDoRobo,
  sendContext: SendWhatsAppMessageContext,
): Promise<boolean> => {
  if (!opcoes || sendContext.simulate === true || !botoesLigados(businessId)) {
    return sendWhatsAppMessage(phone, message, sendContext);
  }
  const sessao = await getSession(phone, businessId).catch(() => null);
  const interativo = sessao ? montarEnvioInterativo(message, opcoes, codigoDaSessao(sessao)) : null;
  return sendWhatsAppMessage(phone, message, interativo ? { ...sendContext, interativo } : sendContext);
};

const comAviso = (aviso: string, mensagem: MensagemDoRobo): MensagemDoRobo =>
  ({ ...mensagem, message: `${aviso}\n\n${mensagem.message}` });

const buildMenuMessage = async (businessId: string, contexto?: string): Promise<MensagemDoRobo> => {
  const [config, businessName] = await Promise.all([
    getBotConfig(businessId),
    getBusinessName(businessId),
  ]);
  let visiveis: MenuOptionRow[];
  try {
    visiveis = await carregarMenuVisivel(businessId, config);
  } catch (error) {
    logger.error({ err: error, businessId }, 'Falha ao ler as opções do menu do WhatsApp');
    // Sem a lista, números não funcionam: só o cabeçalho e a mensagem de atendimento.
    visiveis = [];
  }
  const cabecalho = buildWelcomeMessage(
    config?.welcome_header || 'Olá 👋 Que bom ter você aqui!\n\nSou o assistente virtual de {nome_negocio}.\n\nComo posso ajudar hoje?',
    visiveis.map((item) => ({ label: item.label, emoji: item.emoji })),
    businessName,
    contexto,
  );
  if (!visiveis.length) {
    return { message: `${cabecalho.trimEnd()}\n\n${await formatarTexto(config.attendant_message, businessId, { businessName })}` };
  }
  return { message: cabecalho, opcoes: opcoesDoMenu(visiveis) };
};

/** Títulos de lista entram em `*${titulo}:*`: tira ':' e espaços do fim para não sair '::'. */
export const tituloLista = (titulo: string): string => titulo.replace(/[\s:：]+$/u, '');

/**
 * formatMessage com `{nome_negocio}` resolvido sob demanda: o nome só é buscado quando o texto usa a
 * variável (e `data.businessName` não veio pronto), então não custa leitura extra na maioria das mensagens.
 */
export const formatarTexto = async (
  template: string,
  businessId: string,
  data: FormatMessageData = {},
): Promise<string> => {
  if (data.businessName !== undefined || !template?.includes('{nome_negocio}')) return formatMessage(template, data);
  return formatMessage(template, { ...data, businessName: await getBusinessName(businessId) });
};

const buildOutOfHoursMessage = (businessSettings: BusinessSettings, config: BotConfig, businessId: string): Promise<string> =>
  formatarTexto(config.out_of_hours_message, businessId, { horarioAtendimento: formatBusinessHoursRange(businessSettings) });

/** O estabelecimento está atendendo agora: dia aberto e dentro do expediente. */
const estaAtendendoAgora = (businessSettings: BusinessSettings, now: Date): boolean =>
  isWithinBusinessHours(businessSettings, now)
  && isBusinessOpenOnDate(businessSettings, agoraNoFuso(now, businessSettings.timezone).data);

/** Ainda há expediente hoje (aberto agora ou antes de abrir). Depois do fechamento, não. */
const aindaAtendeHoje = (businessSettings: BusinessSettings, now: Date): boolean => {
  const { data, minutos } = agoraNoFuso(now, businessSettings.timezone);
  const [h, m] = String(businessSettings.closingTime ?? '').split(':').map(Number);
  const fechamento = Number.isFinite(h) && Number.isFinite(m) ? (h as number) * 60 + (m as number) : null;
  if (fechamento !== null && minutos >= fechamento) return false;
  return isBusinessOpenOnDate(businessSettings, data);
};

const buildBusinessContextMessage = async (
  businessSettings: BusinessSettings,
  config: BotConfig,
  businessId: string,
  now: Date = new Date(),
): Promise<string> => {
  // O robô atende 24h: depois do expediente (ou em dia fechado) não faz sentido dizer até que horas atendemos hoje.
  if (!aindaAtendeHoje(businessSettings, now)) return '';

  let message = await formatarTexto(config.today_hours_message, businessId, { horaFechamento: businessSettings.closingTime });

  if (businessSettings.allowWalkins) {
    message += ' ' + await formatarTexto(config.walkin_notice, businessId);
  }

  return message;
};

const buildContextualMenuMessage = async (
  businessId: string,
  businessSettings: BusinessSettings,
  config: BotConfig,
  now: Date = new Date(),
): Promise<MensagemDoRobo> => {
  const contexto = await buildBusinessContextMessage(businessSettings, config, businessId, now);
  return buildMenuMessage(businessId, contexto || undefined);
};

const opcoesDaSessaoDeServicos = (services: ServiceRow[]) =>
  opcoesDeServicos(services.map((s) => ({ name: s.name, price: s.price, duracao: s.duration_minutes })));

export const goBackToMainMenu = async (phone: string, businessId: string): Promise<MensagemDoRobo> => {
  await deleteSession(phone, businessId);
  await createSession(phone, businessId);
  return buildMenuMessage(businessId);
};

const logGreetingEvaluation = (
  baseContext: Record<string, unknown>,
  greetingEvaluation: { originalText: string; normalizedText: string; isGreeting: boolean; rule?: string; canonicalGreeting?: string },
  extras: Record<string, unknown> = {}
): void => {
  logger.info(
    {
      ...baseContext,
      originalText: greetingEvaluation.originalText,
      normalizedText: greetingEvaluation.normalizedText,
      greetingMatched: greetingEvaluation.isGreeting,
      greetingRule: greetingEvaluation.rule,
      greetingCanonical: greetingEvaluation.canonicalGreeting,
      ...extras,
    },
    greetingEvaluation.isGreeting
      ? 'Saudacao detectada no fluxo WhatsApp'
      : 'Saudacao nao detectada no fluxo WhatsApp'
  );
};

// ==================== HANDLERS DE STEPS ====================

const BACK_TO_MENU_FOOTER = '\n\n*0* • ↩️ Voltar ao menu';

const isBackToMenu = (text: string): boolean => text === '0' || text.toLowerCase() === 'menu';

/** O atalho "1 Agendar" só aparece quando a opção de agendar está visível no menu do negócio. */
const agendarVisivel = async (businessId: string, config: BotConfig): Promise<boolean> =>
  (await carregarMenuVisivel(businessId, config)).some((o) => o.handler === 'schedule');

const viewServicesFooter = (podeAgendar: boolean): string =>
  podeAgendar ? '\n\n*1* • 📅 Agendar um horário\n*0* • ↩️ Voltar ao menu' : BACK_TO_MENU_FOOTER;

/**
 * Inicia o agendamento: cliente conhecida vai direto para a escolha do serviço,
 * cliente nova primeiro informa o nome.
 */
const startScheduleFlow = async (
  phone: string,
  businessId: string,
  config: BotConfig,
  sendContext: SendWhatsAppMessageContext
): Promise<{ ok: boolean }> => {
  const client = await prisma.client.findFirst({
    where: { phone, businessId },
    select: { id: true, name: true },
  });

  if (client) {
    const services = await prisma.service.findMany({
      where: { businessId, active: true },
      select: { id: true, name: true, price: true, durationMinutes: true },
      orderBy: { name: 'asc' },
    });

    if (!services.length) {
      await sendWhatsAppMessage(phone, config.no_services_available_message, sendContext);
      await deleteSession(phone, businessId);
      return { ok: true };
    }

    let msg = `📋 *${tituloLista(config.choose_service_title)}:*\n\n`;
    services.forEach((s, i) => {
      msg += `*${i + 1}* • 💈 *${s.name}* — R$ ${Number(s.price).toFixed(2)} (${s.durationMinutes} min)\n`;
    });
    msg += '\n*0* • ↩️ Voltar ao menu';

    /**
     * FIX Bug 4 — um único updateSession com todos os dados necessários.
     */
    await updateSession(phone, businessId, STEPS.CHOOSE_SERVICE, {
      clientId: client.id,
      clientName: client.name,
      services: services.map((s) => ({
        id: s.id,
        name: s.name,
        price: s.price.toString(),
        duration_minutes: s.durationMinutes,
      })),
    });
    await enviar(phone, businessId, {
      message: msg, opcoes: opcoesDeServicos(services.map((s) => ({ ...s, duracao: s.durationMinutes }))),
    }, sendContext);
  } else {
    await updateSession(phone, businessId, STEPS.ASK_NAME, {});
    await sendWhatsAppMessage(phone, await formatarTexto(config.ask_name_message, businessId), sendContext);
  }
  return { ok: true };
};

/** Envia uma mensagem informativa e mantém a sessão aberta para a cliente poder voltar ao menu. */
const sendInfoAndKeepSession = async (
  phone: string,
  businessId: string,
  message: string,
  sendContext: SendWhatsAppMessageContext
): Promise<{ ok: boolean }> => {
  await updateSession(phone, businessId, STEPS.INFO, {});
  await enviar(phone, businessId, { message: message + BACK_TO_MENU_FOOTER, opcoes: opcaoVoltar() }, sendContext);
  return { ok: true };
};

const handleViewServicesStep = async (
  phone: string,
  text: string,
  businessId: string,
  config: BotConfig,
  sendContext: SendWhatsAppMessageContext
): Promise<{ ok: boolean }> => {
  if (isBackToMenu(text)) {
    const r = await goBackToMainMenu(phone, businessId);
    await enviar(phone, businessId, r, sendContext);
    return { ok: true };
  }

  const podeAgendar = await agendarVisivel(businessId, config);
  if (podeAgendar && normalizeChoice(text) === 1) {
    return startScheduleFlow(phone, businessId, config, sendContext);
  }

  await enviar(phone, businessId, {
    message: config.invalid_option_message + viewServicesFooter(podeAgendar), opcoes: opcoesDepoisDosServicos(podeAgendar),
  }, sendContext);
  return { ok: true };
};

const handleInfoStep = async (
  phone: string,
  text: string,
  businessId: string,
  config: BotConfig,
  sendContext: SendWhatsAppMessageContext
): Promise<{ ok: boolean }> => {
  if (isBackToMenu(text)) {
    const r = await goBackToMainMenu(phone, businessId);
    await enviar(phone, businessId, r, sendContext);
    return { ok: true };
  }

  await enviar(phone, businessId, { message: config.invalid_option_message + BACK_TO_MENU_FOOTER, opcoes: opcaoVoltar() }, sendContext);
  return { ok: true };
};

const handleMenuStep = async (
  phone: string,
  text: string,
  businessId: string,
  config: BotConfig,
  sendContext: SendWhatsAppMessageContext,
  foraDoHorario: { businessSettings: BusinessSettings } | null = null
): Promise<{ ok: boolean }> => {
  const choice = normalizeChoice(text);

  if (!choice) {
    await enviar(phone, businessId, comAviso(config.invalid_option_message, await buildMenuMessage(businessId)), sendContext);
    return { ok: true };
  }

  const visiveis = await carregarMenuVisivel(businessId, config);
  const option = resolverEscolha(visiveis, choice);
  if (!option) {
    await enviar(phone, businessId, comAviso(config.invalid_option_message, await buildMenuMessage(businessId)), sendContext);
    return { ok: true };
  }

  if (option.type === 'custom' && option.response_message) {
    return sendInfoAndKeepSession(phone, businessId, await formatarTexto(option.response_message, businessId), sendContext);
  }

  switch (option.handler) {
    case 'schedule':
      return startScheduleFlow(phone, businessId, config, sendContext);

    case 'view_services': {
      const services = await prisma.service.findMany({
        where: { businessId, active: true },
        select: { name: true, price: true, durationMinutes: true },
        orderBy: { name: 'asc' },
      });
      const msg = services.length
        ? `📋 *${tituloLista(config.services_list_title)}:*\n\n` + services.map((s) =>
            `✨ *${s.name}* — R$ ${Number(s.price).toFixed(2)} (${s.durationMinutes} min)`
          ).join('\n')
        : config.no_services_message;
      if (!services.length) {
        return sendInfoAndKeepSession(phone, businessId, msg, sendContext);
      }
      await updateSession(phone, businessId, STEPS.VIEW_SERVICES, {});
      const podeAgendar = await agendarVisivel(businessId, config);
      await enviar(phone, businessId, {
        message: msg + viewServicesFooter(podeAgendar), opcoes: opcoesDepoisDosServicos(podeAgendar),
      }, sendContext);
      return { ok: true };
    }

    case 'cancel': {
      const result = await handleCancelAppointment(phone, businessId, config, sendContext.simulate === true);
      await enviar(phone, businessId, result, sendContext);
      return { ok: true };
    }

    case 'reschedule': {
      const result = await handleRescheduleAppointment(phone, businessId, config, sendContext.simulate === true);
      await enviar(phone, businessId, result, sendContext);
      return { ok: true };
    }

    case 'manage': {
      const result = await handleManageAppointments(phone, businessId, config, sendContext.simulate === true);
      await enviar(phone, businessId, result, sendContext);
      return { ok: true };
    }

    case 'promotions': {
      const businessName = await getBusinessName(businessId);
      return sendInfoAndKeepSession(phone, businessId, formatMessage(config.promotions_message, { businessName }), sendContext);
    }

    case 'instagram': {
      const [businessName, business] = await Promise.all([
        getBusinessName(businessId),
        prisma.business.findFirst({ where: { id: businessId }, select: { instagramHandle: true } }),
      ]);
      const instagramHandle = business?.instagramHandle ?? '';
      return sendInfoAndKeepSession(
        phone,
        businessId,
        formatMessage(config.instagram_message, { businessName, instagramHandle }),
        sendContext,
      );
    }

    case 'attendant':
      // Fora do expediente ninguém responde na hora: avisa que a equipe retorna no horário de atendimento.
      await sendWhatsAppMessage(
        phone,
        foraDoHorario
          ? await buildOutOfHoursMessage(foraDoHorario.businessSettings, config, businessId)
          : await formatarTexto(config.attendant_message, businessId),
        sendContext,
      );
      if (sendContext.simulate !== true) await inboxRecorder.pedirAtendimentoHumano(businessId, phone);
      await deleteSession(phone, businessId);
      return { ok: true };

    case 'end_session':
      await sendWhatsAppMessage(phone, await formatarTexto(config.end_session_message, businessId), sendContext);
      await deleteSession(phone, businessId);
      return { ok: true };

    default: {
      await enviar(phone, businessId, comAviso(config.invalid_option_message, await buildMenuMessage(businessId)), sendContext);
      return { ok: true };
    }
  }
};

const handleAskNameStep = async (
  phone: string,
  text: string,
  businessId: string,
  config: BotConfig,
  sendContext: SendWhatsAppMessageContext
): Promise<{ ok: boolean }> => {
  if (text === '0' || text.toLowerCase() === 'menu') {
    const result = await goBackToMainMenu(phone, businessId);
    await enviar(phone, businessId, result, sendContext);
    return { ok: true };
  }

  const name = text.trim();
  if (name.split(' ').length < 2 || name.length < 3) {
    await sendWhatsAppMessage(phone, config.name_validation_message, sendContext);
    return { ok: true };
  }

  // No simulador o nome fica só na sessão: o número de teste pode já ser cliente real.
  const simulado = sendContext.simulate === true;
  const existing = simulado ? null : await prisma.client.findFirst({
    where: { phone, businessId },
    select: { id: true },
  });

  let clientId: string;
  if (simulado) {
    clientId = ID_SIMULADOR;
  } else if (existing) {
    clientId = existing.id;
    await prisma.client.update({
      where: { id: clientId },
      data: { name },
    });
  } else {
    const nc = await prisma.client.create({
      data: { businessId, name, phone },
      select: { id: true },
    });
    clientId = nc.id;
  }

  const services = await prisma.service.findMany({
    where: { businessId, active: true },
    select: { id: true, name: true, price: true, durationMinutes: true },
    orderBy: { name: 'asc' },
  });

  if (!services.length) {
    await sendWhatsAppMessage(phone, config.no_services_available_message, sendContext);
    await deleteSession(phone, businessId);
    return { ok: true };
  }

  let msg = `${await formatarTexto(config.name_greeting_message, businessId, { clientName: name })}\n\n📋 *${tituloLista(config.choose_service_title)}:*\n\n`;
  services.forEach((s, i) => {
    msg += `*${i + 1}* • 💈 *${s.name}* — R$ ${Number(s.price).toFixed(2)} (${s.durationMinutes} min)\n`;
  });
  msg += '\n*0* • ↩️ Voltar ao menu';

  await updateSession(phone, businessId, STEPS.CHOOSE_SERVICE, {
    clientId,
    clientName: name,
    services: services.map((s) => ({
      id: s.id,
      name: s.name,
      price: s.price.toString(),
      duration_minutes: s.durationMinutes,
    })),
  });
  await enviar(phone, businessId, {
    message: msg, opcoes: opcoesDeServicos(services.map((s) => ({ ...s, duracao: s.durationMinutes }))),
  }, sendContext);
  return { ok: true };
};

const handleChooseServiceStep = async (
  phone: string,
  text: string,
  businessId: string,
  sessionData: Record<string, unknown>,
  config: BotConfig,
  sendContext: SendWhatsAppMessageContext
): Promise<{ ok: boolean }> => {
  if (text === '0' || text.toLowerCase() === 'menu') {
    const r = await goBackToMainMenu(phone, businessId);
    await enviar(phone, businessId, r, sendContext);
    return { ok: true };
  }

  const choice = normalizeChoice(text);
  const services = (sessionData.services as ServiceRow[]) || [];

  if (!choice || choice < 1 || choice > services.length) {
    let msg = `${config.invalid_option_message}\n\n📋 *${tituloLista(config.choose_service_title)}:*\n\n`;
    services.forEach((s, i) => {
      msg += `*${i + 1}* • 💈 *${s.name}* — R$ ${Number(s.price).toFixed(2)} (${s.duration_minutes} min)\n`;
    });
    msg += '\n*0* • ↩️ Voltar ao menu';
    await enviar(phone, businessId, { message: msg, opcoes: opcoesDaSessaoDeServicos(services) }, sendContext);
    return { ok: true };
  }

  const sel = services[choice - 1];
  if (!sel) {
    await sendWhatsAppMessage(phone, config.invalid_option_message, sendContext);
    return { ok: true };
  }

  const professionals = await prisma.professional.findMany({
    where: { businessId, active: true, available: true },
    select: { id: true, name: true },
    orderBy: { name: 'asc' },
  });

  if (!professionals.length) {
    await sendWhatsAppMessage(phone, await formatarTexto(config.no_professionals_message, businessId), sendContext);
    await deleteSession(phone, businessId);
    return { ok: true };
  }

  await updateSession(phone, businessId, STEPS.CHOOSE_PROFESSIONAL, {
    ...sessionData,
    serviceId: sel.id,
    serviceName: sel.name,
    servicePrice: sel.price,
    serviceDuration: sel.duration_minutes,
    professionals: professionals.map((b) => ({ id: b.id, name: b.name })),
  });

  let msg = `${await formatarTexto(config.service_selected_message, businessId, { serviceName: sel.name })}\n\n👤 *${tituloLista(config.choose_professional_title)}:*\n\n`;
  professionals.forEach((b, i) => { msg += `*${i + 1}* • 👤 *${b.name}*\n`; });
  msg += '\n*0* • ↩️ Voltar ao menu';
  await enviar(phone, businessId, { message: msg, opcoes: opcoesDeNomes(professionals) }, sendContext);
  return { ok: true };
};

const handleChooseProfessionalStep = async (
  phone: string,
  text: string,
  businessId: string,
  sessionData: Record<string, unknown>,
  config: BotConfig,
  sendContext: SendWhatsAppMessageContext,
  businessSettings: BusinessSettings,
  now: Date
): Promise<{ ok: boolean }> => {
  if (text === '0' || text.toLowerCase() === 'menu') {
    const r = await goBackToMainMenu(phone, businessId);
    await enviar(phone, businessId, r, sendContext);
    return { ok: true };
  }

  const choice = normalizeChoice(text);
  const professionals = (sessionData.professionals as ProfessionalRow[]) || [];

  if (!choice || choice < 1 || choice > professionals.length) {
    let msg = `${config.invalid_option_message}\n\n👤 *${tituloLista(config.choose_professional_title)}:*\n\n`;
    professionals.forEach((b, i) => { msg += `*${i + 1}* • 👤 *${b.name}*\n`; });
    msg += '\n*0* • ↩️ Voltar ao menu';
    await enviar(phone, businessId, { message: msg, opcoes: opcoesDeNomes(professionals) }, sendContext);
    return { ok: true };
  }

  const sel = professionals[choice - 1];
  if (!sel) {
    await sendWhatsAppMessage(phone, config.invalid_option_message, sendContext);
    return { ok: true };
  }

  // Dias no fuso do estabelecimento; depois do fechamento a lista começa amanhã.
  const availableDates = proximosDiasAgendaveis(businessSettings, 7, now);

  await updateSession(phone, businessId, STEPS.CHOOSE_DATE, {
    ...sessionData,
    professionalId: sel.id,
    professionalName: sel.name,
    availableDates,
  });

  const selecionado = await formatarTexto(config.professional_selected_message, businessId, { professionalName: sel.name });
  await enviar(phone, businessId, comAviso(selecionado, listaDeDatas(config, availableDates)), sendContext);
  return { ok: true };
};

const listaDeDatas = (config: BotConfig, datas: string[]): MensagemDoRobo => {
  const dias = datas.map((d) => formatDateBR(d, { weekday: 'long', day: '2-digit', month: '2-digit' }));
  const linhas = dias.map((dia, i) => `*${i + 1}* • 📅 ${dia}\n`);
  return {
    message: `📅 *${tituloLista(config.choose_date_title)}:*\n\n${linhas.join('')}\n*0* • ↩️ Voltar ao menu`,
    opcoes: opcoesDeTextos(dias, 'Ver datas'),
  };
};

/** A linha "*0* • Voltar" no fim do texto de agenda cheia: sai quando as opções da lista de espera já trazem a delas. */
const LINHA_VOLTAR_NO_FIM = /\s*\n\*?0\*?\s*•[^\n]*\s*$/;

/** Sem horários na data. Com o dia cheio oferece a lista de espera; remarcação segue só com o aviso. */
const responderSemHorarios = async (
  phone: string,
  businessId: string,
  sessionData: Record<string, unknown>,
  config: BotConfig,
  sendContext: SendWhatsAppMessageContext,
  businessSettings: BusinessSettings,
  selectedDate: string,
  diaCheio: boolean
): Promise<{ ok: boolean }> => {
  const remarcando = Boolean(sessionData.rescheduleAppointmentId ?? sessionData.appointmentId);
  const oferecerLista = diaCheio && !remarcando;

  let msg = await formatarTexto(config.no_slots_message, businessId);
  if (oferecerLista) msg = msg.replace(LINHA_VOLTAR_NO_FIM, '');
  if (businessSettings.allowWalkins) msg += `\n\nℹ️ ${await formatarTexto(config.walkin_notice, businessId)}`;
  if (oferecerLista) {
    msg += `\n\n${await formatarTexto(config.waitlist_options_message, businessId)}`;
    await updateSession(phone, businessId, STEPS.WAITLIST_OFFER, { ...sessionData, selectedDate });
  }

  await enviar(phone, businessId, { message: msg, ...(oferecerLista ? { opcoes: opcoesListaDeEspera() } : {}) }, sendContext);
  return { ok: true };
};

const handleWaitlistOfferStep = async (
  phone: string,
  text: string,
  businessId: string,
  sessionData: Record<string, unknown>,
  config: BotConfig,
  sendContext: SendWhatsAppMessageContext
): Promise<{ ok: boolean }> => {
  const choice = normalizeChoice(text);

  if (choice === 0 || text.toLowerCase() === 'menu') {
    const r = await goBackToMainMenu(phone, businessId);
    await enviar(phone, businessId, r, sendContext);
    return { ok: true };
  }

  if (choice === 2) {
    await updateSession(phone, businessId, STEPS.CHOOSE_DATE, sessionData);
    await enviar(phone, businessId, listaDeDatas(config, (sessionData.availableDates as string[]) || []), sendContext);
    return { ok: true };
  }

  if (choice !== 1) {
    const opcoes = await formatarTexto(config.waitlist_options_message, businessId);
    await enviar(phone, businessId, { message: `${config.invalid_option_message}\n\n${opcoes}`, opcoes: opcoesListaDeEspera() }, sendContext);
    return { ok: true };
  }

  const simulado = sendContext.simulate === true;
  const selectedDate = sessionData.selectedDate as string;
  const clientName = (sessionData.clientName as string) || '';
  const serviceName = (sessionData.serviceName as string) || '';

  if (!simulado) {
    try {
      await waitlistService.inscreverCliente(businessId, {
        clientId: sessionData.clientId as string,
        clientName,
        serviceId: sessionData.serviceId as string,
        serviceName,
        professionalId: sessionData.professionalId as string,
        desiredDate: selectedDate,
        period: 'qualquer',
      });
    } catch (error) {
      // A sessão continua neste passo: a cliente pode responder 1 de novo.
      logger.error({ err: error, phone, businessId }, 'Falha ao inscrever na lista de espera via WhatsApp bot');
      await sendWhatsAppMessage(phone, config.waitlist_failed_message, sendContext);
      return { ok: true };
    }
  }

  const inscrita = await formatarTexto(config.waitlist_joined_message, businessId, {
    clientName,
    serviceName,
    professionalName: (sessionData.professionalName as string) || '',
    dateFormatted: formatDateBR(selectedDate, { day: '2-digit', month: '2-digit', year: 'numeric' }),
  });
  const enviada = await sendWhatsAppMessage(phone, simulado ? `${inscrita}\n\n${AVISO_TESTE}` : inscrita, sendContext);
  if (enviada) await deleteSession(phone, businessId);
  return { ok: enviada };
};

const handleChooseDateStep = async (
  phone: string,
  text: string,
  businessId: string,
  sessionData: Record<string, unknown>,
  config: BotConfig,
  sendContext: SendWhatsAppMessageContext,
  businessSettings: BusinessSettings,
  options: { now?: Date } = {}
): Promise<{ ok: boolean }> => {
  if (text === '0' || text.toLowerCase() === 'menu') {
    const r = await goBackToMainMenu(phone, businessId);
    await enviar(phone, businessId, r, sendContext);
    return { ok: true };
  }

  const choice = normalizeChoice(text);
  const availableDates = (sessionData.availableDates as string[]) || [];

  if (!choice || choice < 1 || choice > availableDates.length) {
    await enviar(phone, businessId, comAviso(config.invalid_option_message, listaDeDatas(config, availableDates)), sendContext);
    return { ok: true };
  }

  const selectedDate = availableDates[choice - 1];
  if (!selectedDate) {
    await sendWhatsAppMessage(phone, config.invalid_option_message, sendContext);
    return { ok: true };
  }

  if (!isBusinessOpenOnDate(businessSettings, selectedDate)) {
    await sendWhatsAppMessage(phone, config.closed_day_message, sendContext);
    return { ok: true };
  }

  const professionalId = sessionData.professionalId as string | undefined;

  // Remarcação de exemplo no simulador sem profissional ativo: não há agenda para consultar.
  if (!professionalId) {
    await sendWhatsAppMessage(phone, await formatarTexto(config.no_professionals_message, businessId), sendContext);
    await deleteSession(phone, businessId);
    return { ok: true };
  }

  // Na remarcação o próprio agendamento não pode bloquear o horário que ele já ocupa.
  const ocupados = await appointmentsPrismaRepository.getBookedRanges(
    businessId, professionalId, selectedDate, agendamentoSendoRemarcado(sessionData, sendContext),
  );
  const serviceDuration = (sessionData.serviceDuration as number) || (businessSettings.slotIntervalMinutes ?? 30);

  const pausa = await appointmentsPrismaRepository.getProfessionalBreak(professionalId, businessId);
  const doGoogle = await googleAgendaService.bloqueiosDoDia(businessId, professionalId, selectedDate);

  const availableSlots = generateAvailableTimeSlots(
    businessSettings,
    selectedDate,
    {
      serviceDurationMinutes: serviceDuration,
      blockedRanges: [...ocupados, ...(pausa ? [pausa] : []), ...doGoogle],
      currentDate: options?.now || new Date(),
    }
  );

  if (!availableSlots.length) {
    // Sem nenhuma reserva ainda haveria horário? Então o dia está cheio, e não só encerrado.
    const diaCheio = generateAvailableTimeSlots(businessSettings, selectedDate, {
      serviceDurationMinutes: serviceDuration,
      currentDate: options?.now || new Date(),
    }).length > 0;
    return responderSemHorarios(phone, businessId, sessionData, config, sendContext, businessSettings, selectedDate, diaCheio);
  }

  await updateSession(phone, businessId, STEPS.CHOOSE_TIME, {
    ...sessionData,
    selectedDate,
    availableSlots,
  });

  // FIX Bug 5
  const dateFormatted = formatDateBR(selectedDate, { weekday: 'long', day: '2-digit', month: '2-digit' });

  let msg = `📅 *${dateFormatted}*\n\n⏰ *${tituloLista(config.choose_time_title)}:*\n\n`;
  availableSlots.forEach((slot: string, index: number) => { msg += `*${index + 1}* • 🕐 ${slot}\n`; });

  if (businessSettings.allowWalkins) {
    msg += `\nℹ️ ${await formatarTexto(config.walkin_notice, businessId)}\n`;
  }

  msg += '\n*0* • ↩️ Voltar ao menu';
  await enviar(phone, businessId, { message: msg, opcoes: opcoesDeHorarios(availableSlots) }, sendContext);
  return { ok: true };
};

/** Id do agendamento que está mudando de horário; nada numa marcação nova ou no simulador. */
const agendamentoSendoRemarcado = (
  sessionData: Record<string, unknown>,
  sendContext: SendWhatsAppMessageContext,
): string | undefined =>
  sendContext.simulate === true
    ? undefined
    // Sessão aberta antes do deploy guardava o agendamento em `appointmentId`.
    : (sessionData.rescheduleAppointmentId ?? sessionData.appointmentId) as string | undefined;

const handleChooseTimeStep = async (
  phone: string,
  text: string,
  businessId: string,
  sessionData: Record<string, unknown>,
  config: BotConfig,
  sendContext: SendWhatsAppMessageContext,
  businessSettings: BusinessSettings
): Promise<{ ok: boolean }> => {
  if (text === '0' || text.toLowerCase() === 'menu') {
    const r = await goBackToMainMenu(phone, businessId);
    await enviar(phone, businessId, r, sendContext);
    return { ok: true };
  }

  const choice = normalizeChoice(text);
  const availableSlots = (sessionData.availableSlots as string[]) || [];

  if (!choice || choice < 1 || choice > availableSlots.length) {
    let msg = `${config.invalid_option_message}\n\n⏰ *${tituloLista(config.choose_time_title)}:*\n\n`;
    availableSlots.forEach((slot, index) => { msg += `*${index + 1}* • 🕐 ${slot}\n`; });
    msg += '\n*0* • ↩️ Voltar ao menu';
    await enviar(phone, businessId, { message: msg, opcoes: opcoesDeHorarios(availableSlots) }, sendContext);
    return { ok: true };
  }

  const selectedTime = availableSlots[choice - 1];
  if (!selectedTime) {
    await sendWhatsAppMessage(phone, config.invalid_option_message, sendContext);
    return { ok: true };
  }
  const selectedDate = sessionData.selectedDate as string;
  const professionalId = sessionData.professionalId as string;
  // Sessão aberta antes do deploy guardava o agendamento em `appointmentId`.
  const rescheduleAppointmentId = (sessionData.rescheduleAppointmentId ?? sessionData.appointmentId) as string | undefined;
  const simulado = sendContext.simulate === true;

  const conflito = await appointmentsPrismaRepository.hasConflict({
    businessId, professionalId, serviceId: sessionData.serviceId as string,
    date: selectedDate, time: selectedTime, excludeId: agendamentoSendoRemarcado(sessionData, sendContext),
  });

  const oferecerOutrosHorarios = async (): Promise<{ ok: boolean }> => {
    await sendWhatsAppMessage(phone, config.slot_taken_message, sendContext);

    const ocupados = await appointmentsPrismaRepository.getBookedRanges(
      businessId, professionalId, selectedDate, agendamentoSendoRemarcado(sessionData, sendContext),
    );
    const duracao = (sessionData.serviceDuration as number) || 1;
    const newSlots = availableSlots.filter((s) => !cruzaAlgum(paraMinutos(s), duracao, ocupados));

    if (!newSlots.length) {
      return responderSemHorarios(phone, businessId, sessionData, config, sendContext, businessSettings, selectedDate, true);
    }

    /**
     * FIX Bug 6 — persiste newSlots na sessão ANTES de retornar.
     */
    await updateSession(phone, businessId, STEPS.CHOOSE_TIME, {
      ...sessionData,
      availableSlots: newSlots,
    });

    let msg = `⏰ *${tituloLista(config.choose_time_title)}:*\n\n`;
    newSlots.forEach((slot, index) => { msg += `*${index + 1}* • 🕐 ${slot}\n`; });
    msg += '\n*0* • ↩️ Voltar ao menu';
    await enviar(phone, businessId, { message: msg, opcoes: opcoesDeHorarios(newSlots) }, sendContext);
    return { ok: true };
  };

  if (conflito) return oferecerOutrosHorarios();

  if (rescheduleAppointmentId) {
    try {
      if (!simulado) await appointmentService.update(rescheduleAppointmentId, businessId, {
        date: selectedDate,
        time: selectedTime,
        professionalId,
      });
    } catch (error) {
      if (error instanceof ConflictError) return oferecerOutrosHorarios();
      if (error instanceof NotFoundError || error instanceof ForbiddenError) {
        // O agendamento foi cancelado, concluído ou mudou enquanto ela escolhia: volta ao menu.
        const menu = await goBackToMainMenu(phone, businessId);
        await enviar(phone, businessId, comAviso(config.reschedule_inactive_message, menu), sendContext);
        return { ok: true };
      }
      logger.error({ err: error, phone, businessId, rescheduleAppointmentId }, 'Falha ao remarcar agendamento via WhatsApp bot');
      await sendWhatsAppMessage(phone, config.reschedule_failed_message, sendContext);
      return { ok: true };
    }

    // Sessão antiga não tem os nomes: busca pelo agendamento para a mensagem não sair com campo vazio.
    let serviceName = (sessionData.serviceName as string) || '';
    let professionalName = (sessionData.professionalName as string) || '';
    if ((!serviceName || !professionalName) && !simulado) {
      const ag = await prisma.appointment.findFirst({
        where: { id: rescheduleAppointmentId, businessId },
        select: { service: { select: { name: true } }, professional: { select: { name: true } } },
      }).catch(() => null);
      serviceName = serviceName || ag?.service?.name || '';
      professionalName = professionalName || ag?.professional?.name || '';
    }
    const remarcadoMsg = await formatarTexto(config.reschedule_success_message, businessId, {
      serviceName,
      professionalName,
      dateFormatted: formatDateBR(selectedDate, { day: '2-digit', month: '2-digit', year: 'numeric' }),
      time: selectedTime,
    });
    const remarcadoEnviado = await sendWhatsAppMessage(phone, simulado ? `${remarcadoMsg}\n\n${AVISO_TESTE}` : remarcadoMsg, sendContext);
    if (remarcadoEnviado) {
      await deleteSession(phone, businessId);
    }
    return { ok: remarcadoEnviado };
  }

  const appointmentPayload = {
    clientId: sessionData.clientId as string,
    professionalId,
    serviceId: sessionData.serviceId as string,
    date: selectedDate,
    time: selectedTime,
  };

  logger.info(
    {
      phone,
      businessId,
      autoConfirmAppointments: businessSettings.autoConfirmAppointments,
    },
    'Iniciando criacao de agendamento via WhatsApp bot'
  );

  logger.debug(
    {
      phone,
      businessId,
      appointmentPayload,
    },
    'Payload consolidado para criacao de agendamento via WhatsApp bot'
  );

  // Sinal pelo robô (opção do proprietário): vira pré-reserva e a confirmação só sai depois do pagamento.
  const envioDoSinal = {
    phone, businessId, config, sendContext, time: selectedTime,
    dateFormatted: formatDateBR(selectedDate, { day: '2-digit', month: '2-digit', year: 'numeric' }),
  };
  if (simulado) {
    const simulou = await simularPedidoDoSinal({ businessId, serviceId: appointmentPayload.serviceId }, envioDoSinal);
    if (simulou !== null) {
      if (simulou) await deleteSession(phone, businessId);
      return { ok: simulou };
    }
  } else {
    let sinal: SinalDoRobo | null;
    try {
      sinal = await reservarComSinalSeAtivo({ businessId, ...appointmentPayload });
    } catch (error) {
      if (error instanceof ConflictError) return oferecerOutrosHorarios();
      logger.error({ err: error, phone, businessId, appointmentPayload }, 'Falha ao criar a pré-reserva com sinal via WhatsApp bot');
      await sendWhatsAppMessage(phone, config.booking_failed_message, sendContext);
      return { ok: true };
    }
    if (sinal) return { ok: await enviarPedidoDoSinal(sinal, envioDoSinal) };
  }

  let createdAppointment: { id: string; status: string };
  try {
    createdAppointment = simulado
      ? { id: ID_SIMULADOR, status: 'confirmado' }
      : await appointmentService.create(businessId, appointmentPayload, { source: 'whatsapp' }) as { id: string; status: string };
  } catch (error) {
    logger.error(
      {
        err: error,
        phone,
        businessId,
        appointmentPayload,
      },
      'Falha ao persistir agendamento via WhatsApp bot'
    );

    await sendWhatsAppMessage(phone, config.booking_failed_message, sendContext);

    return { ok: true };
  }

  logger.info(
    {
      appointmentId: createdAppointment.id,
      appointmentStatus: createdAppointment.status,
      phone,
      businessId,
      clientId: appointmentPayload.clientId,
      professionalId: appointmentPayload.professionalId,
      serviceId: appointmentPayload.serviceId,
    },
    'Agendamento persistido via WhatsApp bot'
  );

  // FIX Bug 5
  const { dateFormatted } = envioDoSinal;

  const confirmationMsg = await formatarTexto(config.confirmation_message, businessId, {
    serviceName: (sessionData.serviceName as string) || '',
    professionalName: (sessionData.professionalName as string) || '',
    dateFormatted,
    time: selectedTime,
    servicePrice: Number(sessionData.servicePrice).toFixed(2),
    clientName: (sessionData.clientName as string) || '',
  });

  const confirmationSent = await sendWhatsAppMessage(
    phone,
    simulado ? `${confirmationMsg}\n\n${AVISO_TESTE}` : confirmationMsg,
    sendContext
  );

  logger.info(
    {
      appointmentId: createdAppointment.id,
      phone,
      businessId,
      confirmationSent,
    },
    'Resultado do envio de confirmacao de agendamento via WhatsApp bot'
  );

  if (confirmationSent) {
    await deleteSession(phone, businessId);
  }

  return { ok: confirmationSent };
};

/**
 * Pré-reserva à espera do sinal. Qualquer texto lembra o prazo (sem criar outra reserva); `0` cancela.
 * Reserva que já expirou, foi paga ou cancelada encerra a espera e reabre o menu.
 */
const handleAwaitingDepositStep = async (
  phone: string,
  text: string,
  businessId: string,
  sessionData: Record<string, unknown>,
  config: BotConfig,
  sendContext: SendWhatsAppMessageContext,
  businessSettings: BusinessSettings
): Promise<{ ok: boolean }> => {
  const appointmentId = sessionData.appointmentId as string | undefined;
  const espera = appointmentId ? await reservaEmEspera(appointmentId, businessId) : null;

  const reabrirMenu = async (): Promise<{ ok: boolean }> => {
    await deleteSession(phone, businessId);
    await createSession(phone, businessId);
    return { ok: await enviar(phone, businessId, await buildContextualMenuMessage(businessId, businessSettings, config), sendContext) };
  };

  if (!espera || !appointmentId) return reabrirMenu();

  if (text === '0') {
    let resultado: Awaited<ReturnType<typeof cancelarEsperaDoSinal>>;
    try {
      resultado = await cancelarEsperaDoSinal(appointmentId, businessId);
    } catch (error) {
      logger.error({ err: error, phone, businessId, appointmentId }, 'Falha ao cancelar a pré-reserva do sinal via WhatsApp bot');
      return { ok: await sendWhatsAppMessage(phone, config.cancel_failed_message, sendContext) };
    }
    if (resultado === 'paga') {
      // Pago entre a leitura e o pedido de cancelar: a confirmação sai pelo pagamento, nada a cancelar.
      await deleteSession(phone, businessId);
      return { ok: true };
    }
    if (resultado === 'encerrada') return reabrirMenu();
    await deleteSession(phone, businessId);
    return { ok: await sendWhatsAppMessage(phone, await formatarTexto(config.deposit_cancelled_message, businessId), sendContext) };
  }

  const aguardando = await formatarTexto(config.deposit_waiting_message, businessId, {
    prazoMin: String(minutosRestantes(espera.expiresAt)),
  });
  return { ok: await sendWhatsAppMessage(phone, aguardando, sendContext) };
};

// ==================== HANDLER PRINCIPAL ====================

// PROBLEMA 3 — Deduplicação interna do fluxo: impede processar o mesmo messageId
// mais de uma vez, mesmo que o handler seja chamado por diferentes entry points.
const FLOW_PROCESSED_MESSAGES = new Map<string, number>();
const FLOW_DEDUPE_TTL_MS = 10 * 60 * 1000;
const FLOW_DEDUPE_MAX_KEYS = 5000;

const pruneFlowDedupeCache = (): void => {
  const now = Date.now();
  for (const [key, expiresAt] of FLOW_PROCESSED_MESSAGES.entries()) {
    if (expiresAt <= now) {
      FLOW_PROCESSED_MESSAGES.delete(key);
    }
  }
  if (FLOW_PROCESSED_MESSAGES.size > FLOW_DEDUPE_MAX_KEYS) {
    const overflow = FLOW_PROCESSED_MESSAGES.size - FLOW_DEDUPE_MAX_KEYS;
    let removed = 0;
    for (const key of FLOW_PROCESSED_MESSAGES.keys()) {
      FLOW_PROCESSED_MESSAGES.delete(key);
      removed += 1;
      if (removed >= overflow) break;
    }
  }
};

const resolveIncomingMessageInput = (
  phoneOrPayload: unknown,
  text: unknown,
  options: HandleIncomingMessageOptions = {}
): ResolveIncomingMessageResult => {
  const isPayloadInput = phoneOrPayload && typeof phoneOrPayload === 'object' && !Array.isArray(phoneOrPayload);
  const payload = isPayloadInput ? (phoneOrPayload as Record<string, unknown>) : {};
  const preExtractedPhone = normalizeWhatsAppNumber(options?.preExtractedPhone);
  const preExtractedText = normalizeText(options?.preExtractedText);
  const preExtractedInstanceName = normalizeFlowInstanceName(options?.preExtractedInstanceName);
  const preResolvedAuthorExtraction =
    options?.preResolvedAuthorExtraction &&
    typeof options.preResolvedAuthorExtraction === 'object'
      ? options.preResolvedAuthorExtraction
      : null;

  // BUG FIX: resolve instance name BEFORE resolving connected number
  const instanceNameCandidate = preExtractedInstanceName || (isPayloadInput ? extractWebhookInstanceName(payload) : null);
  const connectedNumber = resolveConnectedNumber(instanceNameCandidate);

  const preExtractedInstanceNumbers = Array.isArray(options?.preExtractedInstanceNumbers)
    ? options.preExtractedInstanceNumbers : [];

  const baseKnownInstanceNumbers = mergeKnownInstanceNumbers([connectedNumber, ...preExtractedInstanceNumbers]);

  if (!isPayloadInput) {
    return {
      normalizedPhone: normalizeWhatsAppNumber(phoneOrPayload),
      normalizedText: normalizeText(text),
      remoteJidOriginal: typeof phoneOrPayload === 'string' && (phoneOrPayload as string).includes('@') ? (phoneOrPayload as string).trim() : null,
      payloadSummary: null,
      phoneExtraction: null,
      knownInstanceNumbers: baseKnownInstanceNumbers,
      instanceName: preExtractedInstanceName,
    };
  }

  const rawExtraction = extractWhatsAppPhoneFromWebhookDetailed(payload, {
    connectedNumbers: baseKnownInstanceNumbers,
    messageText: preExtractedText || normalizeText(text),
  }) as unknown as PhoneExtraction;
  const extraction: PhoneExtraction =
    preResolvedAuthorExtraction?.phone && !rawExtraction?.phone
      ? preResolvedAuthorExtraction
      : rawExtraction;

  const payloadInstanceNumbers = extractWhatsAppInstanceNumbersFromWebhook(payload, {
    connectedNumbers: baseKnownInstanceNumbers,
  }) as string[];

  const knownInstanceNumbers = mergeKnownInstanceNumbers([
    ...baseKnownInstanceNumbers,
    ...payloadInstanceNumbers,
    ...(Array.isArray(extraction.instanceNumbers) ? extraction.instanceNumbers : []),
  ]);

  return {
    normalizedPhone: preExtractedPhone || extraction.phone,
    normalizedText: preExtractedText || extractTextFromWebhook(payload),
    remoteJidOriginal: extractWhatsAppRemoteJidFromWebhook(payload) as string | null,
    payloadSummary: buildWebhookPayloadSummary(payload),
    phoneExtraction: extraction,
    knownInstanceNumbers,
    instanceName: instanceNameCandidate,
  };
};

export const handleIncomingMessage = async (
  phoneOrPayload: unknown,
  text: unknown,
  options: HandleIncomingMessageOptions = {}
): Promise<FlowResult> => {
  const isPayloadInput = Boolean(phoneOrPayload && typeof phoneOrPayload === 'object' && !Array.isArray(phoneOrPayload));
  // Three-state: true=explicitly from bot, false=explicitly NOT from bot, undefined=field absent
  const payloadFromMeExplicit: boolean | undefined = isPayloadInput
    ? isFromMeExplicit(phoneOrPayload as Record<string, unknown>)
    : undefined;
  // Keep legacy boolean for backward-compat with isFromMe-based call at line below
  const payloadFromMe = payloadFromMeExplicit === true;

  const {
    normalizedPhone,
    normalizedText,
    remoteJidOriginal,
    payloadSummary,
    phoneExtraction,
    knownInstanceNumbers,
    instanceName,
  } = resolveIncomingMessageInput(phoneOrPayload, text, options);

  const normalizedEventName = normalizeWebhookEventName(
    options?.eventName ?? payloadSummary?.event ?? (payloadSummary as Record<string, unknown>)?.type ?? ''
  ) || null;

  const connectedNumber = resolveConnectedNumber(instanceName);
  const responseCollector: ((messageText: string) => void) | null = typeof options?.captureCollector === 'function'
    ? options.captureCollector
    : Array.isArray(options?.responseCollector)
      ? (messageText: string) => {
          options.responseCollector!.push(messageText);
        }
      : null;
  const allowLidDestination = Boolean(
    phoneExtraction?.sourcePath &&
    (
      phoneExtraction.sourcePath.includes('participant') ||
      phoneExtraction.resolutionRule === 'lid_remote_jid_alt' ||
      phoneExtraction.resolutionRule === 'lid_from_fallback_promoted' ||
      phoneExtraction.resolutionRule === 'lid_sender_fallback_promoted' ||
      phoneExtraction.resolutionRule === 'lid_cache' ||
      phoneExtraction.resolutionRule === 'lid_sender_fallback'
    )
  );
  const destinationSource = phoneExtraction?.sourcePath
    || (isPayloadInput ? 'payload_normalized_phone' : 'direct_input');

  logger.info(
    {
      phone: normalizedPhone || null,
      destinationCalculated: normalizedPhone || null,
      destinationSource,
      connectedNumber,
      rawPayloadSummary: payloadSummary,
      authorResolved: phoneExtraction
        ? {
            phone: phoneExtraction.phone,
            sourcePath: phoneExtraction.sourcePath,
            candidateType: phoneExtraction.candidateType,
            confidence: phoneExtraction.confidence,
            resolutionRule: phoneExtraction.resolutionRule,
            fromMe: phoneExtraction.fromMe,
            remoteJidOriginal: phoneExtraction.remoteJidOriginal,
          }
        : null,
      eventName: normalizedEventName,
      messageId: options?.messageId || null,
      dedupeKey: options?.dedupeKey || null,
    },
    'TRACE destino WhatsApp antes da decisao'
  );

  // FIX Evolution API v1 @lid
  const effectiveLidJid = options?.lidJid || phoneExtraction?.lidJid || null;
  const isLidDirectMode = Boolean(options?.allowLidDirect) || Boolean(phoneExtraction?.allowLidDirect);

  const sendContext: SendWhatsAppMessageContext = {
    origin: 'bot',
    ...(remoteJidOriginal ? { remoteJidOriginal } : {}),
    ...(effectiveLidJid ? { remoteJidOriginal: effectiveLidJid } : {}),
    ...(normalizedEventName ? { eventName: normalizedEventName } : {}),
    ...(instanceName ? { instanceName } : {}),
    ...(options?.dedupeKey ? { dedupeKey: options.dedupeKey } : {}),
    ...(options?.messageId ? { messageId: options.messageId } : {}),
    ...(responseCollector ? { captureCollector: responseCollector } : {}),
    ...(options?.simulationMode ? { simulate: true } : {}),
    ...(allowLidDestination || isLidDirectMode ? { allowLidDestination: true } : {}),
    ...(phoneExtraction ? { extraction: phoneExtraction } : {}),
    knownInstanceNumbers,
  };

  const flowDebugBase: Record<string, unknown> = {
    phone: normalizedPhone || null,
    remoteJidOriginal: remoteJidOriginal || null,
    eventName: normalizedEventName,
    dedupeKey: sendContext.dedupeKey,
    messageId: sendContext.messageId,
    instanceName: instanceName || null,
  };

  logger.debug(
    {
      ...flowDebugBase,
      normalizedTextLength: normalizedText ? normalizedText.length : 0,
      knownInstanceNumbers,
      payloadSummary,
      instanceName,
      authorResolution: phoneExtraction
        ? {
            phone: phoneExtraction.phone,
            sourcePath: phoneExtraction.sourcePath,
            candidateType: phoneExtraction.candidateType,
            confidence: phoneExtraction.confidence,
            resolutionRule: phoneExtraction.resolutionRule,
            rejections: phoneExtraction.rejections,
            instanceNumbers: phoneExtraction.instanceNumbers,
          }
        : null,
    },
    'Entrada normalizada do fluxo WhatsApp'
  );

  try {
    // Three-state fromMe: payload is primary source of truth; extraction is fallback for string inputs.
    // extractWebhookFromMe uses normalizeWebhookBoolean which returns false for absent fields —
    // can't distinguish absent vs explicit false. Only propagate extraction's true; treat false as uncertain.
    const fromMe: boolean | undefined =
      payloadFromMeExplicit !== undefined ? payloadFromMeExplicit
      : (phoneExtraction?.fromMe === true ? true : undefined);
    const authorPhone = normalizedPhone;

    // REGRA 1: Bloqueio por fromMe
    if (fromMe) {
      logger.info({ ...flowDebugBase, fromMe: true }, 'Mensagem ignorada: fromMe=true');
      return { ok: false, ignored: true, reason: 'from_me' };
    }

    // PROBLEMA 3 — Deduplicação interna do fluxo por messageId
    const flowMessageId = options?.messageId || options?.dedupeKey || null;
    if (flowMessageId) {
      pruneFlowDedupeCache();
      if (FLOW_PROCESSED_MESSAGES.has(flowMessageId)) {
        logger.info(
          { ...flowDebugBase, messageId: flowMessageId, reason: 'flow_dedupe' },
          'Mensagem ignorada por deduplicacao interna do fluxo'
        );
        return { ok: false, ignored: true, reason: 'flow_dedupe' };
      }
      FLOW_PROCESSED_MESSAGES.set(flowMessageId, Date.now() + FLOW_DEDUPE_TTL_MS);
    }

    // REGRA 1: Bloqueio por authorPhone ausente
    if (!authorPhone) {
      logger.warn({ ...flowDebugBase, payload: payloadSummary, knownInstanceNumbers, phoneExtraction },
        'Mensagem ignorada: telefone nao identificado');
      return { ok: false, ignored: true, reason: 'ambiguous_phone' };
    }

    // REGRA 1: Bloqueio de auto-resposta — heurística de número (skipped quando fromMe===false)
    // fromMe===false é sinal definitivo da Evolution API: mensagem NÃO veio do bot.
    // Só executar comparação de números quando fromMe é desconhecido (undefined) ou true.
    if (fromMe !== false) {
      if (connectedNumber && isSelfMessage({ authorPhone, connectedNumber })) {
        const normalizedAuth = normalizeWhatsAppNumber(authorPhone);
        const normalizedConn = normalizeWhatsAppNumber(connectedNumber);
        logger.warn(
          {
            ...flowDebugBase,
            fromMe,
            authorPhone,
            normalizedAuthor: normalizedAuth,
            connectedNumber,
            normalizedConnected: normalizedConn,
            remoteJid: remoteJidOriginal,
            reason: 'self_reply_blocked',
            decisionReason: 'phone_match_with_unknown_fromMe',
          },
          'Bloqueado: auto-resposta por comparação de número (fromMe desconhecido)'
        );
        return { ok: false, ignored: true, reason: 'self_reply_blocked' };
      }

      if (
        Array.isArray(knownInstanceNumbers) &&
        knownInstanceNumbers.some((n) => isSelfMessage({ authorPhone, connectedNumber: n }))
      ) {
        const normalizedAuth = normalizeWhatsAppNumber(authorPhone);
        logger.warn(
          {
            ...flowDebugBase,
            fromMe,
            authorPhone,
            normalizedAuthor: normalizedAuth,
            connectedNumber,
            knownInstanceNumbers,
            remoteJid: remoteJidOriginal,
            reason: 'self_reply_instance_number',
            decisionReason: 'instance_number_match_with_unknown_fromMe',
          },
          'Bloqueado: auto-resposta (authorPhone em knownInstanceNumbers)'
        );
        return { ok: false, ignored: true, reason: 'self_reply_blocked' };
      }
    } else {
      logger.debug(
        {
          ...flowDebugBase,
          fromMe,
          authorPhone,
          normalizedAuthor: normalizeWhatsAppNumber(authorPhone),
          connectedNumber,
          normalizedConnected: normalizeWhatsAppNumber(connectedNumber),
          remoteJid: remoteJidOriginal,
          decisionReason: 'from_me_false_heuristic_skipped',
        },
        'Auto-reply heuristic skipped: fromMe=false (Evolution API authoritative)'
      );
    }

    // REGRA 3: Sanitização do número — validar formato E.164
    const sanitizedPhone = authorPhone.replace(/\D/g, '');
    if (!sanitizedPhone || sanitizedPhone.length < 10) {
      logger.warn(
        {
          ...flowDebugBase,
          authorPhone,
          sanitizedPhone: sanitizedPhone || null,
          reason: 'invalid_phone_format',
        },
        'Numero invalido, envio cancelado'
      );
      return { ok: false, ignored: true, reason: 'invalid_phone_format' };
    }

    const destinationDecision = resolveSafeReplyDestination({
      phone: normalizedPhone,
      fromMe,
      remoteJidOriginal,
      connectedNumber,
      knownInstanceNumbers,
      extraction: phoneExtraction,
      allowLidDestination,
    }) as { ok: boolean; destination?: unknown; reason?: string; conversationKind?: string };

    if (!destinationDecision.ok) {
      logger.warn(
        {
          ...flowDebugBase,
          connectedNumber,
          knownInstanceNumbers,
          destination: destinationDecision.destination,
          destinationSource,
          destinationReason: destinationDecision.reason,
          destinationConversationKind: destinationDecision.conversationKind,
        },
        'Mensagem ignorada pela politica de destino'
      );

      return { ok: false, ignored: true, reason: destinationDecision.reason };
    }

    // REGRA 6: Log obrigatório antes de prosseguir com envio
    logger.info(
      {
        fromMe,
        authorPhone,
        connectedNumber,
        destination: sanitizedPhone,
        remoteJidOriginal: remoteJidOriginal || null,
        instanceName: instanceName || null,
      },
      'ENVIO VALIDADO'
    );

    if (!normalizedText) {
      logger.info({ ...flowDebugBase }, 'Mensagem ignorada: texto vazio');
      return { ok: false, ignored: true, reason: 'empty_text' };
    }

    const explicitBusinessId = normalizeFlowBusinessId(options?.businessId);
    const businessContextSource = explicitBusinessId
      ? String(options?.businessContextSource || 'explicit_option')
      : null;

    const businessId = await resolveFlowBusinessId({
      businessId: explicitBusinessId ?? undefined,
      source: businessContextSource ?? undefined,
      simulationMode: Boolean(options?.simulationMode),
      connectedNumber: connectedNumber ?? undefined,
      knownInstanceNumbers,
      phone: normalizedPhone ?? undefined,
      instanceName: instanceName ?? undefined,
    });

    if (!businessId) {
      logger.warn(
        {
          ...flowDebugBase,
          explicitBusinessId,
          businessContextSource,
          instanceName,
          knownInstanceNumbers,
        },
        'Mensagem ignorada: business nao resolvido'
      );
      return { ok: false, ignored: true, reason: 'business_not_resolved' };
    }

    // Carry the resolved tenant into the send context so the outbound layer
    // (sendWhatsAppText) can pick the right provider/credentials per business.
    sendContext.businessId = businessId;

    logger.info({
      ...flowDebugBase,
      text: normalizedText,
      businessId,
    }, 'Processando mensagem no fluxo WhatsApp');

    logger.info(
      {
        ...flowDebugBase,
        text: normalizedText,
        businessId,
      },
      'FLUXO EXECUTADO'
    );

    const config = await getBotConfig(businessId);
    const businessSettings = await getBusinessScheduleSettings(businessId) as unknown as BusinessSettings;
    const now = options?.now instanceof Date ? options.now : new Date();

    const greetingEvaluation = evaluateGreetingMessage(normalizedText) as {
      originalText: string;
      normalizedText: string;
      isGreeting: boolean;
      rule?: string;
      canonicalGreeting?: string;
    };
    let session: WhatsAppSession | null = await getSession(normalizedPhone!, businessId);
    const sessionExpired = Boolean(session && isSessionExpired(session));

    // Toque em botão ou lista: vale como o número da opção, e só se for da pergunta que está aberta agora.
    const toque = lerToque(options?.opcaoId);
    const toqueAntigo = Boolean(toque && !(session && !sessionExpired && toque.codigo === codigoDaSessao(session)));
    // Conversa encerrada ou expirada: o toque reabre o menu, como uma saudação, em vez de ficar sem resposta.
    const abreMenu = toque ? (!session || sessionExpired) : greetingEvaluation.isGreeting;

    logGreetingEvaluation(
      {
        ...flowDebugBase,
        businessId,
      },
      greetingEvaluation,
      {
        sessionState: session
          ? (sessionExpired ? 'expired' : 'active')
          : 'missing',
      }
    );

    // Contingência: com a conta fora de "ativa" o robô não agenda. Só responde a saudação
    // ou a quem já tem sessão ativa; o resto é ignorado. O simulador da dona segue normal.
    // Vem antes do horário de atendimento: a frase da agenda pausada é a única resposta automática.
    if (!options?.simulationMode) {
      const estadoConta = await estadoContaService.doNegocio(businessId);
      if (estadoConta.tipo !== 'ativa') {
        const sessaoAtiva = Boolean(session && !sessionExpired);
        if (!abreMenu && !sessaoAtiva) {
          return { ok: true, ignored: true, reason: 'agenda_pausada' };
        }
        if (session) await deleteSession(normalizedPhone!, businessId);
        const sent = await sendWhatsAppMessage(
          normalizedPhone!,
          await formatarTexto(config.paused_message, businessId, { businessName: await getBusinessName(businessId) }),
          sendContext
        );
        return { ok: sent, ignored: false, reason: sent ? null : 'send_failed' };
      }
    }

    // O robô atende 24h. Os horários oferecidos seguem o expediente (generateAvailableTimeSlots)
    // e, fora dele, o pedido de atendente recebe o aviso de horário de atendimento.

    if (abreMenu) {
      if (session) {
        await deleteSession(normalizedPhone!, businessId);
      }

      await createSession(normalizedPhone!, businessId);
      const menu = await buildContextualMenuMessage(businessId, businessSettings, config, now);
      const sent = await enviar(normalizedPhone!, businessId, toque ? comAviso(AVISO_TOQUE_ANTIGO, menu) : menu, sendContext);

      logger.info(
        {
          ...flowDebugBase,
          businessId,
          phone: normalizedPhone,
          originalText: greetingEvaluation.originalText,
          normalizedText: greetingEvaluation.normalizedText,
          greetingMatched: greetingEvaluation.isGreeting,
          greetingRule: greetingEvaluation.rule,
          greetingCanonical: greetingEvaluation.canonicalGreeting,
          previousSessionState: session
            ? (sessionExpired ? 'expired' : 'active')
            : 'missing',
          decision: toque ? 'toque_antigo_menu' : 'greeting_menu',
          sent,
        },
        'Decisao de fluxo WhatsApp aplicada'
      );

      return { ok: sent, ignored: false, reason: sent ? null : 'send_failed' };
    }

    if (!session || sessionExpired) {
      if (sessionExpired) {
        await deleteSession(normalizedPhone!, businessId);
      }

      // REGRA 5: Sem sessão ativa, menu SÓ dispara com saudação.
      logger.info(
        {
          ...flowDebugBase,
          businessId,
          originalText: greetingEvaluation.originalText,
          normalizedText: greetingEvaluation.normalizedText,
          greetingMatched: false,
          sessionState: sessionExpired ? 'expired' : 'missing',
          decision: 'ignored_no_greeting_no_session',
        },
        'Mensagem ignorada: sem sessao ativa e sem saudacao'
      );

      return { ok: false, ignored: true, reason: 'no_greeting_no_session' };
    }

    const currentStep = session.step;
    const sessionData = typeof session.data === 'object' && session.data !== null ? session.data : {};

    logger.info(
      {
        ...flowDebugBase,
        businessId,
        step: currentStep,
        sessionState: 'active',
        decision: 'continue_active_session',
      },
      'Sessao ativa mantida no fluxo WhatsApp'
    );

    logger.debug(
      {
        ...flowDebugBase,
        businessId,
        step: currentStep,
        text: normalizedText,
      },
      'Processando step'
    );

    const entrada = !toque ? normalizedText : toqueAntigo ? ENTRADA_TOQUE_ANTIGO : String(toque.numero);
    // Com toque antigo a etapa cai na resposta de "opção inválida", que repete a pergunta: só muda o aviso.
    const configDaEtapa: BotConfig = toqueAntigo ? {
      ...config,
      invalid_option_message: AVISO_TOQUE_ANTIGO,
      invalid_list_choice_message: AVISO_TOQUE_ANTIGO,
      name_validation_message: `${AVISO_TOQUE_ANTIGO}\n\n${config.name_validation_message}`,
      deposit_waiting_message: `${AVISO_TOQUE_ANTIGO}\n\n${config.deposit_waiting_message}`,
    } : config;
    let stepResult: { ok: boolean } = { ok: false };

    switch (currentStep) {
      case STEPS.MENU:
        stepResult = await handleMenuStep(
          normalizedPhone!,
          entrada,
          businessId,
          configDaEtapa,
          sendContext,
          estaAtendendoAgora(businessSettings, now) ? null : { businessSettings }
        );
        break;
      case STEPS.VIEW_SERVICES:
        stepResult = await handleViewServicesStep(normalizedPhone!, entrada, businessId, configDaEtapa, sendContext);
        break;
      case STEPS.INFO:
        stepResult = await handleInfoStep(normalizedPhone!, entrada, businessId, configDaEtapa, sendContext);
        break;
      case STEPS.ASK_NAME:
        stepResult = await handleAskNameStep(normalizedPhone!, entrada, businessId, configDaEtapa, sendContext);
        break;
      case STEPS.CHOOSE_SERVICE:
        stepResult = await handleChooseServiceStep(normalizedPhone!, entrada, businessId, sessionData, configDaEtapa, sendContext);
        break;
      case STEPS.CHOOSE_PROFESSIONAL:
        stepResult = await handleChooseProfessionalStep(
          normalizedPhone!, entrada, businessId, sessionData, configDaEtapa, sendContext, businessSettings, now
        );
        break;
      case STEPS.CHOOSE_DATE:
        stepResult = await handleChooseDateStep(
          normalizedPhone!,
          entrada,
          businessId,
          sessionData,
          configDaEtapa,
          sendContext,
          businessSettings,
          { now }
        );
        break;
      case STEPS.WAITLIST_OFFER:
        stepResult = await handleWaitlistOfferStep(normalizedPhone!, entrada, businessId, sessionData, configDaEtapa, sendContext);
        break;
      case STEPS.CHOOSE_TIME:
        stepResult = await handleChooseTimeStep(
          normalizedPhone!,
          entrada,
          businessId,
          sessionData,
          configDaEtapa,
          sendContext,
          businessSettings
        );
        break;
      case STEPS.AWAITING_DEPOSIT:
        stepResult = await handleAwaitingDepositStep(
          normalizedPhone!, entrada, businessId, sessionData, configDaEtapa, sendContext, businessSettings
        );
        break;
      case STEPS.CONFIRM_CANCEL: {
        const r = await handleConfirmCancel(normalizedPhone!, entrada, businessId, sessionData, configDaEtapa, sendContext.simulate === true);
        await enviar(normalizedPhone!, businessId, r, sendContext);
        stepResult = { ok: true };
        break;
      }
      case STEPS.CONFIRM_RESCHEDULE: {
        const r = await handleConfirmReschedule(normalizedPhone!, entrada, businessId, sessionData, configDaEtapa, { businessSettings, now });
        await enviar(normalizedPhone!, businessId, r, sendContext);
        stepResult = { ok: true };
        break;
      }
      case STEPS.MANAGE_CHOOSE: {
        const r = await handleManageChoose(normalizedPhone!, entrada, businessId, sessionData, configDaEtapa, sendContext.simulate === true);
        await enviar(normalizedPhone!, businessId, r, sendContext);
        stepResult = { ok: true };
        break;
      }
      case STEPS.MANAGE_ACTION: {
        const r = await handleManageAction(
          normalizedPhone!, entrada, businessId, sessionData, configDaEtapa, sendContext.simulate === true, { businessSettings, now }
        );
        await enviar(normalizedPhone!, businessId, r, sendContext);
        stepResult = { ok: true };
        break;
      }
      default: {
        logger.warn({ phone: normalizedPhone, step: currentStep }, 'Step desconhecido, resetando sessão');
        await deleteSession(normalizedPhone!, businessId);
        await createSession(normalizedPhone!, businessId);
        const sent = await enviar(
          normalizedPhone!, businessId, await buildContextualMenuMessage(businessId, businessSettings, configDaEtapa, now), sendContext
        );
        stepResult = { ok: sent };
        break;
      }
    }

    logger.info(
      {
        ...flowDebugBase,
        businessId,
        step: currentStep,
        processed: stepResult.ok,
      },
      'Resultado do fluxo WhatsApp'
    );

    return { ok: stepResult.ok, ignored: false, reason: stepResult.ok ? null : 'send_failed' };
  } catch (error) {
    logger.error(
      {
        err: error,
        ...flowDebugBase,
        text: normalizedText,
      },
      'Erro no fluxo WhatsApp'
    );
    return { ok: false, ignored: false, reason: 'flow_error', error: (error as Error)?.message };
  }
};

// ==================== WEBHOOK HANDLER ====================
// Nota: whatsapp.js (router) chama handleIncomingMessage diretamente.
// handleWebhook permanece exportado para integrações diretas sem passar pelo router.
export const handleWebhook = async (req: Request, res: Response): Promise<Response> => {
  try {
    const payload = (req.body ?? {}) as Record<string, unknown>;
    if (isFromMe(payload)) {
      return res.status(200).json({ success: true, message: 'Evento ignorado: fromMe.' });
    }
    if (!isIncomingMessageEvent(payload)) {
      return res.status(200).json({ success: true, message: 'Evento ignorado: nao e mensagem de entrada.' });
    }

    const text = extractTextFromWebhook(payload);
    const eventName = normalizeWebhookEventName(
      payload?.event ?? (payload?.data as Record<string, unknown>)?.event ?? payload?.type ?? (payload?.data as Record<string, unknown>)?.type ?? ''
    );
    const instanceName = extractWebhookInstanceName(payload);
    const connectedNumber = resolveConnectedNumber(instanceName);
    const extraction = extractWhatsAppPhoneFromWebhookDetailed(payload, {
      connectedNumbers: mergeKnownInstanceNumbers([connectedNumber]),
      messageText: text,
    }) as unknown as PhoneExtraction;

    // Extrair messageId para deduplicação interna do fluxo
    const data = payload?.data as Record<string, unknown> | undefined;
    const dataMsgs = data?.messages as Record<string, unknown>[] | undefined;
    const payloadMsgs = payload?.messages as Record<string, unknown>[] | undefined;
    const messageId: string | null = (
      ((payload?.key as Record<string, unknown>)?.id)
      ?? ((data?.key as Record<string, unknown>)?.id)
      ?? ((dataMsgs?.[0]?.key as Record<string, unknown>)?.id)
      ?? ((payloadMsgs?.[0]?.key as Record<string, unknown>)?.id)
      ?? null
    ) as string | null;

    const result = await handleIncomingMessage(payload, text, {
      preExtractedPhone: extraction.phone ?? undefined,
      preExtractedText: text,
      preExtractedInstanceNumbers: extraction.instanceNumbers,
      preResolvedAuthorExtraction: extraction,
      eventName,
      messageId: messageId ?? undefined,
    });

    return res.status(200).json({ success: true, data: { phone: extraction.phone, text, result } });
  } catch (error) {
    logger.error({ err: error }, 'Erro ao processar webhook WhatsApp');
    return res.status(500).json({
      success: false,
      message: 'Erro ao processar webhook WhatsApp',
      error: { code: 'WHATSAPP_WEBHOOK_ERROR', message: (error as Error)?.message },
    });
  }
};
