# Clube no cartão com renovação automática: desenho

## Por quê

Hoje a mensalidade do clube sai pela chave Pix do salão, e a dona confirma cada pagamento à mão. Todo mês alguém precisa lembrar, pagar e conferir. O AppBarber, referência entre os salões, vende o clube com cobrança automática no cartão. A meta é igualar isso: a cliente assina uma vez, é cobrada sozinha todo mês, e a dona deixa de correr atrás.

O dinheiro do clube é do salão. A cobrança acontece na conta Mercado Pago do próprio salão, que ele já conecta em Ajustes › Recebimentos (OAuth). O EasyAgenda+ não recebe nem repassa esse dinheiro.

## Objetivos

- O salão com Mercado Pago conectado pode ligar a cobrança no cartão com renovação automática. A decisão é do salão.
- Na adesão pública ao clube, a cliente escolhe entre **Pix todo mês**, como hoje, e **Cartão, renova sozinho**. No cartão, ela digita o cartão uma vez, na página do Mercado Pago, sem precisar de conta lá.
- O Mercado Pago cobra todo mês. Pagamento aprovado ativa ou renova o contrato sem a dona confirmar.
- Quando o cartão é recusado na renovação, as duas coisas acontecem juntas:
  - o Mercado Pago tenta cobrar de novo;
  - a cliente recebe no WhatsApp um Pix do Mercado Pago do salão, confirmado automaticamente.

  O uso do clube fica bloqueado, como já acontece com a mensalidade em atraso, até um dos dois ser pago.
- Nunca cobrar duas vezes o mesmo mês. Se o Pix for pago e uma nova tentativa no cartão passar depois, o pagamento do cartão é estornado sozinho.
- A dona vê, em Assinantes, a forma "Cartão automático", o status da assinatura e o motivo da última recusa. Ela também pode mandar o link do cartão para uma assinante.

## Fora do escopo

- Pacotes pré-pagos no cartão recorrente. O pacote é pago uma vez só.
- InfinitePay: ela só gera link avulso, sem recorrência.
- Conta Asaas para cada salão.
- Dias específicos para usar o plano e comissão sobre a mensalidade. São pedidos à parte, inspirados no AppBarber.
- Parcelamento.
- Cancelamento pela própria cliente dentro do sistema. Ela pede ao salão, como hoje.

## O que não pode acontecer

- Cobrar o mesmo mês duas vezes sem estornar.
- Continuar cobrando depois que o clube foi cancelado.
- Qualquer dado de cartão passar pelos nossos servidores.
- Piorar o clube de quem usa só Pix. Sem o Mercado Pago, nada muda.

## Abordagens consideradas

1. **Assinatura do próprio Mercado Pago (`/preapproval`)**: escolhida. O Mercado Pago guarda o cartão, cobra todo mês, tenta de novo quando o cartão é recusado e avisa por webhook. Ficamos com menos código e nenhum dado de cartão. O custo é que datas e novas tentativas seguem as regras do Mercado Pago, e só ajustamos em volta delas.
2. **Cartão salvo cobrado pela nossa rotina.** Dá controle total, mas é mais código e mais responsabilidade com cartão. Além disso, o Mercado Pago pode pedir o código de segurança de novo, o que quebra a renovação.
3. **Conta Asaas para cada salão.** Funcionaria para todos os salões, mas cada salão precisaria abrir conta e passar por análise de documentos. É um projeto muito maior.

## O que o Mercado Pago impõe

Pela documentação de assinaturas:

- A cliente pode pagar **sem conta** no Mercado Pago, só com o cartão.
- `payer_email` é obrigatório. Na assinatura sem plano, o Mercado Pago confere se o e-mail é o mesmo usado pela cliente na página de pagamento e recusa quando não é. Por isso a adesão no cartão pede o e-mail, e a tela avisa para usar o mesmo e-mail na página do Mercado Pago.
- Uma assinatura `pending` só vira `authorized` quando a própria cliente conclui o pagamento pelo `init_point`. O salão não consegue ativá-la sozinho.
- Pausar (`paused`) só impede cobranças **novas**. Cobranças já geradas continuam sendo tentadas de novo. Por isso o Pix pago não pausa a assinatura: a proteção contra cobrança dupla é o estorno.
- O número e o prazo das novas tentativas não são públicos. Não dependemos deles: o Pix sai na data própria do nosso sistema.
- A conta do salão no Mercado Pago precisa estar verificada para criar assinaturas. Se a criação falhar por isso, a adesão no cartão mostra um erro claro, e o Pix continua disponível.
- O aplicativo do EasyAgenda+ no Mercado Pago precisa receber os avisos de assinatura (`subscription_preapproval` e `subscription_authorized_payment`), além de `payment`. Isso é configurado no painel de desenvolvedor do Mercado Pago, **à mão, antes de ligar em produção**.

## Como funciona

### Ligar
- Em Clube e pacotes, entra a chave "Cobrar no cartão com renovação automática". Ela só aparece com o Mercado Pago conectado.
- Desligar não mexe nas assinaturas que já existem: só tira a opção de cartão das novas adesões.
- Se o Mercado Pago for desconectado, as assinaturas param de ser conferidas pelo nosso sistema. A dona é avisada de que precisa reconectar, como já acontece com os sinais.

