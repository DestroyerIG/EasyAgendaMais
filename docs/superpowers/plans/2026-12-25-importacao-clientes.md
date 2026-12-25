# Importação de clientes por planilha — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a dona sobe uma planilha (Excel ou CSV) na tela de Clientes, confere as colunas, vê a prévia e importa as clientes, que ficam quietas até agendar.

**Architecture:** o site lê o arquivo (SheetJS, carregado só no modal) e manda linhas em texto, em lotes de até 500, para um módulo novo `backend/src/modules/importacaoClientes`. O servidor valida tudo de novo, compara pelo telefone normalizado com o cadastro e grava com uma trava por salão. Cada cliente nova guarda `importacaoId`. Aniversário e campanhas deixam de fora quem foi importada e ainda não tem agendamento; as campanhas ganham um segmento só para elas.

**Tech Stack:** Node 24 + TypeScript ESM, Express 4, Prisma 5.22, PostgreSQL 17, Zod, vitest; Next.js 15, React, vitest + Testing Library; SheetJS 0.20.3.

**Spec:** `docs/superpowers/specs/2026-12-24-importacao-clientes-design.md`

## Global Constraints

- Textos da tela, mensagens de erro, commits e PR em pt-BR, linguagem simples.
- Só `tenant_admin` importa e desfaz: `requireRole(['tenant_admin'])` + `requireFeature('clients')`. Todos os planos.
- Limites: 5.000 linhas por arquivo, arquivo de até 10 MB, até 500 linhas por chamada. O servidor confere de novo os limites de linhas.
- Campos: nome 2–255 caracteres (corta em 255), endereço até 500, observações até 1000 no total (o mesmo limite do formulário de cliente).
- O telefone é sempre comparado e gravado com `normalizePhone` de `backend/src/utils/whatsapp.ts`.
- Cliente que já existe (mesmo telefone normalizado, ativa ou inativa) nunca tem campo trocado nem é reativada: só os campos vazios são completados.
- Nenhum dado das linhas vai para o log, só contagens.
- A migração só acrescenta (tabela nova e coluna nula). Em produção ela roda antes do código, com backup, como nas fases anteriores.
- Testes do backend: `npx vitest run --no-file-parallelism <arquivos>` em `backend/`. Testes do site: `npx vitest run --pool=forks --maxWorkers=1 --testTimeout=20000 <arquivos>` em `frontend/`. Nunca rode as suítes do backend e do site ao mesmo tempo.
- Os testes que já existem continuam passando sem mudar o que eles conferem.
- `backend/.env` aponta para produção: nunca rode `prisma migrate` com ele. Para validate/generate use `DATABASE_URL` e `DIRECT_URL` falsos (`postgresql://x:x@localhost:5432/x`).

## Review Focus

1. Duas abas ou dois cliques em "Importar" ao mesmo tempo: cada telefone deve entrar uma vez só (trava por salão na gravação). Teste na Task 2.
2. Telefone que o Excel virou número (`5511987654321` como número, ou mostrado como `5,51E+12`): deve chegar com todos os dígitos. Teste na Task 5.
3. Data que o Excel guarda como data nativa, numa planilha com formato americano (`m/d/yy`): deve virar o dia e o mês certos, não trocados. Teste na Task 5.
4. CSV salvo pelo Excel brasileiro (ponto e vírgula, Windows-1252, "Conceição"): os acentos e as colunas devem chegar certos. Teste na Task 5.
5. "Desfazer" depois que uma importada agendou ou recebeu mensagem: ela fica, e a tela diz quantas ficaram. Teste na Task 3.

---

### Task 1: Regras da linha (sem banco)

**Files:**
- Create: `backend/src/modules/importacaoClientes/importacao.types.ts`
- Create: `backend/src/modules/importacaoClientes/importacao.rules.ts`
- Test: `backend/src/__tests__/importacaoRules.test.ts`

