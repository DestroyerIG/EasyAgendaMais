# Lista de espera pela própria cliente (design)

## Intenção
Hoje só o painel inscreve alguém na lista de espera. Quem encontra o dia cheio no link de agendamento ou no robô precisa avisar por conta própria, e o pedido se perde. A cliente passa a se inscrever sozinha nos dois canais.

## Objetivos
- Link: botão "Me avise se abrir vaga" quando o dia tem atendimento e todos os horários estão ocupados. Pede nome, WhatsApp e período.
- Robô: depois da mensagem de agenda cheia, `1` entra na lista, `2` escolhe outra data, `0` volta ao menu.
- A inscrição vale para o serviço, o profissional e o dia escolhidos, e o negócio recebe uma notificação.

## Não objetivos
- Mudar a automação "Lista de espera" ou ligá-la por padrão.
- Opção na remarcação pelo robô, em dia fechado ou com a agenda pausada.
- Cliente sair da lista sozinha.

## Anti-objetivos
- Prometer aviso automático: com a automação desligada, quem oferece a vaga é a profissional.
- Gravar consentimento de lembretes e novidades por causa da inscrição.
- Inscrição duplicada quando a cliente repete o pedido.

## Abordagens
1. **Inscrição direta em `waitlist_entries` pelos dois canais** (escolhida): reaproveita painel e automação, sem migração.
2. Levar a cliente a uma conversa de WhatsApp com mensagem pronta: a inscrição continuaria manual. Descartada.

## Design
- `waitlistService.inscreverCliente` é o ponto único. Com inscrição ativa igual (cliente, serviço, profissional e data), ela volta a `aguardando` com o período novo, sem criar outra nem notificar de novo.
- `POST /public/:slug/lista-espera` confere no servidor: conta ativa, serviço e profissional do negócio, data não passada, dia com atendimento (400) e sem horário livre (409). Limite de 5 pedidos a cada 15 minutos por IP. A resposta não diz se o telefone já era cliente.
- No 409, a página mostra a mensagem e recarrega os horários.
- Robô: passo novo `waitlist_offer`, período `qualquer`. Se o dia de hoje só não tem mais horário porque o expediente acabou, a opção não aparece. O simulador não grava.
- Textos do robô editáveis: `waitlist_options_message`, `waitlist_joined_message` e `waitlist_failed_message`.
- Notificação de tipo `lista_espera`, com link para o dia na agenda.
