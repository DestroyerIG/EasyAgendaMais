# Programa de embaixadores — etapa 3: indicação, desconto e relatório (design)

## Intenção
Saber quem trouxe cada negócio novo, para renovar a cortesia do embaixador com base em **3 pagantes por período**, e dar ao indicado um motivo para usar o link: **30% de desconto na primeira mensalidade**.

## Objetivos
- Link `?ref=apelido` válido por 60 dias e campo "Código de indicação" no cadastro (e-mail e Google).
- Desconto de 30% aplicado sozinho, uma única vez por negócio, no Pix e no cartão.
- Autoindicação não conta como indicação nem recebe desconto.
- Em `/admin/embaixadores`: cadastros, pagantes e progresso do período de cada embaixador.
- E-mail automático ao aprovar, com link e código.

## Não objetivos
- Painel do embaixador (etapa 4).
- Renovação automática da cortesia: o admin vê "Pode renovar" e clica.
- WhatsApp automático: a plataforma não tem um número próprio conectado. O botão "Avisar no WhatsApp" continua.
- Comissão em dinheiro, níveis e desconto em outras mensalidades.

## Anti-objetivos
- Falha na indicação impedir um cadastro ou um pagamento.
- Desconto aplicado duas vezes, ou somado a cupom.
- Código digitado errado ou link inventado bloquear a atribuição correta.

## Abordagens
1. **Tabela `indicacoes`, uma linha por negócio indicado** (escolhida): guarda embaixador, origem, situação e uso do desconto; o relatório sai dela com `billing_payments` e `cortesias`.
2. Colunas `indicado_por` e afins em `businesses`: menos uma tabela, mas mistura divulgação com dados do negócio e não guarda bem a autoindicação recusada. Descartada.
3. Um cupom por embaixador em `coupons`: já existe no pagamento, mas só funciona se a pessoa digitar, não registra quem se cadastrou e não pagou, e vale para clientes antigos. Descartada.

O desconto reaproveita o caminho do cupom: valor menor no Pix; no cartão, `metadata.descontoPrimeiraMensalidade`, aplicado pelo webhook.

## Design

### Dados (uma migração)
- `indicacoes`: `id`, `embaixador_id` (FK), `business_id` (FK, único, cascade), `origem` (`link | codigo`), `situacao` (`valida | autoindicacao`), `motivo` (qual dado coincidiu), `desconto_percentual`, `desconto_usado_em`, `criado_em`. Índice por embaixador e RLS ligada.
- `pending_registrations`: `indicado_por` (FK `embaixadores`, set null) e `indicacao_origem`. A indicação atravessa a confirmação do e-mail, mesmo em outro aparelho.

### Captura
- Nas páginas públicas do EasyAgenda+ (não nas páginas de agendamento dos clientes), `?ref` chama uma rota do site que confere o apelido no backend. Só apelido de embaixador **aprovado** grava o cookie `indicacao` (httpOnly, 60 dias, guarda só o apelido).
- Primeiro clique vence: cookie existente não é trocado nem renovado. Se o embaixador guardado não está mais ativo, um link novo válido o substitui.
- O cadastro mostra o campo opcional "Código de indicação", já preenchido quando há cookie, com "Indicação de {primeiro nome}". Código digitado vale mais que o cookie; campo apagado significa sem indicação.
- Código desconhecido mostra aviso, mas não impede o cadastro.
- A rota que confere o código é pública, tem limite por IP e devolve só o primeiro nome.

### Gravação
- O embaixador é resolvido ao enviar o cadastro e fica valendo mesmo se for pausado antes da confirmação do e-mail.
- A linha em `indicacoes` nasce junto com um negócio **novo**; negócio que já existia não ganha indicação. Erro ao gravar vai para o log e o cadastro continua.