### Adesão pública no cartão
1. A cliente escolhe "Cartão, renova sozinho" e informa nome, WhatsApp e **e-mail**. O e-mail é obrigatório só no cartão.
2. O sistema cria o contrato com `status: aguardando_pagamento` e forma de cobrança `cartao`. Em seguida, cria a assinatura no Mercado Pago do salão: valor do clube, mensal, `external_reference` igual ao id do contrato e `back_url` apontando para a página do clube.
3. A cliente vai para o `init_point`, digita o cartão e paga. Pela regra do Mercado Pago, a primeira cobrança acontece na hora.
4. O pagamento aprovado chega por webhook. A prova é sempre a consulta ao Mercado Pago com o token do salão. Então a cobrança da competência fica `paga`, com `forma: cartao_automatico`, e o contrato é ativado pelo mesmo `aplicarPagamento` de hoje. A dona recebe aviso de "nova assinante no cartão", sem nada para confirmar.
5. Adesão que não termina segue a regra de hoje: é cancelada depois de `DIAS_ADESAO_PENDENTE` dias. Junto, a assinatura `pending` é cancelada no Mercado Pago.

### Todo mês
- A rotina do clube **não gera Pix** 3 dias antes para contratos no cartão. Ela só cria a cobrança da competência, `pendente` e sem Pix, para registrar o mês. O Mercado Pago cobra.
- O pagamento aprovado chega por webhook ou é encontrado pela rotina de conferência. Ele marca como paga a cobrança pendente mais antiga do contrato e renova o ciclo, como faz a confirmação manual hoje.
- A cobrança recusada é registrada, com o motivo, para a dona ver.

### Plano B: Pix quando o cartão falha
- Se, no dia do vencimento, a competência ainda não estiver paga, a rotina gera **um** Pix pelo Mercado Pago do salão (`criarPix`, já existe) e manda no WhatsApp: "Não conseguimos cobrar seu cartão. Pague por este Pix para continuar usando o clube." O dia do vencimento é o dia seguinte ao `cicloFim`, como hoje.
- O atraso segue a regra de hoje. Passado o dia do vencimento, o contrato fica `em_atraso` e as sessões ficam bloqueadas.
- Vale o que for pago primeiro, o cartão em nova tentativa ou o Pix. O primeiro marca a cobrança como paga e reativa o contrato.
- Se o segundo pagamento chegar depois, ele é **estornado** no Mercado Pago. A dona recebe aviso, e o Pix que sobrou é cancelado. O estorno usa o saldo do salão no Mercado Pago, e é a forma de nunca cobrar duas vezes.

### Cancelar
- A dona cancela em Assinantes, como hoje. O contrato segue até o fim do ciclo pago, e a assinatura é cancelada no Mercado Pago **na hora**, para não haver nova cobrança.
- Se a assinatura for cancelada pelo lado do Mercado Pago, por exemplo depois de 3 meses pendente, o contrato é cancelado no fim do ciclo e a dona recebe aviso.

### Trocar para o cartão ou trocar de cartão
- Em Assinantes, "Enviar link do cartão" cria uma assinatura nova para o contrato e manda o `init_point` no WhatsApp da assinante.
- Quando a nova assinatura é autorizada, a antiga, se houver, é cancelada. A primeira cobrança da nova vale para a competência em aberto ou para a próxima, sem cobrar duas vezes o mesmo mês. A data em que a nova assinatura começa a cobrar é decidida na implementação.

## Dados

Uma migração nova, que vai para produção com backup e autorização antes do código:

- `clube_contratos`:
  - `forma_cobranca` (`pix` | `cartao`, padrão `pix`);
  - `assinatura_gateway_id` (id da preapproval);
  - `assinatura_status`.
- `clube_cobrancas`:
  - `pagamento_gateway_id`;
  - `motivo_recusa`.
  - A coluna `forma` ganha o valor `cartao_automatico`.
- A chave "Cobrar no cartão com renovação automática" do salão fica onde as configurações do clube ficarem melhor. Isso é decidido na implementação.

## Testes que precisam existir
- Adesão no cartão:
  - cria o contrato e a assinatura com o e-mail;
  - o pagamento aprovado ativa o contrato sem confirmação manual.
- Renovação:
  - o pagamento aprovado renova o ciclo;
  - a rotina não gera Pix para contrato no cartão antes do vencimento.
- Recusa:
  - o Pix sai uma vez só, no dia do vencimento;
  - o contrato entra em atraso pela regra de hoje.
- Cobrança dupla:
  - Pix pago e depois cartão aprovado: o cartão é estornado;
  - cartão aprovado e depois Pix: o Pix sobrando é cancelado ou estornado.
- Aviso repetido do Mercado Pago não paga duas vezes.
- Cancelar pela dona cancela a assinatura no Mercado Pago.
- Sem Mercado Pago conectado: nada do cartão aparece, e o fluxo do Pix fica idêntico.

## Fica a cargo de quem implementa
- Onde guardar a chave do salão e o texto exato das telas e do WhatsApp.
- Como casar cada pagamento autorizado do Mercado Pago com a competência. A regra é que paga a pendente mais antiga.
- O intervalo da conferência pela rotina, para quando o webhook não chega.
