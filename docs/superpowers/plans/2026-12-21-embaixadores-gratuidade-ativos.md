# Embaixadores: grátis com 3 indicados ativos — plano

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Tarefa a tarefa, com teste que falha antes.

**Goal:** a cortesia do embaixador se mantém sozinha enquanto ele tiver 3 indicados com a assinatura em dia, com 30 dias para repor.

**Architecture:** uma regra pura decide o que fazer com cada embaixador; uma rotina diária aplica a decisão (Asaas antes do banco) logo antes do vencimento de cortesias que já existe. `cortesias.fim` continua sendo a única data que libera o acesso.

**Tech Stack:** Express + Prisma (SQL cru) + vitest; Next.js App Router + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-21-embaixadores-gratuidade-ativos-design.md`

## Global Constraints
- `INDICADOS_ATIVOS = 3`, `DIAS_TOLERANCIA = 30`, `DIAS_ANTES_DO_AVISO = 3`, `DIAS_ATE_COBRAR = 2`, em `embaixadores.constantes.ts`. A API manda a meta; as telas não a fixam (exceto a página pública, que já espelha as constantes).
- `fim` nunca fica antes de `garantida_ate`.
- Asaas antes do banco. Falha em um embaixador vai para o log e não para os outros.
- Não tocar: `fim` nulo, cortesia sem embaixador, embaixador que não está `aprovado`.
- Embaixador só vê totais, nunca nome, data ou id de indicado.
- Datas no fuso de São Paulo. pt-BR, todo o setor de beleza, nome "EasyAgenda+".
- Nunca rodar Prisma com o `backend/.env`: `DATABASE_URL` e `DIRECT_URL` sempre trocados por um Postgres descartável.
- Envio por PR. Migração em produção só com autorização, com backup conferido, **antes** do merge.

## Review Focus
- Indicado que paga o Pix um dia depois do vencimento: a tolerância abre e fecha sem e-mail.
- Asaas fora do ar por alguns dias: ninguém perde a gratuidade nem é cobrado.
- Repor no último dia: a rotina do dia seguinte mantém a gratuidade e nenhuma cobrança saiu.
- Admin encerra a cortesia de quem tem 3 ativos: a rotina não a recria.
- Duas rotinas ao mesmo tempo, ou o admin renovando durante a rotina: a segunda gravação não muda nada.

---

### Task 1: migração
**Files:** criar `backend/prisma/migrations/20261221120000_embaixadores_gratuidade/migration.sql`; alterar `schema.prisma` (`Cortesia`); teste `gratuidadeMigracao.test.ts`.

**Produces:** em `cortesias`: `garantida_ate`, `conquistada_em`, `tolerancia_desde`, `tolerancia_avisada_em`, `conquista_avisada_em`, `termino_avisado_em`, todas `TIMESTAMPTZ(6)` e nulas.
- [ ] Teste: o SQL só tem `ADD COLUMN` nulas e um `UPDATE cortesias SET garantida_ate = fim`; nenhum `DROP`.
- [ ] Falhar; escrever; aplicar todas as migrações em um Postgres descartável; `prisma migrate diff` sem diferença; passar; commit.

### Task 2: indicado ativo
**Files:** `indicacoes.rules.ts`, `indicacoes.repository.ts` (`indicadosDe`), `indicacoes.types.ts`; testes `indicacoesRules.test.ts`, `indicacoesRelatorio.test.ts`.

**Produces:**
```ts
interface ContaIndicada { situacao: SituacaoIndicacao; primeiroPagamentoEm: Date | null; negocioAtivo: boolean;
  emCortesia: boolean; status: string; inadimplenteDesde: Date | null; fimDoPeriodo: Date | null }
function indicadoAtivo(c: ContaIndicada, agora: Date): boolean
```
Usa `calcularEstadoConta` (tipo `ativa`) com o status normalizado; nenhuma regra de atraso é repetida. O SQL segue os nomes de coluna de `painel.repository.ts`.
- [ ] Testes, conta: em dia; pagou durante o teste; cancelou com mês pago; `pending` com período valendo.
- [ ] Testes, não conta: teste sem pagar; atraso; cancelada; única mensalidade estornada; bloqueada pelo admin; em cortesia; autoindicação.
- [ ] Falhar, implementar, passar, commit.

### Task 3: decisão
**Files:** criar `backend/src/modules/cortesias/gratuidade.rules.ts`; teste `gratuidadeRules.test.ts`.

**Produces:**
```ts
interface CortesiaAuto { fim: Date; garantidaAte: Date | null; conquistadaEm: Date | null; toleranciaDesde: Date | null }
type Decisao =
  | { tipo: 'nada' }
  | { tipo: 'manter'; fim: Date; conquistouAgora: boolean }   // zera a tolerância
  | { tipo: 'tolerar'; fim: Date }