**Interfaces:**
- Produces (types.ts):
  - `LinhaImportSchema` (Zod) e `type LinhaImport = { linha: number; nome: string; telefone: string; email?: string; aniversario?: string; endereco?: string; observacoes?: string }`. Cada texto com `.max(2000)`, `linha` inteiro ≥ 1.
  - `LoteSchema = z.object({ linhas: z.array(LinhaImportSchema).min(1).max(500), aceitarSemCampo: z.boolean().default(false) })`.
  - `NovaImportacaoSchema = z.object({ arquivo: z.string().trim().min(1).max(255), totalLinhas: z.number().int().min(1).max(5000) })`.
  - `type Motivo = 'sem_nome' | 'sem_telefone' | 'telefone_invalido' | 'email_invalido' | 'aniversario_invalido' | 'aniversario_sem_ano'`.
  - `MOTIVOS_QUE_BARRAM: Motivo[] = ['sem_nome', 'sem_telefone', 'telefone_invalido']` (os outros deixam importar sem o campo, se a dona aceitar).
  - `type DadosLinha = { nome: string; telefone: string; email: string | null; aniversario: string | null /* aaaa-mm-dd */; endereco: string | null; observacoes: string | null }`.
  - `type ClienteExistente = { id: string; email: string | null; birthDate: string | null; address: string | null; notes: string | null; importacaoId: string | null }`.
  - `type StatusLinha = 'nova' | 'existe' | 'repetida' | 'problema'`.
  - `type ResultadoLinha = { linha: number; status: StatusLinha; motivos: Motivo[]; telefone: string | null }`.
- Produces (rules.ts):
  - `lerAniversario(texto: string | undefined, hoje: Date): { ymd: string | null; motivo: 'aniversario_invalido' | 'aniversario_sem_ano' | null }`
  - `prepararLinha(l: LinhaImport, hoje: Date): { dados: DadosLinha; motivos: Motivo[] }`. `dados.telefone` é o telefone normalizado ('' quando não deu); o campo com motivo fica `null`.
  - `barrada(motivos: Motivo[], aceitarSemCampo: boolean): boolean`
  - `camposACompletar(existente: ClienteExistente, dados: DadosLinha): { email?: string; birthDate?: string; address?: string; notes?: string } | null` (null quando não há nada para completar).

- [ ] **Step 1: Write the failing tests** in `importacaoRules.test.ts`, with `HOJE = new Date('2026-12-25T12:00:00Z')`:

```ts
it.each([
  ['15/03/1990', '1990-03-15'], ['15-03-1990', '1990-03-15'], ['1990-03-15', '1990-03-15'],
  ['5/3/90', '1990-03-05'], ['05/03/26', '2026-03-05'], ['05/03/27', '1927-03-05'],
])('lerAniversario(%s) = %s', (t, ymd) => expect(lerAniversario(t, HOJE)).toEqual({ ymd, motivo: null }));
it('aniversário sem ano', () => expect(lerAniversario('15/03', HOJE)).toEqual({ ymd: null, motivo: 'aniversario_sem_ano' }));
it.each(['31/02/1990', 'ontem', '1990-13-01', '15/03/2027'])('aniversário inválido: %s', (t) =>
  expect(lerAniversario(t, HOJE)).toEqual({ ymd: null, motivo: 'aniversario_invalido' }));
it('vazio não é problema', () => expect(lerAniversario('  ', HOJE)).toEqual({ ymd: null, motivo: null }));

it('normaliza o telefone e corta o nome em 255', () => {
  const { dados, motivos } = prepararLinha({ linha: 2, nome: ' Ana '.padEnd(300, 'a'), telefone: '(11) 98765-4321' }, HOJE);
  expect(motivos).toEqual([]);
  expect(dados.telefone).toBe('5511987654321');
  expect(dados.nome.length).toBe(255);
});
it('junta os motivos da linha', () => {
  const { motivos } = prepararLinha({ linha: 3, nome: 'A', telefone: '123', email: 'x@', aniversario: '15/03' }, HOJE);
  expect(motivos).toEqual(['sem_nome', 'telefone_invalido', 'email_invalido', 'aniversario_sem_ano']);
});
it('sem telefone', () => expect(prepararLinha({ linha: 4, nome: 'Bia', telefone: ' ' }, HOJE).motivos).toEqual(['sem_telefone']));
it('só nome, telefone e telefone inválido barram sempre', () => {
  expect(barrada(['email_invalido', 'aniversario_sem_ano'], true)).toBe(false);
  expect(barrada(['email_invalido'], false)).toBe(true);
  expect(barrada(['telefone_invalido'], true)).toBe(true);
});

it('completa só o que está vazio e acrescenta as observações', () => {
  const ex = { id: 'c1', email: 'ana@x.com', birthDate: null, address: '', notes: 'Alérgica', importacaoId: null };
  const dados = { nome: 'Ana', telefone: '5511987654321', email: 'outra@x.com', aniversario: '1990-03-15', endereco: 'Rua A', observacoes: 'Total gasto: R$ 350,00' };
  expect(camposACompletar(ex, dados)).toEqual({ birthDate: '1990-03-15', address: 'Rua A', notes: 'Alérgica\nTotal gasto: R$ 350,00' });
});
it('não repete observação que já está lá e respeita 1000 caracteres', () => {
  const dados = { nome: 'Ana', telefone: '5511987654321', email: null, aniversario: null, endereco: null, observacoes: 'Obs' };
  expect(camposACompletar({ id: 'c1', email: null, birthDate: null, address: null, notes: 'Obs', importacaoId: null }, dados)).toBeNull();
  const longa = { ...dados, observacoes: 'x'.repeat(50) };
  expect(camposACompletar({ id: 'c1', email: null, birthDate: null, address: null, notes: 'y'.repeat(990), importacaoId: null }, longa)!.notes!.length).toBe(1000);
});
```

