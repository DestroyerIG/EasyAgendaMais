import nodemailer from 'nodemailer';
import type Mail from 'nodemailer/lib/mailer/index.js';
import { AppError } from '../utils/errors.js';
import { DESCONTO_INDICACAO_PERCENTUAL, DIAS_TOLERANCIA, INDICADOS_ATIVOS } from '../modules/embaixadores/embaixadores.constantes.js';
import { dataBr } from '../modules/cortesias/cortesias.rules.js';
import { ONDE_ACOMPANHAR, REGRA_GRATUIDADE } from '../modules/embaixadores/embaixadores.rules.js';
import logger from '../utils/logger.js';
import { maskEmail } from '../utils/mask.js';

let transporter: Mail | null = null;

interface SmtpConfig {
  host: string | undefined;
  port: number;
  user: string | undefined;
  pass: string | undefined;
  from: string | undefined;
  hasAuth: boolean;
  isConfigured: boolean;
}

interface VerificationUrlParams {
  token: string;
  email?: string;
}

interface EmailTemplateParams {
  verificationUrl: string;
  businessName?: string;
  ownerName?: string;
}

interface EmailTemplate {
  html: string;
  text: string;
}

interface SendVerificationEmailParams {
  to: string;
  token: string;
  businessName?: string;
  ownerName?: string;
}

interface EmailDeliveryResult {
  delivered: boolean;
  mode: 'smtp' | 'log';
}

const escaparHtml = (t: string): string =>
  t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const getFrontendBaseUrl = (): string => {
  const baseUrl = process.env.FRONTEND_URL || process.env.APP_URL || 'http://localhost:3000';
  return baseUrl.replace(/\/+$/, '');
};

const getSmtpConfig = (): SmtpConfig => {
  const host = process.env.SMTP_HOST;
  const port = Number.parseInt(process.env.SMTP_PORT || '587', 10);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  const from = process.env.SMTP_FROM;

  const hasAuth = Boolean(user && pass);
  const isConfigured = Boolean(host && Number.isFinite(port) && from);

  return {
    host,
    port,
    user,
    pass,
    from,
    hasAuth,
    isConfigured,
  };
};

const getTransporter = (): Mail | null => {
  if (transporter) {
    return transporter;
  }

  const config = getSmtpConfig();

  if (!config.isConfigured) {
    return null;
  }

  transporter = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.port === 465,
    // Sem prazo, uma porta bloqueada deixa a requisição pendurada por minutos.
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
    ...(config.hasAuth
      ? {
          auth: {
            user: config.user,
            pass: config.pass,
          },
        }
      : {}),
  });

  return transporter;
};

interface MensagemEmail { to: string; subject: string; html: string; text: string }

// Resend pela API HTTPS (porta 443). Hospedagens como o Render bloqueiam as portas SMTP de saída,
// então esta é a via preferida quando há RESEND_API_KEY.
const resendConfigurado = (): boolean => Boolean(process.env.RESEND_API_KEY && (process.env.RESEND_FROM || process.env.SMTP_FROM));

const enviarPeloResend = async ({ to, subject, html, text }: MensagemEmail): Promise<void> => {
  const resposta = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: process.env.RESEND_FROM || process.env.SMTP_FROM, to: [to], subject, html, text }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!resposta.ok) {
    throw new Error(`Resend respondeu ${resposta.status}: ${(await resposta.text()).slice(0, 300)}`);
  }
};

const buildVerificationUrl = ({ token, email }: VerificationUrlParams): string => {
  const verifyUrl = new URL('/verificar-email', getFrontendBaseUrl());
  verifyUrl.searchParams.set('token', token);

  if (email) {
    verifyUrl.searchParams.set('email', email);
  }

  return verifyUrl.toString();
};

