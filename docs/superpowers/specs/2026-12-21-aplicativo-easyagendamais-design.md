# Aplicativo EasyAgenda+ para Android

Situação: desenho aprovado em 21/12/2026. Este documento aguarda revisão. Nada foi implementado.

## Contexto
O EasyAgenda+ funciona hoje no navegador. A profissional tem um PWA em `/bancada`, com notificações, mas sem dados offline. A dona e a recepção usam o painel, que se adapta ao celular.

O objetivo é publicar um aplicativo no Google Play com boa estabilidade, fluidez e rapidez, no mesmo sistema e com os mesmos dados do site.

## Decisões do dono
1. **Um aplicativo só**, com telas conforme o login: dona e recepção, ou profissional.
2. **Todas as funções do painel entram**, menos o cadastro de conta.
3. **O app da dona vale em todos os planos.** O da profissional continua nos planos Equipe e Salão.
4. **A assinatura do EasyAgenda+ é só consulta no app.** Pagar e trocar de plano ficam no site.
5. **Base em Expo**, usando o backend atual.

## Objetivos
- O uso diário (agenda, comanda, clientes) é rápido e fluido também em celulares simples.
- A última agenda carregada pode ser consultada sem internet.
- As notificações chegam com o app fechado.
- O que muda no app aparece no site, e vice-versa.

## Fora do escopo
- Cadastro de conta nova.
- Venda, troca ou pagamento do plano dentro do app.
- SuperAdmin (`/admin`) e páginas da cliente final (agendamento público, adesão ao clube, avaliação).
- Gravar ou cobrar sem internet.
- Publicação na App Store. A base escolhida permite fazer isso depois.

## O que o projeto não pode virar
- Um segundo sistema, com regras próprias de comissão, caixa, horários ou permissões.
- Um site dentro de uma moldura de aplicativo.
- Um app que pare de funcionar porque o backend mudou.

## Caminhos avaliados

| Caminho | A favor | Contra |
|---|---|---|
| **Expo / React Native (escolhido)** | Telas nativas, TypeScript, dados salvos no aparelho, serve para iPhone depois | As telas precisam ser refeitas |
| PWA na loja (TWA) | Menor esforço, uma só base de telas | Fluidez e limites do site; sem dados offline hoje |
| Capacitor | Acesso a recursos nativos | O site depende do servidor Next.js (rotas `/api` e cookies), então o ganho sobre o TWA seria pequeno |

O Expo foi escolhido porque a prioridade é estabilidade, fluidez e rapidez.

## Telas

### Dona e recepção
Barra inferior: **Hoje · Agenda · [+] · Clientes · Mais**. Busca e sino no topo.

```
┌──────────────────────────────┐
│ Studio Aurora        🔍  🔔  │
│ Faturamento      Ocupação    │
│ Próxima: Ana, 14:00 [Iniciar]│
│ Pendências: 2 sinais Pix     │
├──────────────────────────────┤
│ Hoje  Agenda  [+] Clientes ☰ │
└──────────────────────────────┘
```

- **Hoje:** faturamento, ocupação, próximo atendimento, pendências e "Termine de configurar".
- **Agenda:** por dia e profissional, detalhes, status, remarcar, cancelar, sinais a confirmar e lista de espera.
- **[+]:** novo agendamento ou nova cliente.
- **Clientes:** busca, fases, etiquetas, ficha técnica, fotos (câmera ou galeria), consentimento e histórico.
- **Comanda:** aberta pelo agendamento, com produtos, desconto, gorjeta, clube e cobrança do saldo por Pix, maquininha ou link.
- **Mais:** Caixa, Clube e pacotes, WhatsApp, Relatórios, Comissões, Minha página, Ajustes e Meu plano.

A recepção mantém as permissões atuais. A dona que trabalha sozinha atende pela própria conta, sem segundo login.