- [ ] **Step 2: Run to see it fail**

Run: `npx vitest run --no-file-parallelism src/__tests__/importacaoRules.test.ts`
Expected: FAIL, the module does not exist.

- [ ] **Step 3: Implement types.ts and rules.ts**
  - Ano de dois dígitos: até os dois últimos dígitos do ano de `hoje`, vira 20xx; acima, 19xx. Data no futuro ou antes de 1900 é inválida. Conferir que dia e mês existem (31/02 é inválido).
  - Nome: `trim`, espaços repetidos viram um, menos de 2 caracteres é `sem_nome`.
  - E-mail: o mesmo `z.string().email()` do formulário; inválido vira `email_invalido` e campo `null`.
  - Observações acrescentadas com `\n`. Se o total passar de 1000, corta o fim do texto novo. Texto que já está dentro de `notes` não entra de novo.
  - Campo vazio quer dizer `null` ou só espaços.

- [ ] **Step 4: Run the tests**

Run: `npx vitest run --no-file-parallelism src/__tests__/importacaoRules.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add backend/src/modules/importacaoClientes backend/src/__tests__/importacaoRules.test.ts
git commit -m "feat(clientes): regras de leitura das linhas da importação"
```

### Task 2: Banco, prévia e gravação em lotes

**Files:**
- Modify: `backend/prisma/schema.prisma` (model `Client` e novo model `ClientImportacao`)
- Create: `backend/prisma/migrations/20261225120000_importacao_clientes/migration.sql`
- Create: `backend/src/modules/importacaoClientes/importacao.repository.ts`
- Create: `backend/src/modules/importacaoClientes/importacao.service.ts`
- Create: `backend/src/modules/importacaoClientes/importacao.controller.ts`
- Create: `backend/src/modules/importacaoClientes/importacao.routes.ts`
- Modify: `backend/src/server.ts` (montar em `${API_V1}/importacoes-clientes`, junto das outras rotas de clientes)
- Test: `backend/src/__tests__/importacaoService.test.ts`, `backend/src/__tests__/importacaoRoutes.test.ts`

**Interfaces:**
- Consumes: Task 1 inteira.
- Produces:
  - Prisma: `Client.importacaoId String? @map("importacao_id") @db.Uuid` com relação `importacao ClientImportacao? (onDelete: SetNull)` e `@@index([importacaoId])`. Model `ClientImportacao` (`@@map("client_importacoes")`): `id` uuid, `businessId`, `userId` (o mesmo tipo do id de `User`, nulo, SetNull), `arquivo VarChar(255)`, `totalLinhas Int`, `cadastradas Int @default(0)`, `completadas Int @default(0)`, `repetidas Int @default(0)`, `comProblema Int @default(0)`, `createdAt`, `desfeitaEm DateTime?`, `@@index([businessId, createdAt])`, relação com `Business` (Cascade).
  - `importacaoRepository.clientesPorTelefone(businessId: string, tx?): Promise<Map<string, ClienteExistente>>`. A chave é `normalizePhone(phone)`; quando duas clientes têm o mesmo telefone normalizado, fica a mais antiga.
  - `importacaoService.previa(businessId: string, linhas: LinhaImport[], hoje?: Date): Promise<ResultadoLinha[]>`
  - `importacaoService.criar(businessId: string, userId: string, input: { arquivo: string; totalLinhas: number }): Promise<{ id: string }>`
  - `importacaoService.gravarLote(businessId: string, importacaoId: string, lote: { linhas: LinhaImport[]; aceitarSemCampo: boolean }, hoje?: Date): Promise<{ cadastradas: number; completadas: number; repetidas: number; comProblema: number; linhas: ResultadoLinha[] }>`
  - Rotas (todas com `authMiddleware, requireTenantRoles, requireRole(['tenant_admin']), requireFeature('clients')`): `POST /previa` (`{ linhas }`, até 500) → `ResultadoLinha[]`; `POST /` (`NovaImportacaoSchema`) → `{ id }`; `POST /:id/lote` (`LoteSchema`) → resultado de `gravarLote`.

