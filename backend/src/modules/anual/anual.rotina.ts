import { anualRepository } from './anual.repository.js';
import { limparMensal } from './anual.webhook.js';

export const anualRotina = {
  /** Termina o que o Asaas não deixou concluir na hora do pagamento. Devolve quantos ficaram prontos. */
  async limparPendentes(): Promise<number> {
    let prontos = 0;
    for (const c of await anualRepository.comLimpezaPendente()) {
      if (await limparMensal(c)) prontos += 1;
    }
    return prontos;
  },
};
