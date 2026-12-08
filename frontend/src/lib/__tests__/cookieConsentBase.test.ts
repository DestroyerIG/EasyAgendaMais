import { afterEach, describe, expect, it } from 'vitest';
import { ATRIBUTO_JA_ESCOLHEU, CONSENT_KEY, CONSENT_MAX_AGE_MS, SCRIPT_JA_ESCOLHEU } from '../cookieConsentBase';
import { lerConsentimento, salvarConsentimento } from '../cookieConsent';

const rodarScript = () => {
  document.documentElement.removeAttribute(ATRIBUTO_JA_ESCOLHEU);
  new Function(SCRIPT_JA_ESCOLHEU)();
  return document.documentElement.hasAttribute(ATRIBUTO_JA_ESCOLHEU);
};

afterEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute(ATRIBUTO_JA_ESCOLHEU);
});

describe('script do <head> que esconde o pop-up de cookies', () => {
  it('não marca na primeira visita', () => {
    expect(rodarScript()).toBe(false);
  });

  it('marca quando há escolha válida (aceitou ou recusou)', () => {
    salvarConsentimento(true);
    expect(rodarScript()).toBe(true);
    salvarConsentimento(false);
    expect(rodarScript()).toBe(true);
  });

  it('segue as mesmas regras de lerConsentimento para escolha inválida', () => {
    const agora = Date.now();
    const casos = [
      'não é json',
      JSON.stringify({ versao: 99, marketing: true, em: agora }),
      JSON.stringify({ versao: 1, marketing: 'sim', em: agora }),
      JSON.stringify({ versao: 1, marketing: true, em: agora - CONSENT_MAX_AGE_MS - 1000 }),
      JSON.stringify({ versao: 1, marketing: true, em: agora + 60_000 }),
    ];
    for (const valor of casos) {
      localStorage.setItem(CONSENT_KEY, valor);
      expect(lerConsentimento()).toBeNull();
      expect(rodarScript(), valor).toBe(false);
    }
  });
});
