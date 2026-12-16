# Painel do embaixador (etapa 4) — plano

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Execução direta nesta sessão, tarefa a tarefa, teste que falha antes.

**Goal:** página "Embaixador" no painel da dona, com link, progresso da cortesia, totais e kit de divulgação.

**Architecture:** uma rota de leitura nova no módulo `embaixadores`, que reaproveita `indicacoesService.relatorio`. No site, página `/embaixador` (alias de `/dashboard/embaixador`), item de menu condicional fora de `NAV_ITEMS` e artes estáticas em `public/embaixadores/`.

**Tech Stack:** Express + Prisma (SQL cru) + vitest; Next.js App Router + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-16-embaixadores-painel-design.md`

## Global Constraints
- Sem migração. Sem lista, nome, data ou id de indicado na resposta nem na tela.
- Identidade só da sessão; papel `tenant_admin`.
- Pausado: sem link, código e material, inclusive na resposta da API.
- Percentual (30) e meta (3) vêm da API; nada de número solto nos textos do kit.
- Falha na consulta nunca derruba menu nem tela Hoje.
- Todo o setor de beleza; sem preço; poucos emojis. pt-BR.
- Ícones só do subconjunto da fonte (`iconSubset.test.ts`); pastas novas em `THEMED_PATHS`.
- Nada de push sem pedido; o envio é por PR. Artes só entram depois de aprovadas.

## Review Focus
- Duas candidaturas (recusada nova, aprovada antiga): vale a aprovada.
- Candidatura de outro negócio com o mesmo e-mail: só vale por e-mail se não estiver ligada a outro negócio.
- Cortesia com 0, 3 e mais de 3 pagantes; barra nunca passa de 100%.
- Navegador que bloqueia a área de transferência: a pessoa ainda consegue copiar.
- Consulta lenta ou com erro no menu e na página (com "Tentar de novo").

---

### Task 1: rota do painel
**Files:** `backend/src/modules/embaixadores/embaixadores.{repository,service,controller,routes,types}.ts`; testes `embaixadoresService.test.ts`, `embaixadoresRotas.test.ts`.

**Produces:** `GET /embaixadores/painel` → `PainelEmbaixador | null`
```ts
interface PainelEmbaixador {
  status: 'aprovado' | 'pausado';
  apelido: string | null; link: string | null;      // null quando pausado
  cadastros: number; pagantes: number;
  progresso: Progresso | null;
  descontoPercentual: number; pagantesParaRenovar: number;
}
```
- [ ] Testes: aprovado traz link e números do `relatorio`; pausado vem com `apelido` e `link` nulos; pendente/recusado/encerrado/sem candidatura → null; chaves da resposta são exatamente as da interface; rota responde 403 para `employee` e 401 sem sessão; `minha` e `painel` usam a mesma consulta, com aprovado/pausado antes das outras e e-mail só quando `business_id IS NULL`.
- [ ] Ver falhar; `repo.daEmpresa` passa a devolver `id`; `service.painel(businessId, email)`; ver passar; commit.

### Task 2: aviso de aprovação
**Files:** `embaixadores.rules.ts` (`textoAvisoWhatsapp`), `emailService.ts` (`sendAprovacaoEmbaixador`); testes `embaixadoresRules.test.ts` e o do e-mail.
- [ ] Testes: os dois textos citam "Embaixador" no painel e criar a conta com o mesmo e-mail da candidatura.
- [ ] Falhar, implementar, passar, commit.

### Task 3: menu e endereço
**Files:** `lib/navigation.ts` (`EMBAIXADOR_ITEM`, id `embaixador`, href `/embaixador`, ícone `campaign`, fora de `NAV_ITEMS`), `middleware.ts` (alias e matcher), `hooks/useEhEmbaixador.ts`, `Sidebar`, `MoreSheet`, `AppShell` (título), testes de navegação, shell e middleware.
**Produces:** `useEhEmbaixador(): boolean` (só consulta para `tenant_admin`; erro → false).
- [ ] Testes: aprovado e pausado veem o item nos dois menus; pendente, erro e `employee` não; `/embaixador` ativa o item e dá o título; `/embaixadores` (público) não é tratado como painel.
- [ ] Falhar, implementar, passar, commit.

### Task 4: textos do kit
**Files:** `lib/kitEmbaixador.ts` + teste.
**Produces:** `textosDoKit({ link, codigo, desconto }): { id, titulo, texto }[]` (WhatsApp, post, story); `ARTES: { arquivo, titulo, formato: 'Post' | 'Story' }[]` (6).
- [ ] Testes: cada texto contém link ou código e o percentual recebido; sem "R$"; 6 artes, 4 posts e 2 stories, e cada arquivo existe em `public`.

### Task 5: artes
**Files:** fonte em `docs/design/embaixadores-artes/artes.html`; saída em `frontend/public/embaixadores/*.png`.
- [ ] Adaptar posts 2 a 5 do Instagram com a chamada dos 30%; criar 2 stories 1080×1920 com espaço para a figurinha. Conferir cada imagem. **Mostrar ao dono e esperar a aprovação antes do PR.**

### Task 6: página
**Files:** `types/embaixadores.ts`, `lib/embaixadores.ts` (`painel()`), `app/dashboard/embaixador/page.tsx`, `components/embaixadores/{PainelEmbaixador,ProgressoCortesia,KitDivulgacao,BotaoCopiar}.tsx`, testes.
- [ ] Testes: cada estado da cortesia do design com o texto dele; pausado sem link nem kit e com o aviso; sem painel → `CardEmbaixador`; erro com "Tentar de novo"; copiar com sucesso e com falha (texto selecionável continua na tela); link `wa.me/?text=`; barra limitada a 100%; papel que não é dona não consulta.
- [ ] Falhar, implementar, passar, commit.

### Task 7: card da tela Hoje e textos públicos
**Files:** `CardEmbaixador.tsx`, `/privacidade` (seção 10), `/embaixadores` (cita o painel; tira "vídeos curtos", que o kit não tem), `API_DOCS.md`, testes.
- [ ] Testes: aprovado mostra "n de 3 pagantes" e "Ver meu painel" → `/embaixador`; painel com erro mantém o card atual; privacidade cita os totais.
- [ ] Falhar, implementar, passar, commit.

### Task 8: verificação
- [ ] Consulta nova num Postgres descartável. Suítes completas (site em partes), tipos, lint e build. Ver a página no navegador, claro/escuro e celular. Revisão do diff; importante se corrige com teste que falha antes.
