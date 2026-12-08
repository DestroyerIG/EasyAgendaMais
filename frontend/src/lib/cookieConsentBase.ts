/**
 * Partes do consentimento de cookies que o servidor também usa (sem 'use client').
 * O resto (ler, salvar, hook) fica em cookieConsent.ts.
 */

export const CONSENT_KEY = 'cookie_consent';
export const CONSENT_VERSION = 1;
export const CONSENT_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;

/** Atributo que o script abaixo põe no <html> quando o visitante já escolheu. */
export const ATRIBUTO_JA_ESCOLHEU = 'data-cookie-consent';

/**
 * Script do <head>, roda antes da primeira pintura. O pop-up de cookies já vem no HTML do
 * servidor, para aparecer junto com a página (antes ele dependia do JavaScript e virava o
 * LCP no celular). Quem já escolheu não pode vê-lo piscar: este script marca o <html> e o CSS
 * esconde o pop-up até o React desmontá-lo. Mesmas regras de lerConsentimento().
 */
export const SCRIPT_JA_ESCOLHEU = `try{var d=JSON.parse(localStorage.getItem(${JSON.stringify(CONSENT_KEY)})),a=Date.now();if(d&&d.versao===${CONSENT_VERSION}&&typeof d.marketing==='boolean'&&typeof d.em==='number'&&d.em<=a&&a-d.em<=${CONSENT_MAX_AGE_MS})document.documentElement.setAttribute(${JSON.stringify(ATRIBUTO_JA_ESCOLHEU)},'')}catch(e){}`;
