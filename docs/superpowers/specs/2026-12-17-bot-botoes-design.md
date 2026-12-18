# Botões clicáveis no robô do WhatsApp

## Objetivo

A cliente toca na opção em vez de digitar o número. Digitar continua funcionando em todas as etapas.

## Restrições

- Só a Evolution API 2.4 ou mais nova entrega botões e listas. A 2.3 responde 201 e a mensagem pode não chegar.
- A 2.4 ainda é pré-lançamento (2.4.0-rc2, testada em 2026-12-17). Produção usa a 2.4.0-rc2 desde 2026-12-18.
- O WhatsApp mostra no máximo 3 botões; acima disso é lista.

## Abordagens

1. **Texto numerado + opções estruturadas em cada etapa (escolhida).** O texto é a reserva e nada muda para quem não tem botões.
2. Ler os números do texto pronto e gerar os botões dele. Menos código, mas quebra quando o negócio personaliza a mensagem.
3. Reescrever o fluxo em torno de botões. Mais limpo no fim, com risco alto para um fluxo que já funciona.

## Como funciona

| Etapa | Formato |
|---|---|
| Menu, serviços, profissionais, datas, horários, escolha do agendamento | lista |
| Ver serviços, informativos, remarcar/cancelar, lista de espera | até 3 botões |
| Link de pagamento do sinal | botão "Pagar sinal", com o link também no texto |
| Nome, código Pix do sinal | texto |

- Horários vão numa lista única, em seções Manhã, Tarde e Noite, sem pergunta de período antes.
- O id de cada opção é `ea:<código>:<número>`. O código é calculado da sessão (id, etapa e dados) e não é gravado.
- Toque com código diferente do atual não escolhe nada: avisa e repete a pergunta. Sem conversa aberta, avisa e reabre o menu.
- Toque do robô nunca é SAIR/VOLTAR nem resposta de lembrete.
- A central de conversas mostra o texto da opção.

O código Pix não ganha botão de copiar: em teste de 2026-12-17 a mensagem apareceu no Web, mas não no iPhone, e mesmo assim constou como entregue.

## Quando vai em texto

- Simulador, ou `WHATSAPP_BOTOES_DESLIGADOS=true` no backend (chave geral, vazia por padrão). Fora isso, os botões valem para todos os negócios desde 2026-12-18.
- Evolution anterior à 2.4 ou sem resposta em `GET /` (resultado guardado por 10 minutos).
- Mais de 10 opções numa lista (`MAX_OPCOES_LISTA`) ou corpo acima de 1024 caracteres.
- A Evolution recusou o envio. Em timeout o texto não é mandado, para não duplicar a pergunta.

A lista de 48 horários funcionou no iPhone, e o limite subiu para 48 opções mais o "Voltar ao menu". Os botões foram testados no negócio piloto antes de valer para todos.

## Fora do escopo

Botões em lembretes e avaliação, opção no painel e um segundo servidor Evolution para um negócio piloto.