### Profissional
Barra inferior: **Agenda · Clientes · [+] · Atendimento · Números**, com as funções atuais do `/bancada`: iniciar, reagendar e cancelar os atendimentos dela, avisar indisponibilidade e conectar o Google Agenda. A chave "A profissional cobra no app" continua valendo.

### Meu plano
- Mostra plano, situação, vencimento e recursos liberados. Não tem preço, oferta, botão ou link de pagamento.
- **Carência:** faixa com os dias restantes e as mesmas restrições do site.
- **Conta bloqueada:** aviso de que a conta precisa ser regularizada, "Já regularizei" para atualizar e o backup dos dados.
- **Recurso de outro plano:** "Não incluído no seu plano".
- Outros textos que hoje levam à cobrança (convite do cartão, comparar planos, avisos do sino) não podem levar a pagamento no app.

### Entrada
- E-mail e senha, ou Google (dona).
- Google sem conta: aviso de que não há conta com aquele e-mail. O app não cria a conta.
- O convite da profissional continua abrindo no site, onde ela cria a senha.
- Conta nova que ainda não terminou a configuração inicial: até a etapa 4, o app orienta a concluir no site. Depois, a configuração é feita no app.

## Comportamento
- **Abertura:** mostra os últimos dados salvos, com o horário da atualização, e busca os novos em seguida.
- **Sem internet:** só consulta. Botões que gravam ficam desabilitados, com explicação.
- **Falha ao gravar:** o app não repete sozinho agendamento, comanda ou cobrança. Ele consulta a situação antes de permitir nova tentativa.
- **Dados salvos:** o mínimo para consultar a agenda, guardado com proteção. Sair da conta ou trocar de usuário apaga tudo.
- **Desbloqueio:** digital ou rosto, opcional.
- **Segmento:** os termos (barbeiro, nail designer etc.) vêm do backend, como no site.
- **Aparência:** segue `docs/design/DESIGN.md`, com modo claro e escuro.

## Arquitetura

```
App (Expo) ──► Backend atual (/api/v1) ──► Postgres
Site (Next) ──►        │
                       ├──► Web Push (navegador)
                       └──► Firebase (celular)
```

- O app fica na pasta `mobile/` deste repositório e fala direto com a API, sem passar pelo servidor do site.
- As regras ficam só no backend. O app mostra os dados e envia ações.
- Os tokens ficam no armazenamento seguro do Android, nunca junto dos dados salvos.
- Identificador sugerido: `br.com.easyagendamais.app`. Não pode ser trocado depois da publicação.

### Por que Firebase
O Firebase Cloud Messaging (FCM) é o serviço de entrega de notificações do Google para Android. O sistema mantém uma conexão única para todos os apps, por isso o aviso chega com o app fechado sem manter uma conexão própria. O Web Push atual depende do navegador e não atende um app nativo.

O Firebase só entrega o aviso. Banco, login e regras continuam na VPS. O texto da notificação passa pelo serviço do Google, então não deve levar dados sensíveis, como alergias ou ficha técnica.

## Mudanças no backend

| Área | Hoje | Mudança |
|---|---|---|
| Sessão | Aceita token no cabeçalho e renovação pelo corpo do pedido | Usar no app sem cookies |
| Renovação | O token anterior é revogado a cada renovação | Tolerar a perda da resposta em rede móvel, para não derrubar o login |
| Google | Fluxo guardado em cookies do site | Fluxo próprio para o app |
| Notificações | `push_inscricoes`, só Web Push | Registrar celulares e enviar pelo Firebase; remover o registro ao sair |
| Mercado Pago e Google Agenda | A autorização volta para o site | Voltar para o app quando começou nele |
| Limite de pedidos | 120 por minuto, por negócio ou IP | Confirmar qual chave vale na prática; redes móveis compartilham IP |
| Versões | Não existe controle | Informar a versão mínima aceita do app |
| Exclusão de conta | Só o SuperAdmin exclui o negócio | Pedido no app e em página do site |