- [ ] **Step 1: Write the failing service tests** (`importacaoService.test.ts`, prisma e repository mockados como em `rotinasRepository.test.ts`):
  - `previa` marca `nova`, `existe` (telefone `(11) 98765-4321` contra cliente gravada como `11987654321`), `repetida` (o mesmo telefone duas vezes no lote: a segunda é `repetida`) e `problema` com os motivos. Devolve `telefone` normalizado em cada linha.
  - `previa` com motivo só de e-mail devolve `status: 'nova'` e o motivo na lista (o site decide se aceita).
  - `gravarLote` com `aceitarSemCampo: false` conta a linha de e-mail inválido em `comProblema` e não grava; com `true` grava sem o e-mail.
  - `gravarLote` cria as novas com `importacaoId` e o telefone normalizado; completa uma existente com `camposACompletar`; não mexe numa existente inativa além de completar (nem `active`).
  - `gravarLote` de uma importação de outro salão, ou já desfeita → `NotFoundError`.
  - Linha cujo telefone pertence a uma cliente criada por esta mesma importação conta como `repetida` e não completa nada (lote reenviado depois de cair a conexão).
  - Os totais da importação são somados com `increment`.
  - A gravação roda dentro de `prisma.$transaction` e a primeira instrução é `SELECT pg_advisory_xact_lock(hashtext(${businessId}))`; o mapa de telefones é lido depois da trava, dentro da transação (Review Focus 1).

- [ ] **Step 2: Write the failing routes test** (`importacaoRoutes.test.ts`, no estilo de `campanhasRoutes.test.ts`): `employee` recebe 403 em `POST /api/v1/importacoes-clientes/previa`; um lote com 501 linhas recebe 400; `POST /` com `totalLinhas: 5001` recebe 400.

- [ ] **Step 3: Run to see them fail**

Run: `npx vitest run --no-file-parallelism src/__tests__/importacaoService.test.ts src/__tests__/importacaoRoutes.test.ts`
Expected: FAIL, modules missing.

- [ ] **Step 4: Schema and migration.** Edite o schema à mão (não rode `prisma format`, que reformata o arquivo todo). Gere o SQL comparando com o schema da main, sem banco:

```bash
git show origin/main:backend/prisma/schema.prisma > /tmp/schema-antes.prisma
DATABASE_URL=postgresql://x:x@localhost:5432/x DIRECT_URL=postgresql://x:x@localhost:5432/x \
  npx prisma migrate diff --from-schema-datamodel /tmp/schema-antes.prisma --to-schema-datamodel prisma/schema.prisma --script \
  > prisma/migrations/20261225120000_importacao_clientes/migration.sql
```

Expected: só `CREATE TABLE "client_importacoes"`, `ALTER TABLE "clients" ADD COLUMN "importacao_id"`, índices e chaves estrangeiras. Nada de `DROP` ou `ALTER INDEX ... RENAME`. Depois rode `npx prisma validate` e `npx prisma generate` com as URLs falsas.

- [ ] **Step 5: Implement repository, service, controller and routes** seguindo `modules/tags` (controller com `sendSuccess`/`sendCreated`, id que não é UUID responde 404). Cliente nova é criada com `createMany` dentro da transação, com `timeout: 30_000`. Os ids das criadas não são necessários na resposta.

- [ ] **Step 6: Run the tests**

Run: `npx vitest run --no-file-parallelism src/__tests__/importacaoService.test.ts src/__tests__/importacaoRoutes.test.ts src/__tests__/importacaoRules.test.ts src/__tests__/clients.test.ts`
Expected: PASS. Depois `npx tsc --noEmit -p .` sem erro.