const buildEmailTemplate = ({ verificationUrl, businessName, ownerName }: EmailTemplateParams): EmailTemplate => {
  const greetingName = ownerName || 'Tudo bem';
  // Sem artigo antes do nome: ele pode ser de qualquer gênero ("o Estúdio Y", "a Esmalteria Z").
  const shopLabel = businessName ? `o cadastro de ${businessName}` : 'seu cadastro';

  const html = `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #111827; max-width: 560px; margin: 0 auto; padding: 24px;">
      <h2 style="margin: 0 0 16px; color: #111827;">Confirme seu e-mail no EasyAgenda+</h2>
      <p style="margin: 0 0 12px;">Olá, ${greetingName}.</p>
      <p style="margin: 0 0 20px;">Recebemos ${shopLabel}. Para ativar sua conta, confirme seu e-mail no botão abaixo:</p>

      <p style="margin: 0 0 24px;">
        <a href="${verificationUrl}" style="display: inline-block; background: #f97316; color: #111827; font-weight: 700; text-decoration: none; padding: 12px 20px; border-radius: 10px;">
          Confirmar e-mail
        </a>
      </p>

      <p style="margin: 0 0 12px; color: #4b5563;">Se o botão não funcionar, copie e cole este link no navegador:</p>
      <p style="margin: 0 0 20px; word-break: break-all;"><a href="${verificationUrl}">${verificationUrl}</a></p>

      <p style="margin: 0; color: #6b7280; font-size: 13px;">Se você não criou esta conta, pode ignorar esta mensagem.</p>
    </div>
  `;

  const text = [
    'Confirme seu e-mail no EasyAgenda+',
    '',
    `Olá, ${greetingName}.`,
    '',
    'Recebemos seu cadastro. Para ativar sua conta, confirme seu e-mail no link abaixo:',
    verificationUrl,
    '',
    'Se você não criou esta conta, pode ignorar esta mensagem.',
  ].join('\n');

  return { html, text };
};

/** Mensagem simples: saudação, parágrafos e um link opcional. Lança se o envio falhar. */
async function enviarSimples(
  { to, nome, titulo, subject, paragrafos, oQue, botao }: {
    to: string; nome: string; titulo: string; subject: string; paragrafos: string[]; oQue: string; botao?: { texto: string; link: string };
  },
): Promise<EmailDeliveryResult> {
  const primeiro = nome.trim().split(/\s+/)[0] || nome;
  const html = `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #111827; max-width: 560px; margin: 0 auto; padding: 24px;">
      <h2 style="margin: 0 0 16px; color: #111827;">${escaparHtml(titulo)}</h2>
      <p style="margin: 0 0 12px;">Olá, ${escaparHtml(primeiro)}.</p>
      ${paragrafos.map((p) => `<p style="margin: 0 0 12px;">${escaparHtml(p)}</p>`).join('\n      ')}
      ${botao ? `<p style="margin: 20px 0 0;"><strong><a href="${escaparHtml(botao.link)}">${escaparHtml(botao.texto)}</a></strong></p>` : ''}
    </div>
  `;
  const text = [`Olá, ${primeiro}.`, '', ...paragrafos, ...(botao ? ['', `${botao.texto}: ${botao.link}`] : [])].join('\n');

  if (resendConfigurado()) {
    await enviarPeloResend({ to, subject, html, text });
    return { delivered: true, mode: 'smtp' };
  }
  const config = getSmtpConfig();
  const mailTransport = config.isConfigured ? getTransporter() : null;
  if (!mailTransport) {
    logger.warn({ email: maskEmail(to) }, `E-mail não configurado: ${oQue} não enviada`);
    return { delivered: false, mode: 'log' };
  }
  await mailTransport.sendMail({ from: config.from, to, subject, html, text });
  return { delivered: true, mode: 'smtp' };
}