### Autoindicação
- Compara e-mail, WhatsApp (DDD + 8 últimos dígitos) e CPF/CNPJ do negócio novo com os do embaixador e do negócio ligado a ele. A candidatura não pede CPF: ele só é comparado quando há negócio ligado.
- Coincidiu: grava `situacao = 'autoindicacao'` com o motivo, sem desconto e fora das contagens. O admin vê.
- Embaixador sem negócio ligado passa a ser ligado pelo mesmo e-mail, na aprovação ou quando criar a conta. *(proposta)*

### Desconto
- Percentual único no código (`DESCONTO_INDICACAO_PERCENTUAL = 30`), copiado para a linha no cadastro: mudar depois não altera quem já entrou.
- Vale para Básico e Profissional. Salão fica fora (valor combinado).
- Tem direito quem tem indicação `valida`, nunca pagou mensalidade e não usou o desconto.
- Com cupom, vale o maior desconto; não somam. Se a indicação vencer, o uso do cupom não é consumido. Cupom de 100% continua ativando a conta de graça e não conta como pagante.
- **Pix:** a cobrança já nasce com desconto, e o direito é gasto quando ela é paga. Pix vencido e refeito mantém o desconto.
- **Cartão no teste:** entra na primeira cobrança, e o direito é gasto quando o valor é alterado no Asaas.
- **Cartão fora do teste:** o desconto entra na primeira mensalidade, cobrada na hora (mudança de 2026-12-17; antes, entrava na segunda). Paga a primeira, a assinatura volta ao valor cheio.
- O webhook confere se o direito ainda existe antes de baixar o valor: pagar o Pix com desconto e depois assinar no cartão não dá um segundo.
- As telas de pagamento mostram valor cheio, desconto, total e "Indicação de {primeiro nome}".

### Pagante e período
- **Pagante:** indicado com indicação `valida` e ao menos uma mensalidade confirmada em `billing_payments`, não cancelada nem estornada. Diferença de upgrade não conta. A data é a da primeira mensalidade confirmada válida.
- **Período:** cada linha de `cortesias` do embaixador. O primeiro período conta desde a concessão; os renovados, desde o seu `inicio`. Cada pagante conta em um só período, e o excedente não passa para o próximo.
- O card mostra o período que contém hoje: "2 de 3 pagantes até 14/06/2027". Com 3, "Pode renovar" e link para o negócio. Já renovado: "Renovada até …".
- Cortesia sem prazo, ou embaixador sem cortesia: só os totais, sem meta.

### Admin
- Aba Aprovados: link e código com botão de copiar, cadastros, pagantes e progresso. "Ver indicados" abre a lista com negócio, data, origem, situação e data do primeiro pagamento.
- Detalhe do negócio: "Indicado por {nome}", quando houver.

### Aviso de aprovação
- Ao aprovar, o e-mail sai com link, código, regra dos 3 pagantes e os 30% do indicado. Falha no envio não desfaz a aprovação: o admin vê que o e-mail não saiu e usa o botão do WhatsApp.
- O texto do WhatsApp passa a trazer link e código. A recusa continua só pelo botão.

### Textos públicos
- `/embaixadores`: 60 dias, 30% do indicado e o que não conta.
- `/cookies` e seção 10 de `/privacidade`: cookie `indicacao`, finalidade, duração e quem vê o quê.
- O cookie não depende do aceite de marketing. **Pendente de confirmação jurídica** antes de publicar.

## Testes
Regras puras; cadastro por e-mail e Google; checkout Pix e cartão, dentro e fora do teste; webhook (uso único, estorno); contagem por período; rotas admin; telas. As consultas novas também rodam num Postgres descartável.

## Publicação
A migração entra **antes** do código, junto com as duas das etapas 1 e 2. Nada é enviado ao GitHub sem pedido. O desconto no cartão precisa ser conferido no sandbox do Asaas.

## Fica para quem implementa
Nomes das rotas, textos finais, posição dos elementos nas telas e formato do link copiado (cadastro com `?ref`; até 2026-12-17 era a página inicial, que agora redireciona).
