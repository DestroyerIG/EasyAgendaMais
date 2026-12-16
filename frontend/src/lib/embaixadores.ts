import api from '@/lib/api';
import type { DadosCandidatura, MinhaCandidatura, PainelEmbaixador } from '@/types/embaixadores';

// Programa de embaixadores. Espelha backend/src/modules/embaixadores.
export const embaixadoresApi = {
  candidatar: async (dados: DadosCandidatura) => { await api.post('/embaixadores/candidaturas', dados); },
  candidatarComoDono: async (dados: DadosCandidatura) => { await api.post('/embaixadores/minha-candidatura', dados); },
  apelidoDisponivel: async (apelido: string) =>
    (await api.get<{ apelido: string; disponivel: boolean }>(`/embaixadores/apelido/${encodeURIComponent(apelido)}`)).data,
  minha: async () => (await api.get<MinhaCandidatura | null>('/embaixadores/minha')).data,
  painel: async () => (await api.get<PainelEmbaixador | null>('/embaixadores/painel')).data,
};
