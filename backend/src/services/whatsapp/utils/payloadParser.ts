/**
 * payloadParser.ts — Parse e normalização do payload da Evolution API.
 *
 * Suporta dois formatos de envelope:
 *   - Flat: { event, instance, data: { key, message, ... }, sender, destination }
 *   - Nested legacy: { event, instanceName, key, message, sender, ... }
 *
 * Nunca lança exceção — retorna null se o payload for inválido/irreconhecível.
 */

// ── Interfaces ────────────────────────────────────────────────────────────────

export interface ParsedEvolutionWebhook {
  event: string;
  instanceName: string;
  messageId: string | null;
  remoteJid: string | null;
  fromMe: boolean;
  sender: string | null;
  destination: string | null;
  /** Texto digitado ou, num toque em botão/lista, o texto da opção. */
  text: string | null;
  /** Id da opção tocada; null em mensagem comum. */
  opcaoId: string | null;
  messageType: string | null;
  timestamp: number | null;
  raw: unknown;
}

// ── Extração de texto ─────────────────────────────────────────────────────────

const extractText = (message: unknown): string | null => {
  if (!message || typeof message !== 'object') return null;
  const msg = message as Record<string, unknown>;
  return (
    (msg.conversation as string | undefined)
    ?? ((msg.extendedTextMessage as Record<string, unknown> | undefined)?.text as string | undefined)
    ?? ((msg.imageMessage as Record<string, unknown> | undefined)?.caption as string | undefined)
    ?? ((msg.videoMessage as Record<string, unknown> | undefined)?.caption as string | undefined)
    ?? ((msg.documentMessage as Record<string, unknown> | undefined)?.caption as string | undefined)
    ?? null
  ) || null;
};

// ── Toque em botão ou lista ───────────────────────────────────────────────────

const objeto = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? v as Record<string, unknown> : {});
const textoOuNulo = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** Cada aparelho responde num formato: iPhone usa `buttons`, Android e Web usam `template`; lista é igual em todos. */
const extractToque = (message: unknown, nivel = 0): { id: string; texto: string | null } | null => {
  const msg = objeto(message);

  const botao = objeto(msg.buttonsResponseMessage);
  const modelo = objeto(msg.templateButtonReplyMessage);
  const lista = objeto(msg.listResponseMessage);
  const fluxo = objeto(msg.interactiveResponseMessage);

  const candidatos: Array<[unknown, unknown]> = [
    [botao.selectedButtonId, botao.selectedDisplayText],
    [modelo.selectedId, modelo.selectedDisplayText],
    [objeto(lista.singleSelectReply).selectedRowId, lista.title],
  ];
  const params = textoOuNulo(objeto(fluxo.nativeFlowResponseMessage).paramsJson);
  if (params) {
    try {
      candidatos.push([objeto(JSON.parse(params)).id, objeto(fluxo.body).text]);
    } catch {
      // paramsJson ilegível: segue como mensagem sem toque
    }
  }
  for (const [id, texto] of candidatos) {
    const valor = textoOuNulo(id);
    if (valor) return { id: valor, texto: textoOuNulo(texto) };
  }

  // Mensagem temporária ou de visualização única embrulha a resposta.
  if (nivel < 2) {
    for (const envelope of ['ephemeralMessage', 'viewOnceMessage', 'viewOnceMessageV2']) {
      const dentro = objeto(msg[envelope]).message;
      const toque = dentro ? extractToque(dentro, nivel + 1) : null;
      if (toque) return toque;
    }
  }
  return null;
};

// ── Extração do messageId ─────────────────────────────────────────────────────

const extractMessageId = (key: Record<string, unknown>, data: Record<string, unknown>): string | null => {
  const messages = data?.messages as Array<Record<string, unknown>> | undefined;
  return (
    (key?.id as string | undefined)
    ?? (messages?.[0]?.key as Record<string, unknown> | undefined)?.id as string | undefined
    ?? null
  );
};

// ── Normalização de evento ────────────────────────────────────────────────────

const KNOWN_EVENTS = new Set([
  'messages-upsert',
  'messages-update',
  'messages-delete',
  'connection-update',
  'qrcode-updated',
  'send-message',
]);

const normalizeEventName = (raw: unknown): string | null => {
  if (!raw || typeof raw !== 'string') return null;
  const lower = raw.toLowerCase().trim();
  return KNOWN_EVENTS.has(lower) ? lower : lower || null;
};

// ── Parser principal ──────────────────────────────────────────────────────────

/**
 * Parses a raw Evolution API webhook body into a normalized object.
 */
export const parseEvolutionWebhook = (rawBody: unknown): ParsedEvolutionWebhook | null => {
  try {
    if (!rawBody || typeof rawBody !== 'object') return null;

    const rb = rawBody as Record<string, unknown>;

    // Resolve data layer (flat vs nested)
    const data = (rb.data ?? rb) as Record<string, unknown>;

    const event = normalizeEventName(rb.event ?? rb.type ?? data.event ?? data.type);
    if (!event) return null;

    const instanceName = (
      rb.instance
      ?? rb.instanceName
      ?? data.instance
      ?? data.instanceName
      ?? null
    ) as string | null;
    if (!instanceName) return null;

    // Key block
    const messages = data.messages as Array<Record<string, unknown>> | undefined;
    const key = (data.key ?? rb.key ?? messages?.[0]?.key ?? {}) as Record<string, unknown>;
    const remoteJid = (key.remoteJid ?? null) as string | null;
    const fromMe = key.fromMe === true;
    const messageId = extractMessageId(key, data);

    // Message content
    const msgBlock = data.message ?? messages?.[0]?.message ?? rb.message ?? null;
    const toque = extractToque(msgBlock);
    const text = toque ? (toque.texto ?? 'Opção escolhida') : extractText(msgBlock);
    const messageType = (data.messageType ?? messages?.[0]?.messageType ?? null) as string | null;

    // Timestamp
    const ts = data.messageTimestamp ?? key.messageTimestamp ?? data.timestamp ?? null;
    const timestamp = ts != null ? Number(ts) : null;

    // Sender / destination (Evolution API top-level fields)
    const sender = (rb.sender ?? data.sender ?? null) as string | null;
    const destination = (rb.destination ?? data.destination ?? null) as string | null;

    return {
      event,
      instanceName,
      messageId,
      remoteJid,
      fromMe,
      sender,
      destination,
      text,
      opcaoId: toque?.id ?? null,
      messageType,
      timestamp,
      raw: rawBody,
    };
  } catch {
    return null;
  }
};