- [ ] **Step 7: Commit**

```bash
git add backend/prisma backend/src/modules/importacaoClientes backend/src/server.ts backend/src/__tests__/importacao*.test.ts
git commit -m "feat(clientes): prévia e gravação da importação por planilha"
```

### Task 3: Última importação e desfazer

**Files:**
- Modify: `importacao.repository.ts`, `importacao.service.ts`, `importacao.controller.ts`, `importacao.routes.ts`
- Test: `backend/src/__tests__/importacaoService.test.ts`, `backend/src/__tests__/importacaoRoutes.test.ts`

**Interfaces:**
- Consumes: Task 2 (`ClientImportacao`, `Client.importacaoId`).
- Produces:
  - `type UltimaImportacao = { id: string; arquivo: string; criadaEm: string; cadastradas: number; completadas: number; comProblema: number; desfeitaEm: string | null; podeDesfazer: boolean }`
  - `importacaoService.ultima(businessId: string, agora?: Date): Promise<UltimaImportacao | null>`. `podeDesfazer` = não desfeita, criada há menos de 7 dias e com `cadastradas > 0`.
  - `importacaoService.desfazer(businessId: string, id: string, agora?: Date): Promise<{ removidas: number; ficaram: number }>`
  - Rotas: `GET /ultima` → `UltimaImportacao | null`; `POST /:id/desfazer` → `{ removidas, ficaram }`.

- [ ] **Step 1: Write the failing tests**
  - `ultima` devolve a mais recente do salão; `podeDesfazer` é `false` com 7 dias completos (`agora = criadaEm + 7 dias`) e `true` com 6 dias e 23 h.
  - `desfazer` chama `client.deleteMany` com `{ businessId, importacaoId: id, <cada relação de movimento>: { none: {} } }`. As relações são todas as listas de `model Client` no schema, menos `tags` (hoje: appointments, comandas, photos, consents, waitlistEntries, whatsappConversations, whatsappEnvios, clubeContratos e as demais que o model tiver). O teste confere pelo menos `appointments`, `comandas`, `clubeContratos` e `whatsappEnvios`.
  - `desfazer` devolve `ficaram` = criadas pela importação − removidas, e grava `desfeitaEm` (Review Focus 5).
  - `desfazer` de outra importação que não a última, de outro salão, já desfeita, ou com 7 dias → `ConflictError` com a mensagem "Esta importação não pode mais ser desfeita."
  - Rota: `employee` recebe 403 em `POST /:id/desfazer`.

- [ ] **Step 2: Run to see them fail**

Run: `npx vitest run --no-file-parallelism src/__tests__/importacaoService.test.ts src/__tests__/importacaoRoutes.test.ts`
Expected: FAIL, `ultima`/`desfazer` missing.

- [ ] **Step 3: Implement** contagem, `deleteMany` e a marcação de `desfeitaEm` numa transação só.

- [ ] **Step 4: Run the tests**

