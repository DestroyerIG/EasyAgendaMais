# Programa de embaixadores — etapa 1: candidatura e aprovação (design curto)

## Intenção
Captar pessoas do setor de beleza (donos de negócio, profissionais, influenciadores, educadores) que divulguem o EasyAgenda+ em troca de uso gratuito. A recompensa decidida é a **cortesia renovada por desempenho**: o plano grátis só renova se o embaixador trouxer **3 pagantes** no período. Esta etapa cria a porta de entrada: a candidatura e a aprovação no admin.

## Objetivos
- Página pública `/embaixadores` (landing, tema claro): o que ganha, como funciona, regras e formulário de candidatura.
- Card "Indique e ganhe" no painel do dono (`tenant_admin`), levando ao mesmo formulário com nome, e-mail, WhatsApp e cidade pré-preenchidos e o negócio vinculado.
- Aba `/admin/embaixadores`: Pendentes, Aprovados, Recusados; aprovar reserva o apelido; recusar exige motivo; pausar/encerrar um aprovado.
- Botão "Avisar no WhatsApp" (link `wa.me` com texto pronto) na candidatura aprovada ou recusada.
- Link "Seja embaixador" no rodapé público e rota no sitemap.

## Não objetivos (próximas etapas)
- Cortesia com prazo no admin (etapa 2).
- Captura do `?ref`, cookie de 60 dias, gravação no cadastro, cupom digitável e relatório (etapa 3).
- Login e painel do embaixador; mensagem automática de aprovação (etapas 3–4).

## Anti-objetivos
- Prometer na página ou no aviso um link de indicação que ainda não funciona.
- Formulário que aceita spam em massa ou apelidos repetidos.

## Abordagens
1. **Seguir o padrão do módulo de depoimentos** (escolhida): tabela própria em SQL cru, módulo `embaixadores` com rota pública + rota admin (`authMiddleware + requireAdmin`), limitador por IP e página admin com abas. Consistente com o código existente.
2. Guardar candidaturas como lead no CRM/WhatsApp: reaproveita telas, mas mistura clientes do negócio com parceiros da plataforma. Descartada.
3. Formulário externo (Google Forms): zero código, mas sem aprovação no admin e sem base para as etapas 2–3. Descartada.

## Design
- **Banco** (`embaixadores`, migração Prisma): `id`, `business_id?` (SET NULL), `nome`, `whatsapp`, `email`, `cidade`, `uf`, `perfil` (`dono|profissional|influenciador|educador|outro`), `segmento` (`barbearia|salao|nail|estetica|cilios_sobrancelhas|outro`), `rede_social?`, `seguidores?`, `plano_divulgacao`, `ja_usa` (bool), `apelido` (único, minúsculas `a-z0-9-`, 3–30), `aceitou_termos_em`, `status` (`pendente|aprovado|recusado|pausado|encerrado`), `motivo_recusa?`, `decidido_em?`, `decidido_por?`, `criado_em`, `atualizado_em`. Apelido único entre candidaturas não recusadas (índice parcial), para permitir nova tentativa após recusa.
- **Backend** `modules/embaixadores`: `POST /embaixadores/candidaturas` (público, limitador 5/15 min por IP, honeypot `site` que, se preenchido, responde sucesso sem gravar; aceita token opcional para vincular o negócio do dono logado), `GET /embaixadores/apelido/:apelido` (disponibilidade), `GET /embaixadores/meu` (dono: candidatura do seu negócio, para o card). Admin em `/admin/embaixadores`: listar por aba, aprovar, recusar (motivo), pausar, encerrar, reativar. Uma candidatura pendente por e-mail/WhatsApp.
- **Regras** puras e testadas: normalizar apelido, validar transições de status, montar texto do aviso no WhatsApp.
- **Frontend**: `/embaixadores` (componentes da landing, `PublicNavbar`/`PublicFooter`, `ForcedLight`), formulário com validação e checagem de apelido; card no dashboard que some depois de enviada a candidatura e passa a mostrar o status; `/admin/embaixadores` no molde de `/admin/depoimentos` + item no `AdminSidebar`.
- **Testes** (vitest): regras, service (duplicidade, honeypot, transições), rotas admin e componentes principais.

## Fica para quem implementa
Texto final da página e do aviso no WhatsApp; ícones; posição exata do card no dashboard; detalhes do BFF do Next para a rota pública.
