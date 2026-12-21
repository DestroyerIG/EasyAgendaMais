import net from 'node:net';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Envio por SMTP com o nodemailer de verdade, contra um servidor local: sem mock da biblioteca,
// uma versão nova que mude a conversa ou a montagem da mensagem quebra aqui.

let servidor: net.Server;
let comandos: string[];
let mensagem: string;
let recusarDestinatario: boolean;
let recusarLogin: boolean;

beforeEach(async () => {
  comandos = [];
  mensagem = '';
  recusarDestinatario = false;
  recusarLogin = false;

  servidor = net.createServer((conexao) => {
    let resto = '';
    let recebendoMensagem = false;
    const responder = (linha: string) => conexao.write(`${linha}\r\n`);

    conexao.on('error', () => {});
    conexao.on('data', (pedaco) => {
      resto += pedaco.toString('utf8');
      let fim = resto.indexOf('\r\n');
      while (fim >= 0) {
        const linha = resto.slice(0, fim);
        resto = resto.slice(fim + 2);
        fim = resto.indexOf('\r\n');

        if (recebendoMensagem) {
          if (linha === '.') {
            recebendoMensagem = false;
            responder('250 aceita');
          } else {
            mensagem += `${linha}\n`;
          }
          continue;
        }

        comandos.push(linha);
        const comando = linha.toUpperCase();
        if (comando.startsWith('EHLO')) conexao.write('250-local\r\n250 AUTH PLAIN\r\n');
        else if (comando.startsWith('AUTH')) responder(recusarLogin ? '535 login recusado' : '235 ok');
        else if (comando.startsWith('RCPT') && recusarDestinatario) responder('550 caixa inexistente');
        else if (comando === 'DATA') {
          recebendoMensagem = true;
          responder('354 pode mandar');
        } else if (comando === 'QUIT') {
          responder('221 tchau');
          conexao.end();
        } else responder('250 ok');
      }
    });
    responder('220 local ESMTP');
  });
  await new Promise<void>((pronto) => servidor.listen(0, '127.0.0.1', pronto));

  vi.resetModules(); // o serviço guarda o transporte entre envios
  vi.stubEnv('RESEND_API_KEY', '');
  vi.stubEnv('SMTP_HOST', '127.0.0.1');
  vi.stubEnv('SMTP_PORT', String((servidor.address() as AddressInfo).port));
  vi.stubEnv('SMTP_USER', 'usuario');
  vi.stubEnv('SMTP_PASS', 'senha-de-teste');
  vi.stubEnv('SMTP_FROM', 'EasyAgenda+ <no-reply@site.test>');
  vi.stubEnv('FRONTEND_URL', 'https://site.test');
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await new Promise((pronto) => servidor.close(pronto));
});

const enviar = async () => {
  const { emailService } = await import('../services/emailService.js');
  return emailService.sendAccountVerificationEmail({
    to: 'maria@cliente.test',
    token: 'codigo-123',
    businessName: 'Salão da Conceição',
    ownerName: 'Conceição',
  });
};

/** Partes text/plain e text/html da mensagem, já decodificadas. */
const partes = (): Record<string, string> => {
  const separador = /boundary="?([^"\n;]+)/.exec(mensagem)?.[1];
  if (!separador) throw new Error('mensagem sem partes');
  const achadas: Record<string, string> = {};
  for (const parte of mensagem.split(`--${separador}`).slice(1)) {
    const corte = parte.indexOf('\n\n');
    if (corte < 0) continue;
    const cabecalho = parte.slice(0, corte).toLowerCase();
    const corpo = parte.slice(corte + 2);
    const tipo = /content-type: ([^;\n]+)/.exec(cabecalho)?.[1] ?? '';
    if (cabecalho.includes('base64')) achadas[tipo] = Buffer.from(corpo, 'base64').toString('utf8');
    else if (cabecalho.includes('quoted-printable')) {
      const bytes = corpo.replace(/=\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
      achadas[tipo] = Buffer.from(bytes, 'latin1').toString('utf8');
    } else achadas[tipo] = corpo;
  }
  return achadas;
};

describe('envio de e-mail por SMTP', () => {
  it('entrega com login, remetente, destinatário, acentos e link corretos', async () => {
    await expect(enviar()).resolves.toEqual({ delivered: true, mode: 'smtp' });

    const login = comandos.find((c) => c.startsWith('AUTH PLAIN '))?.slice('AUTH PLAIN '.length) ?? '';
    expect(Buffer.from(login, 'base64').toString('utf8')).toBe('\0usuario\0senha-de-teste');
    expect(comandos.some((c) => c.startsWith('MAIL FROM:<no-reply@site.test>'))).toBe(true);
    expect(comandos.filter((c) => c.startsWith('RCPT TO:'))).toEqual(['RCPT TO:<maria@cliente.test>']);

    expect(mensagem).toMatch(/^From: "?EasyAgenda\+"? <no-reply@site\.test>$/m);
    expect(mensagem).toMatch(/^To: maria@cliente\.test$/m);
    expect(mensagem).toMatch(/^Subject: Confirme seu e-mail no EasyAgenda\+$/m);

    const link = 'https://site.test/verificar-email?token=codigo-123&email=maria%40cliente.test';
    const { 'text/plain': texto, 'text/html': html } = partes();
    expect(texto).toContain('Olá, Conceição.');
    expect(texto).toContain(link);
    expect(html).toContain('Salão da Conceição');
    expect(html).toContain(`href="${link}"`);
  });

  it('destinatário recusado pelo servidor vira erro de entrega', async () => {
    recusarDestinatario = true;
    await expect(enviar()).rejects.toMatchObject({ statusCode: 502, code: 'EMAIL_DELIVERY_FAILED' });
    expect(mensagem).toBe('');
  });

  it('login recusado pelo servidor vira erro de entrega', async () => {
    recusarLogin = true;
    await expect(enviar()).rejects.toMatchObject({ statusCode: 502, code: 'EMAIL_DELIVERY_FAILED' });
    expect(comandos.some((c) => c.startsWith('MAIL FROM'))).toBe(false);
  });
});
