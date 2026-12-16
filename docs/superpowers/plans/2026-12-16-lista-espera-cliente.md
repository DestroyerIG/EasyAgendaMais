# Lista de espera pela própria cliente: plano

**Goal:** a cliente entra sozinha na lista de espera pelo link público e pelo robô.

**Architecture:** um serviço único de inscrição (`waitlistService.inscreverCliente`), usado pela rota pública e pelo robô. Sem migração.

**Tech Stack:** Express, Prisma, Zod, Vitest; Next.js, Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-16-lista-espera-cliente-design.md`

## Review Focus
- Pedido repetido não duplica nem notifica de novo.
- Vaga aberta entre ver o dia cheio e enviar: 409, e a página mostra os horários.
- Texto "sem horários" editado pela dona, com ou sem a linha do `0`: a opção de voltar aparece uma vez só.
- Dia cheio durante a escolha do horário no robô também oferece a lista.
- Simulador não grava.

## Tarefas
- [x] 1. Serviço: `inscreverCliente(businessId, { clientId, clientName, serviceId, serviceName, professionalId, desiredDate, period })` em `waitlist.service.ts`; `reativarIgual` no repositório; tipo de notificação `lista_espera` no backend e no painel. Teste: `waitlist.test.ts`.
- [x] 2. Rota pública: `EntrarListaEsperaSchema`, `publicBookingService.entrarNaListaDeEspera`, rota com limite. Teste: `publicBookingListaEspera.test.ts`.
- [x] 3. Página: `EntrarListaEspera.tsx`, usado por `EscolhaHorario` no dia cheio. Teste: `PublicBookingFlow.test.tsx`.
- [x] 4. Robô: passo `waitlist_offer` e três textos editáveis. Teste: `whatsappFlowService.test.ts`.
- [x] 5. Documentação (`FUNCIONALIDADES.md`, `API_DOCS.md`, `WHATSAPP_BOT.md`) e conferência: typecheck e testes dos dois lados.