export const emailService = {
  buildVerificationUrl,
  getFrontendBaseUrl,

  async sendAccountVerificationEmail({ to, token, businessName, ownerName }: SendVerificationEmailParams): Promise<EmailDeliveryResult> {
    const verificationUrl = buildVerificationUrl({ token, email: to });
    const config = getSmtpConfig();

    if (resendConfigurado()) {
      const { html, text } = buildEmailTemplate({ verificationUrl, businessName, ownerName });
      try {
        await enviarPeloResend({ to, subject: 'Confirme seu e-mail no EasyAgenda+', html, text });
        return { delivered: true, mode: 'smtp' };
      } catch (error) {
        logger.error({ err: error, email: maskEmail(to) }, 'Falha ao enviar e-mail de verificação via Resend');
        throw new AppError('Não foi possível enviar o e-mail de verificação no momento.', 502, 'EMAIL_DELIVERY_FAILED');
      }
    }

    if (!config.isConfigured) {
      if (process.env.NODE_ENV === 'production') {
        throw new AppError(
          'Configuração SMTP incompleta. Verifique as variáveis SMTP_*.',
          503,
          'SMTP_NOT_CONFIGURED'
        );
      }

      logger.warn(
        { email: to },
        'SMTP não configurado em ambiente não produtivo. Link de verificação será apenas logado.'
      );
      logger.info({ email: maskEmail(to), verificationUrl }, 'Link de verificação gerado (modo desenvolvimento)');

      return {
        delivered: false,
        mode: 'log',
      };
    }

    const mailTransport = getTransporter();

    if (!mailTransport) {
      throw new AppError(
        'Transporte SMTP indisponível para envio de e-mail.',
        503,
        'SMTP_UNAVAILABLE'
      );
    }

    const { html, text } = buildEmailTemplate({ verificationUrl, businessName, ownerName });

    try {
      await mailTransport.sendMail({
        from: config.from,
        to,
        subject: 'Confirme seu e-mail no EasyAgenda+',
        html,
        text,
      });

      return {
        delivered: true,
        mode: 'smtp',
      };
    } catch (error) {
      logger.error({ err: error, email: maskEmail(to) }, 'Falha ao enviar e-mail de verificação via SMTP');
      throw new AppError(
        'Não foi possível enviar o e-mail de verificação no momento.',
        502,
        'EMAIL_DELIVERY_FAILED'
      );
    }
  },

  buildRedefinirSenhaUrl(codigo: string): string {
    const url = new URL('/auth/redefinir-senha', getFrontendBaseUrl());
    url.searchParams.set('codigo', codigo);
    return url.toString();
  },

  /**
   * Link para criar uma senha nova (vale 1 h). Lança se não conseguir entregar; quem chama
   * decide o que fazer, sem contar a quem pediu se o e-mail existe.
   */
  async sendRedefinirSenha({ to, codigo }: { to: string; codigo: string }): Promise<EmailDeliveryResult> {
    const url = emailService.buildRedefinirSenhaUrl(codigo);
    const subject = 'Crie uma nova senha no EasyAgenda+';
    const html = `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #111827; max-width: 560px; margin: 0 auto; padding: 24px;">
      <h2 style="margin: 0 0 16px; color: #111827;">Crie uma nova senha</h2>
      <p style="margin: 0 0 20px;">Recebemos um pedido para trocar a senha da sua conta no EasyAgenda+. Para criar a nova senha, use o botão abaixo:</p>
      <p style="margin: 0 0 24px;">
        <a href="${url}" style="display: inline-block; background: #f97316; color: #111827; font-weight: 700; text-decoration: none; padding: 12px 20px; border-radius: 10px;">
          Criar nova senha
        </a>
      </p>
      <p style="margin: 0 0 12px; color: #4b5563;">Se o botão não funcionar, copie e cole este link no navegador:</p>
      <p style="margin: 0 0 20px; word-break: break-all;"><a href="${url}">${url}</a></p>
      <p style="margin: 0; color: #6b7280; font-size: 13px;">O link vale por 1 hora e só pode ser usado uma vez. Se você não pediu a troca, ignore esta mensagem: sua senha continua a mesma.</p>
    </div>
  `;
    const text = [
      'Crie uma nova senha no EasyAgenda+', '',
      'Recebemos um pedido para trocar a senha da sua conta. Para criar a nova senha, abra o link abaixo:', url, '',
      'O link vale por 1 hora e só pode ser usado uma vez. Se você não pediu a troca, ignore esta mensagem.',
    ].join('\n');

    if (resendConfigurado()) {
      await enviarPeloResend({ to, subject, html, text });
      return { delivered: true, mode: 'smtp' };
    }
    const config = getSmtpConfig();
    const mailTransport = config.isConfigured ? getTransporter() : null;
    if (!mailTransport) {
      if (process.env.NODE_ENV === 'production') {
        throw new AppError('Envio de e-mail não configurado.', 503, 'SMTP_NOT_CONFIGURED');
      }
      logger.info({ email: maskEmail(to), url }, 'Link de nova senha gerado (modo desenvolvimento)');
      return { delivered: false, mode: 'log' };
    }
    await mailTransport.sendMail({ from: config.from, to, subject, html, text });
    return { delivered: true, mode: 'smtp' };
  },

  /** Aprovação no programa de embaixadores, com o link e o código. Lança se o envio falhar. */
  async sendAprovacaoEmbaixador({ to, nome, link, codigo }: { to: string; nome: string; link: string; codigo: string }): Promise<EmailDeliveryResult> {
    const primeiro = nome.trim().split(/\s+/)[0] || nome;
    const subject = 'Você foi aprovado no programa de embaixadores do EasyAgenda+';
    const paragrafos = [
      'Sua candidatura ao programa de embaixadores foi aprovada. Divulgue o seu link: quem se cadastrar em até 60 dias depois do clique conta como indicação sua.',
      `Quem preferir pode digitar o código "${codigo}" no campo "Código de indicação" do cadastro.`,
      `Quem entra por você ganha ${DESCONTO_INDICACAO_PERCENTUAL}% de desconto na primeira mensalidade dos planos Solo e Equipe.`,
      `${REGRA_GRATUIDADE} Indicar o próprio negócio não conta.`,
      ONDE_ACOMPANHAR,
    ];
    const html = `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #111827; max-width: 560px; margin: 0 auto; padding: 24px;">
      <h2 style="margin: 0 0 16px; color: #111827;">Boas-vindas ao programa de embaixadores</h2>
      <p style="margin: 0 0 12px;">Olá, ${escaparHtml(primeiro)}.</p>
      <p style="margin: 0 0 12px;">${escaparHtml(paragrafos[0])}</p>
      <p style="margin: 0 0 20px; word-break: break-all;"><strong><a href="${escaparHtml(link)}">${escaparHtml(link)}</a></strong></p>
      ${paragrafos.slice(1).map((p) => `<p style="margin: 0 0 12px;">${escaparHtml(p)}</p>`).join('\n      ')}
    </div>
  `;
    const text = [`Olá, ${primeiro}.`, '', paragrafos[0], link, '', ...paragrafos.slice(1)].join('\n');

    if (resendConfigurado()) {
      await enviarPeloResend({ to, subject, html, text });
      return { delivered: true, mode: 'smtp' };
    }
    const config = getSmtpConfig();
    const mailTransport = config.isConfigured ? getTransporter() : null;
    if (!mailTransport) {
      logger.warn({ email: maskEmail(to) }, 'E-mail não configurado: aprovação do embaixador não enviada');
      return { delivered: false, mode: 'log' };
    }
    await mailTransport.sendMail({ from: config.from, to, subject, html, text });
    return { delivered: true, mode: 'smtp' };
  },

  /** Recusa no programa de embaixadores, com o motivo. Lança se o envio falhar. */
  sendRecusaEmbaixador({ to, nome, motivo }: { to: string; nome: string; motivo: string }): Promise<EmailDeliveryResult> {
    return enviarSimples({
      titulo: 'Programa de embaixadores',
      to,
      nome,
      subject: 'Sua candidatura ao programa de embaixadores do EasyAgenda+',
      oQue: 'recusa do embaixador',
      paragrafos: [
        'Obrigado pelo interesse no programa de embaixadores. Desta vez não conseguimos aprovar sua candidatura.',
        `Motivo: ${motivo}`,
        'Você pode se candidatar de novo quando quiser.',
      ],
    });
  },

  /** Chegou aos indicados ativos (ou voltou a tê-los). Lança se o envio falhar. */
  sendGratuidadeAtiva({ to, nome }: { to: string; nome: string }): Promise<EmailDeliveryResult> {
    return enviarSimples({
      titulo: 'Programa de embaixadores',
      to,
      nome,
      subject: 'Seu EasyAgenda+ está grátis',
      oQue: 'gratuidade do embaixador',
      paragrafos: [
        `Você tem ${INDICADOS_ATIVOS} indicados ativos. Seu plano de cortesia fica grátis enquanto eles continuarem com a assinatura em dia.`,
        `Se faltar algum, avisamos por aqui e você tem ${DIAS_TOLERANCIA} dias para repor.`,
        'Acompanhe em "Embaixador", no menu do seu painel.',
      ],
    });
  },

  /** Faltam indicados ativos. Lança se o envio falhar. */
  sendGratuidadeRepor({ to, nome, ativos, ate }: { to: string; nome: string; ativos: number; ate: Date }): Promise<EmailDeliveryResult> {
    const data = dataBr(ate);
    return enviarSimples({
      titulo: 'Programa de embaixadores',
      to,
      nome,
      subject: `Reponha seus indicados até ${data} para continuar grátis`,
      oQue: 'falta de indicados do embaixador',
      paragrafos: [
        `Hoje você tem ${ativos} de ${INDICADOS_ATIVOS} indicados ativos. Um indicado deixa de contar quando cancela ou atrasa a mensalidade.`,
        `Seu plano continua grátis até ${data}. Se até lá você voltar a ter ${INDICADOS_ATIVOS}, nada muda.`,
        'Seu link e seu material de divulgação estão em "Embaixador", no menu do seu painel.',
      ],
    });
  },

  /** A gratuidade acabou. Lança se o envio falhar. */
  sendGratuidadeTerminou(
    { to, nome, cobrancaVolta, podeVoltar }: { to: string; nome: string; cobrancaVolta: boolean; podeVoltar: boolean },
  ): Promise<EmailDeliveryResult> {
    return enviarSimples({
      titulo: 'Programa de embaixadores',
      to,
      nome,
      subject: 'Sua gratuidade no EasyAgenda+ terminou',
      oQue: 'fim da gratuidade do embaixador',
      paragrafos: [
        'O período grátis do seu plano terminou.',
        cobrancaVolta
          ? 'A cobrança no cartão cadastrado volta nos próximos dias.'
          : 'Para continuar usando o sistema, veja a situação do seu plano em "Planos", no painel.',
        ...(podeVoltar ? [`Quando você tiver ${INDICADOS_ATIVOS} indicados ativos de novo, a gratuidade volta.`] : []),
      ],
    });
  },

  /** Fim do plano anual chegando (30 e 7 dias antes). `valor` nulo = Salão sem valor combinado. Lança se o envio falhar. */
  sendRenovacaoAnual(
    { to, nome, plano, fim, dias, valor, link }: { to: string; nome: string; plano: string; fim: Date; dias: number; valor: number | null; link: string },
  ): Promise<EmailDeliveryResult> {
    const data = dataBr(fim);
    const preco = valor === null ? null : valor.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return enviarSimples({
      to,
      nome,
      titulo: 'Seu plano anual',
      subject: dias <= 7 ? `Última semana do seu plano anual: vai até ${data}` : `Seu plano anual do EasyAgenda+ vai até ${data}`,
      oQue: 'renovação do plano anual',
      paragrafos: [
        `Seu plano ${plano} anual vai até ${data} e não renova sozinho. ${preco === null
          ? 'Para continuar, fale com a gente e combine o valor do próximo ano.'
          : `Para continuar, renove por R$ ${preco}, no Pix ou em até 12x no cartão.`}`,
        'Os 12 meses novos começam no fim do plano atual: renovar antes não faz você perder nenhum dia.',
      ],
      botao: { texto: 'Ver meu plano', link },
    });
  },

  /** Backup do banco que falhou, para quem cuida do servidor. Lança se não conseguir entregar. */
  async sendAlertaBackup({ to, dia, falhas }: { to: string; dia: string; falhas: string[] }): Promise<EmailDeliveryResult> {
    const subject = `Backup do EasyAgenda+ falhou em ${dia.split('-').reverse().join('/')}`;
    const paragrafos = [
      'A cópia diária do banco não foi enviada ao Backblaze:',
      ...falhas,
      'O sistema tenta de novo a cada hora. Confira no bucket se a cópia do dia chegou; se não, veja os logs do backend e faça uma cópia manual no EasyPanel.',
    ];
    const html = paragrafos.map((p) => `<p>${escaparHtml(p)}</p>`).join('\n');
    const text = paragrafos.join('\n\n');

    if (resendConfigurado()) {
      await enviarPeloResend({ to, subject, html, text });
      return { delivered: true, mode: 'smtp' };
    }
    const config = getSmtpConfig();
    const mailTransport = config.isConfigured ? getTransporter() : null;
    if (!mailTransport) throw new AppError('Envio de e-mail não configurado.', 503, 'SMTP_NOT_CONFIGURED');
    await mailTransport.sendMail({ from: config.from, to, subject, html, text });
    return { delivered: true, mode: 'smtp' };
  },

  /**
   * Convite da profissional para o app. Nunca lança: a dona também recebe o link para copiar,
   * então um SMTP fora do ar não impede o convite.
   */
  async sendConviteProfissional({ to, url, negocio, nome }: { to: string; url: string; negocio: string; nome: string }): Promise<EmailDeliveryResult> {
    const config = getSmtpConfig();
    const viaResend = resendConfigurado();
    const mailTransport = viaResend || !config.isConfigured ? null : getTransporter();
    if (!viaResend && !mailTransport) {
      logger.warn({ email: maskEmail(to) }, 'SMTP não configurado: convite da profissional não enviado por e-mail');
      return { delivered: false, mode: 'log' };
    }
    const primeiro = escaparHtml(nome.split(' ')[0] || nome);
    const salao = escaparHtml(negocio);
    const html = `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #111827; max-width: 560px; margin: 0 auto; padding: 24px;">
      <h2 style="margin: 0 0 16px; color: #111827;">${salao} te convidou para o EasyAgenda+</h2>
      <p style="margin: 0 0 12px;">Olá, ${primeiro}.</p>
      <p style="margin: 0 0 20px;">Com o app você vê sua agenda do dia, a ficha das clientes e seus números, direto no celular. Crie sua senha no botão abaixo:</p>
      <p style="margin: 0 0 24px;">
        <a href="${url}" style="display: inline-block; background: #f97316; color: #111827; font-weight: 700; text-decoration: none; padding: 12px 20px; border-radius: 10px;">
          Criar minha senha
        </a>
      </p>
      <p style="margin: 0 0 12px; color: #4b5563;">Se o botão não funcionar, copie e cole este link no navegador:</p>
      <p style="margin: 0 0 20px; word-break: break-all;"><a href="${url}">${url}</a></p>
      <p style="margin: 0; color: #6b7280; font-size: 13px;">O link vale por 7 dias. Se você não trabalha em ${salao}, pode ignorar esta mensagem.</p>
    </div>
  `;
    const text = [
      `${negocio} te convidou para o EasyAgenda+`, '', `Olá, ${nome.split(' ')[0] || nome}.`, '',
      'Crie sua senha no link abaixo para usar o app da profissional:', url, '', 'O link vale por 7 dias.',
    ].join('\n');
    const subject = `${negocio} te convidou para o EasyAgenda+`;
    try {
      if (viaResend) await enviarPeloResend({ to, subject, html, text });
      else await mailTransport!.sendMail({ from: config.from, to, subject, html, text });
      return { delivered: true, mode: 'smtp' };
    } catch (error) {
      logger.error({ err: error, email: maskEmail(to) }, 'Falha ao enviar o convite da profissional');
      return { delivered: false, mode: 'smtp' };
    }
  },
};