As mudanças na API devem ser compatíveis com versões anteriores do app: acrescentar campos é seguro, enquanto remover ou renomear exige subir a versão mínima antes. O deploy não roda migrações: elas são aplicadas à mão antes do código (`DEPLOY.md`).

## Regras do Google Play
- **Assinatura:** o app funciona como consulta de um serviço pago em outro lugar, o que a política permite. Não pode ter link que leve a outro pagamento do plano. Cobrar da cliente final um serviço presencial fica fora do sistema de cobrança do Google.
- **Exclusão de conta:** a obrigação vale para apps que permitem criar conta. O recurso entra de qualquer forma, por segurança na análise e pela LGPD.
- **Teste fechado:** contas pessoais criadas após 13/11/2023 precisam de 12 testadores por 14 dias seguidos.
- **Versão do Android:** alvo mínimo Android 16 (API 36) para apps novos.
- **Análise:** fornecer uma conta de demonstração, preencher a segurança dos dados e atualizar a política de privacidade.

Conferir de novo antes do envio, porque as regras mudam. Fontes consultadas em 21/12/2026: [pagamentos](https://support.google.com/googleplay/android-developer/answer/9858738), [dúvidas sobre pagamentos](https://support.google.com/googleplay/android-developer/answer/10281818), [exclusão de conta](https://support.google.com/googleplay/android-developer/answer/13327111), [testes](https://support.google.com/googleplay/android-developer/answer/14151465), [versão do Android](https://support.google.com/googleplay/android-developer/answer/11926878).

## Etapas
Cada etapa tem plano próprio, passa por teste fechado e só então libera a seguinte.

1. **Uso diário:** login, notificações, Hoje, Agenda, Clientes, Comanda, telas da profissional, Meu plano, versão mínima e monitoramento de falhas.
2. **Dinheiro:** Caixa, Clube e pacotes, Relatórios e Comissões.
3. **WhatsApp:** Hora de voltar, Automações, Campanhas, Conversas, Robô e Conexão.
4. **Configuração:** Minha página, Ajustes, Recebimentos, configuração inicial, exclusão de conta e as funções restantes do painel, como o programa de embaixadores.

Antes da publicação aberta, comparar o app com `docs/FUNCIONALIDADES.md` e com o menu do site no momento. A publicação é gradual, começando por uma parte dos usuários.

## Critérios de aceite
Metas propostas, medidas em um celular Android simples e com dados reais de teste:
- Agenda salva visível em até 2 segundos após abrir o app.
- Rolagem da agenda e da lista de clientes sem travadas perceptíveis.
- Pelo menos 99,5% das sessões sem falha no teste fechado.
- Nenhum agendamento, comanda ou cobrança duplicado por queda de rede.
- Cada papel e plano vê no app o mesmo que pode ver no site.
- Nenhuma tela leva ao pagamento da assinatura.

## Riscos

| Risco | Como reduzir |
|---|---|
| Escopo grande | Quatro etapas, cada uma testada |
| Servidor único fora do ar | Consulta salva no aparelho e monitoramento externo |
| Celulares simples | Medir neles desde a etapa 1 |
| Site e app divergirem | Regras só no backend |
| Recusa na análise do Google | Teste fechado cedo e conferência das regras |

## Depende do dono
- Abrir a conta no Google Play. Com CNPJ, a recomendação é conta de organização.
- Confirmar o identificador `br.com.easyagendamais.app` antes do primeiro envio.
- Indicar testadoras e testadores de segmentos diferentes.
- Aprovar ícone, capturas de tela e textos da loja.
- Definir, antes da etapa 4, o prazo da exclusão de conta e quais registros precisam ser guardados, com orientação jurídica ou contábil.

## Fica para o plano técnico
Bibliotecas de navegação, cache e monitoramento; formato do registro dos celulares; divisão dos componentes; processo de geração e assinatura do app.