Run: o mesmo comando do Step 2.
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(clientes): desfazer a última importação em até 7 dias"
```

### Task 4: Importadas ficam quietas (backend)

**Files:**
- Modify: `backend/src/modules/whatsappAutomacoes/rotinas.repository.ts` (`aniversariantesDoDia`)
- Modify: `backend/src/modules/crm/crm.repository.ts` (`ClienteBase`, `clientes`)
- Modify: `backend/src/modules/whatsappCampanhas/campanhas.types.ts` (`Segmento`, `SEGMENTOS`)
- Modify: `backend/src/modules/whatsappCampanhas/campanhas.rules.ts` (`ClienteDoPublico`, `filtrarPublico`)
- Modify: `backend/src/modules/whatsappCampanhas/publico.service.ts`
- Test: `rotinasRepository.test.ts`, `campanhasRules.test.ts`, `campanhasPublico.test.ts`

**Interfaces:**
- Consumes: `Client.importacaoId` (Task 2).
- Produces:
  - `ClienteBase.importadaSemAgendamento: boolean` = `importacaoId !== null` e nenhum agendamento (qualquer status). No `select`: `importacaoId: true, _count: { select: { appointments: true } }`.
  - `ClienteDoPublico.importadaSemAgendamento: boolean`.
  - Segmento novo `'importadas'` no fim de `SEGMENTOS`.

- [ ] **Step 1: Write the failing tests**
  - `rotinasRepository.test.ts`: `aniversariantesDoDia` gera SQL com `importacao_id IS NULL OR EXISTS (SELECT 1 FROM appointments` (confira o texto do template do `$queryRaw` mockado).
  - `campanhasRules.test.ts`: `filtrarPublico` com o segmento `'todas'` e com `'aniversariantes'` deixa de fora quem tem `importadaSemAgendamento: true`; com `'importadas'` devolve só essas, em ordem de nome.
  - `campanhasPublico.test.ts`: o `importadaSemAgendamento` de `crm.clientes` chega a `filtrarPublico` (uma cliente importada sem agendamento não aparece na prévia do segmento `'todas'` e aparece na do `'importadas'`).

- [ ] **Step 2: Run to see them fail**

Run: `npx vitest run --no-file-parallelism src/__tests__/rotinasRepository.test.ts src/__tests__/campanhasRules.test.ts src/__tests__/campanhasPublico.test.ts`
Expected: FAIL nos testes novos.

- [ ] **Step 3: Implement.** No SQL: `AND (importacao_id IS NULL OR EXISTS (SELECT 1 FROM appointments a WHERE a.client_id = clients.id))`. Em `filtrarPublico`, a exclusão vale para todos os segmentos menos `'importadas'`. O retorno não muda: ele já exige uma visita anterior (`retorno.service.ts`, `if (!ultima) return []`).

- [ ] **Step 4: Run the tests**, and then the whole backend suite in the 4 usual groups. Run `npx tsc --noEmit -p .`.
Expected: PASS, nada a mais falhando.

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(whatsapp): importadas sem agendamento ficam fora do aniversário e das campanhas"
```

### Task 5: Leitura da planilha no site

**Files:**
- Modify: `frontend/package.json` (dependência `"xlsx": "https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz"`, a versão oficial; a do registro npm, 0.18.5, tem falhas conhecidas)
- Create: `frontend/src/lib/lerPlanilha.ts`
- Create: `frontend/src/lib/importacaoClientes.ts`
- Test: `frontend/src/lib/__tests__/lerPlanilha.test.ts`, `frontend/src/lib/__tests__/importacaoClientes.test.ts`

**Interfaces:**
- Produces:
  - `LIMITE_LINHAS = 5000`, `LIMITE_BYTES = 10 * 1024 * 1024`, `TAMANHO_LOTE = 500`.
  - `lerPlanilha(arquivo: File): Promise<{ cabecalho: string[]; linhas: string[][] }>`. Faz `import('xlsx')` dentro da função. Lança `Error` com textos fixos: "O arquivo passa de 10 MB. Divida a planilha e suba em partes.", "A planilha tem mais de 5.000 clientes. Divida em partes e suba uma de cada vez.", "Não achamos dados nesta planilha.", "Este tipo de arquivo não é aceito. Use .xlsx, .xls ou .csv."
  - `type Campo = 'nome' | 'telefone' | 'email' | 'aniversario' | 'endereco' | 'observacoes' | 'juntar_obs' | 'ignorar'`
  - `sugerirMapeamento(cabecalho: string[]): Campo[]` (tabela de nomes da spec, sem acento e sem diferença de maiúscula; o que não reconhece vira `'ignorar'`; só a primeira coluna reconhecida de cada campo recebe o campo, menos `nome`, que pode receber duas: "Nome" e "Sobrenome").
  - `podeAvancar(m: Campo[]): boolean` (tem `nome` e `telefone`).
  - `montarLinhas(cabecalho: string[], linhas: string[][], m: Campo[]): LinhaImport[]`. `linha` = número da linha na planilha (cabeçalho = 1). Colunas `nome` juntadas com espaço. Colunas `juntar_obs` viram `"<cabeçalho>: <valor>"`, uma por linha, depois do texto da coluna `observacoes`. Valor vazio não entra.
  - API: `previaImportacao(linhas)`, `criarImportacao(arquivo, totalLinhas)`, `gravarLote(id, linhas, aceitarSemCampo)`, `ultimaImportacao()`, `desfazerImportacao(id)`, chamando as rotas das Tasks 2 e 3 com `api` de `@/lib/api`. Tipos espelham os do backend.
  - `ROTULO_MOTIVO: Record<Motivo, string>`: sem_nome "Sem nome", sem_telefone "Sem telefone", telefone_invalido "Telefone inválido", email_invalido "E-mail inválido", aniversario_invalido "Data de aniversário inválida", aniversario_sem_ano "Aniversário sem ano".
  - `csvComProblema(linhas: { linha: number; motivos: Motivo[]; original: string[] }[], cabecalho: string[]): string` (BOM + `;` como separador, coluna final "Problema").

- [ ] **Step 1: Write the failing tests.** Monte os arquivos nos testes com o próprio SheetJS (`XLSX.utils.aoa_to_sheet` + `XLSX.write`) e `new File([...])`:
  - xlsx com telefone numérico `5511987654321` num formato geral → `'5511987654321'` (Review Focus 2).
  - xlsx com data nativa 15/03/1990 em formato `m/d/yy` → `'1990-03-15'` (Review Focus 3). Regra: célula de data vira `aaaa-mm-dd` (leia com `cellDates: true`); célula numérica inteira vira `String(v)`; as outras usam o texto formatado (`w`), ou `String(v)`.
  - CSV em Windows-1252 com `;` (`Nome;Celular\nConceição;11987654321`, bytes gerados com o caractere `ç` = 0xE7) → `cabecalho ['Nome','Celular']`, `linhas [['Conceição','11987654321']]` (Review Focus 4). Regra: tenta `TextDecoder('utf-8', { fatal: true })`; se falhar, `windows-1252`.
  - Linhas totalmente vazias somem; o cabeçalho é a primeira linha com algum valor; arquivo de 10 MB + 1 byte e 5.001 linhas dão os erros acima.
  - `sugerirMapeamento(['Cliente','Celular','E-mail','Data de Nascimento','Total gasto'])` → `['nome','telefone','email','aniversario','ignorar']`.
  - `montarLinhas` junta "Nome" + "Sobrenome" e monta `observacoes` como `'Total gasto: R$ 350,00'`.

- [ ] **Step 2: Run to see them fail**

Run: `npx vitest run --pool=forks --maxWorkers=1 --testTimeout=20000 src/lib/__tests__/lerPlanilha.test.ts src/lib/__tests__/importacaoClientes.test.ts`
Expected: FAIL, modules missing.

- [ ] **Step 3: Install** `npm install https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz` em `frontend/` e implemente. Confira que `xlsx` não entra no pacote das outras páginas (só via `import()`).

- [ ] **Step 4: Run the tests**

Run: o mesmo do Step 2.
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add frontend/package.json frontend/package-lock.json frontend/src/lib/lerPlanilha.ts frontend/src/lib/importacaoClientes.ts frontend/src/lib/__tests__
git commit -m "feat(clientes): leitura de planilha no navegador e mapeamento das colunas"
```

### Task 6: Tela de importação e desfazer

**Files:**
- Create: `frontend/src/components/clientes/ImportarClientesModal.tsx`
- Create: `frontend/src/components/clientes/UltimaImportacao.tsx`
- Modify: `frontend/src/components/ClientModule.tsx` (botão "Importar planilha" ao lado de "Nova cliente", só quando `user?.role === 'tenant_admin'`; `UltimaImportacao` acima da lista; depois de importar ou desfazer, recarrega a lista como faz ao salvar uma cliente)
- Test: `frontend/src/components/clientes/__tests__/ImportarClientesModal.test.tsx`, `frontend/src/components/clientes/__tests__/UltimaImportacao.test.tsx`, `frontend/src/components/__tests__/ClientModule.test.tsx` (só um teste novo)

**Interfaces:**
- Consumes: tudo de `@/lib/importacaoClientes` e `lerPlanilha` (Task 5).
- Produces: `ImportarClientesModal({ aberto, onFechar, onImportou }: { aberto: boolean; onFechar(): void; onImportou(): void })`, `UltimaImportacao({ versao, onDesfez }: { versao: number; onDesfez(): void })`.

Os passos da tela seguem a spec: (1) escolher o arquivo; (2) conferir as colunas, com as 5 primeiras linhas e, em cada coluna, um seletor com Nome, Telefone, E-mail, Aniversário, Endereço, Observações, "Juntar nas observações" e "Não importar"; (3) prévia, com os números de novas, já existem, repetidas e com problema, a lista dos problemas com o motivo, o botão "Baixar lista com problema" e, se houver motivos que não barram, a caixa "Importar mesmo assim, sem o campo com problema"; (4) importar, com o progresso por lote e o resumo final. A prévia chama `previaImportacao` em lotes de 500, em sequência. Uma linha com o mesmo telefone normalizado de uma linha anterior em outro lote passa para `repetida`. A importação chama `criarImportacao` e depois `gravarLote` em sequência, e o botão fica travado enquanto grava.

- [ ] **Step 1: Write the failing tests** (mock de `@/lib/importacaoClientes` e de `lerPlanilha`):
  - Sem colunas de nome e telefone, o botão "Continuar" fica desabilitado.
  - A prévia mostra "2 novas", "1 já existe", "1 com problema" e o motivo "Telefone inválido" na linha 5.
  - Repetida entre lotes: com 501 linhas e o telefone da linha 2 repetido na linha 502, a prévia mostra "1 repetida".
  - "Importar" chama `criarImportacao` uma vez e `gravarLote` uma vez por lote, com `aceitarSemCampo` igual à caixa; dois cliques seguidos não criam duas importações.
  - Erro do servidor no meio mostra "A importação parou no meio. Suba o mesmo arquivo de novo: quem já entrou não será duplicada."
  - `UltimaImportacao` com `podeDesfazer: true` mostra "Desfazer esta importação"; ao confirmar, chama `desfazerImportacao` e mostra "12 clientes removidas. 3 ficaram porque já têm agendamento ou mensagem."; com `podeDesfazer: false` não mostra o botão.
  - `ClientModule`: o botão "Importar planilha" aparece para `tenant_admin` e não aparece para `employee`.

- [ ] **Step 2: Run to see them fail**

Run: `npx vitest run --pool=forks --maxWorkers=1 --testTimeout=20000 src/components/clientes/__tests__/ImportarClientesModal.test.tsx src/components/clientes/__tests__/UltimaImportacao.test.tsx src/components/__tests__/ClientModule.test.tsx`
Expected: FAIL nos testes novos.

- [ ] **Step 3: Implement** com os componentes e as classes já usados nos modais do painel (veja `LinkCartaoModal.tsx` e `MensagemWhatsappModal.tsx`). A confirmação do desfazer é um modal do próprio painel, nunca `window.confirm`.

- [ ] **Step 4: Run the tests**, e depois `src/components/clientes` e `src/components/__tests__` inteiros, `npx tsc --noEmit` e `npx eslint` nos arquivos novos.
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add frontend/src/components
git commit -m "feat(clientes): tela de importação por planilha e desfazer"
```

### Task 7: Segmento da campanha no site e documentação

**Files:**
- Modify: `frontend/src/lib/whatsappCampanhas.ts` (`Segmento`, `ROTULO_SEGMENTO`, `NOME_CURTO_SEGMENTO`)
- Modify: `frontend/src/components/whatsapp/campanhas/NovaCampanha.tsx`, se a lista de segmentos não vier de `ROTULO_SEGMENTO`
- Modify: `docs/FUNCIONALIDADES.md` (seção de Clientes: importação, quietas, desfazer; seção de Campanhas: segmento novo)
- Test: o teste já existente de `NovaCampanha` (ou `src/lib/__tests__/whatsappCampanhas.test.ts`) ganha um caso

**Interfaces:**
- Consumes: segmento `'importadas'` (Task 4).
- Produces: `ROTULO_SEGMENTO.importadas = 'Clientes importadas que ainda não agendaram'`, `NOME_CURTO_SEGMENTO.importadas = 'Importadas'`.

- [ ] **Step 1: Write the failing test**: a lista de segmentos da nova campanha mostra "Clientes importadas que ainda não agendaram" (com a troca de gênero que `ROTULO_SEGMENTO` já recebe quando o salão usa "clientes" no masculino).
- [ ] **Step 2: Run to see it fail.** `npx vitest run --pool=forks --maxWorkers=1 --testTimeout=20000 src/components/whatsapp/campanhas` → FAIL.
- [ ] **Step 3: Implement** e atualize `docs/FUNCIONALIDADES.md`.
- [ ] **Step 4: Run** o mesmo comando, depois `src/lib` inteiro → PASS.
- [ ] **Step 5: Commit**

```bash
git commit -am "feat(campanhas): segmento de clientes importadas que ainda não agendaram"
```

## Depois do plano

- Revisão final da branch inteira, PR em pt-BR.
- Antes do merge: backup manual no EasyPanel e a migração `20261225120000_importacao_clientes` em produção (pelo console Sh, como na fase do clube), com autorização do dono.