function decidirGratuidade(c: CortesiaAuto, ativos: number, agora: Date): Decisao
function podeReativar(e: { ativos: number; ultimaSituacao: string | null; planoCortesia: string | null;
  planoAtual: string; assinaturaValendo: boolean; negocioAtivo: boolean }): 'sim' | 'admin' | 'nao'
```
- `manter`: enquanto `fim` estiver a menos de 30 dias, soma 1 mês com `fimDaCortesia`. Se nada muda (conquistada, sem tolerância, `fim` longe), devolve `nada`.
- `tolerar`: só com `conquistadaEm` e sem tolerância aberta; `fim = max(garantidaAte, agora + 30 dias)`.
- [ ] Testes `decidirGratuidade`: 3 ativos pela primeira vez; 5 ativos; `fim` a 29 e a 31 dias; queda em 10/07 dá 09/08; queda com prazo concedido maior mantém o prazo; segunda rodada na tolerância → `nada`; repôs → `manter` sem `conquistouAgora`; 2 ativos sem conquista → `nada`; `fim` de ontem com 3 ativos → `manter`.
- [ ] Testes `podeReativar`: `vencida` com 3 → `sim`; `encerrada` → `admin`; plano atual maior e valendo (ordem de `PLAN_ORDER`) → `admin`; sem cortesia anterior → `admin`; 2 ativos ou negócio bloqueado → `nao`.
- [ ] Falhar, implementar, passar, commit.

### Task 4: rotina diária
**Files:** criar `gratuidade.repository.ts` e `gratuidade.service.ts` em `modules/cortesias`; alterar `cortesias.repository.ts` (`conceder` e `renovar` gravam `garantida_ate = fim`; `renovar` conserva `conquistada_em`), `cortesias.service.ts` (`conceder` aceita admin nulo e `conquistada`), `cronService.ts`; testes `gratuidadeService.test.ts`, `cortesiasService.test.ts`, `cortesiasRotinas.test.ts`.

**Produces:** `gratuidadeService.rodar(agora?: Date): Promise<{ mantidas: number; toleradas: number; reativadas: number; falhas: number }>`
- Ordem no cron das 3h10: `gratuidadeService.rodar()` e depois `cortesiasService.vencerExpiradas()`, na mesma tarefa, com `noOverlap`. Se `rodar` lançar, o vencimento **não** roda naquele dia.
- Se um embaixador falhar, a cortesia dele fica fora do vencimento do dia: `vencerExpiradas(agora, ignorar: Set<string>)`.
- Cobrança: `moverCobrancaRecorrente(businessId, fim + DIAS_ATE_COBRAR)`, só quando `fim` muda e `assinatura_cancelada` é falso; o retorno vira `cobranca_adiada`.
- Gravação: `UPDATE ... WHERE id AND situacao = 'ativa' AND fim = <fim lido>`.
- Cada mudança chama `estadoContaService.invalidar` e audita `GRATUIDADE_CONQUISTADA`, `GRATUIDADE_TOLERANCIA`, `GRATUIDADE_MANTIDA` ou `GRATUIDADE_REATIVADA`, com ator nulo.
- [ ] Testes: cada decisão grava e move a cobrança certa; erro do Asaas não grava, conta em `falhas`, segue para o próximo e não vence; embaixador pausado e `fim` nulo não são lidos; reativação usa o plano da última cortesia; corrida (0 linhas) não audita; ordem no cron.
- [ ] Teste com Postgres descartável: conquistar → perder um → repor → perder → vencer → voltar, conferindo `businesses.plan`, `subscription_status` e `cortesia_id` a cada passo.
- [ ] Falhar, implementar, passar, commit.

### Task 5: e-mails
**Files:** `emailService.ts`, `gratuidade.service.ts`, `embaixadores.rules.ts`; testes `embaixadoresEmail.test.ts`, `gratuidadeService.test.ts`, `embaixadoresRules.test.ts`.

**Produces:** `sendGratuidadeAtiva({ to, nome })`, `sendGratuidadeRepor({ to, nome, ativos, ate })`, `sendGratuidadeTerminou({ to, nome, cobrancaVolta })`, no molde de `sendAprovacaoEmbaixador`.
- Os avisos são enviados ao fim da rotina, a partir das colunas `*_avisada_em`/`termino_avisado_em` nulas, e só gravam a data se `delivered`.
- Término: só para cortesia `vencida` com `conquistada_em`, encerrada há até 7 dias.
- [ ] Testes: repor não sai no 2º dia, sai no 3º, uma vez só; tolerância nova avisa de novo; falha tenta no dia seguinte; nenhum e-mail cita indicado; aprovação (e-mail e WhatsApp) traz a regra nova e não fala em "a cada período".
- [ ] Falhar, implementar, passar, commit.

### Task 6: API
**Files:** `indicacoes.{rules,service,types}.ts`, `embaixadores.{service,types,constantes}.ts`, `conta/estadoConta.{rules,service}.ts`, `conta.controller.ts`, `API_DOCS.md`; testes correspondentes.

**Produces:** `progresso` e `pagantesParaRenovar` saem; entram:
```ts
interface Gratuidade { situacao: 'inicial' | 'automatica' | 'repor' | 'sem_prazo' | 'terminou'; fim: string | null }
// PainelEmbaixador e EmbaixadorAdmin: ativos: number; meta: number; gratuidade: Gratuidade | null
// EmbaixadorAdmin: precisaConceder: boolean     Indicado: ativo: boolean
// estado da conta, em cortesia: gratuidade: 'automatica' | 'repor' | null
```
- `fim` vai nulo em `automatica`: a data que avança é interna.
- `PAGANTES_PARA_RENOVAR` e `progressoDoPeriodo` são removidos, sem sobra em `git grep`.
- [ ] Testes: uma situação por caso; chaves do painel do embaixador são exatamente as da interface; pausado continua sem link e código; `mensagemEmCortesia` não mostra a data interna.
- [ ] Falhar, implementar, passar, commit.

### Task 7: telas
**Files:** `types/embaixadores.ts`, `types/admin.ts`, `lib/conta.ts`, `ProgressoCortesia.tsx`, `PainelEmbaixador.tsx`, `CardEmbaixador.tsx`, `FaixaCortesia.tsx`, `AppShell.tsx`, `dashboard/planos/page.tsx`, `IndicacoesEmbaixador.tsx`, `CortesiaNegocio.tsx`, `AcoesSuperAdmin.tsx` (prazo inicial 3 meses), `admin/embaixadores/page.tsx`; testes ao lado.

| Situação | Texto para o embaixador |
|---|---|
| inicial | "2 de 3 ativos. Cortesia até DD/MM/AAAA. Com 3 ativos, ela continua sem prazo." |
| automatica | "Grátis enquanto você tiver 3 indicados ativos." |
| repor | "2 de 3 ativos. Reponha até DD/MM/AAAA para continuar grátis." |
| terminou | "Com 3 indicados ativos, a gratuidade volta." |
| sem_prazo | "Cortesia sem prazo." |

- [ ] Testes: cada situação; barra nunca passa de 100%; faixa some em `automatica` e aparece em `repor`; admin mostra ativo/inativo por indicado e "3 ativos: conceder cortesia"; "Pode renovar" não existe mais.
- [ ] Falhar, implementar, passar; conferir no navegador em tela de celular e de computador; commit.

### Task 8: textos públicos
**Files:** `app/embaixadores/page.tsx`, `app/privacidade/page.tsx` e testes.
- Benefício e passo 4: "Com 3 indicados ativos, você não paga a mensalidade do seu plano de cortesia."
- Regras: o que é indicado ativo; 30 dias para repor; a gratuidade volta com 3; vale para o plano definido na aprovação.
- Privacidade: "apenas os totais de cadastros, de pagantes e de indicados ativos", com a data de atualização nova.
- [ ] Testes: regra nova presente; "a cada período" e "novos negócios pagantes" ausentes.
- [ ] Falhar, implementar, passar, commit.

### Task 9: conferência e publicação
- [ ] `tsc`, eslint e testes dos dois lados; revisão do diff inteiro.
- [ ] Sandbox do Asaas, com chave nova do usuário: adiar a assinatura duas vezes, **antecipar** para a tolerância, com e sem mensalidade já gerada; conferir datas e que nada foi cobrado.
- [ ] Abrir o PR, com a migração e o texto de privacidade em destaque.
- [ ] Com autorização: conferir backup, aplicar a migração na VPS e só então o merge (feito pelo usuário).
- [ ] Depois do deploy: conferir a versão em `/health` e `/api/saude`; no dia seguinte, o log da rotina e os embaixadores atuais no admin.
