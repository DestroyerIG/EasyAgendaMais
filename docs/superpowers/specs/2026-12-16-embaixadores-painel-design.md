# Programa de embaixadores — etapa 4: painel do embaixador (design)

## Intenção
A pessoa aprovada como embaixadora acompanha sozinha o próprio resultado e encontra o link e o material para divulgar, sem depender de mensagem do suporte. A maioria dos embaixadores esperados é dona de negócio.

## Objetivos
- Página "Embaixador" dentro do painel que já existe, com link, código, progresso da cortesia e totais.
- Kit de divulgação: textos prontos com o link e o código da pessoa, 4 posts e 2 stories para baixar.
- O card da tela Hoje mostra o progresso e leva à página.
- Quem foi aprovado sem ter conta sabe como criar uma.

## Não objetivos
- Login ou área separada para embaixadores.
- Renovação automática da cortesia: a decisão continua no admin.
- Imagem com código ou QR code da pessoa (evolução possível, com as mesmas artes).
- Trocar as imagens pelo admin: elas ficam no site e mudam por PR.
- Aviso automático ao bater a meta, por e-mail ou WhatsApp.

## Anti-objetivos
- O embaixador conseguir identificar quem indicou ou quem não pagou.
- O painel prometer uma renovação que ainda depende do admin.
- Falha do programa de embaixadores atrapalhar a tela Hoje ou o menu.

## Abordagens
**Onde entra**
1. **Na conta que já existe** (escolhida): aproveita login, permissões e a ligação com o negócio que recebe a cortesia. Influenciador sem negócio precisa criar uma conta, o que a cortesia já exigia.
2. Área separada com link de acesso por e-mail: melhor para quem não usa o sistema, mas cria um segundo login para construir e proteger. Descartada.

**Material**
1. Só textos: não depende de arte. Descartada, porque as artes do Instagram já dão a base.
2. **Textos e artes iguais para todos** (escolhida).
3. Artes com o código da pessoa: mais impacto e mais trabalho. Fica para depois.

## Design

### Quem vê
- Só a dona da conta (`tenant_admin`), com candidatura **aprovada** ou **pausada** ligada ao negócio ou, sem ligação, com o mesmo e-mail da conta. Havendo mais de uma candidatura, vale a aprovada ou pausada, não a mais recente.
- Aprovada: página completa.
- Pausada: números, com o aviso "Sua participação está pausada: o link não conta novas indicações". Sem link, código nem material.
- Demais casos: a página mostra o convite "Indique e ganhe" ou a situação atual, como o card de hoje.
- A página segue as regras de acesso do painel: conta bloqueada por falta de pagamento também não a abre. O link continua valendo e está no e-mail de aprovação.

### Dados
- Uma rota nova, só de leitura, para a dona: devolve situação, apelido, link, totais (cadastros e pagantes) e o progresso do período. Usa o cálculo que o admin já usa, para os dois verem os mesmos números.
- A identidade vem da sessão. A rota não aceita id de embaixador.
- **Sem lista de indicados.** A seção 10 da Política de Privacidade diz que só a equipe vê quais negócios foram indicados e que o embaixador não recebe os dados deles. Uma lista com data e situação, mesmo sem nome, deixaria reconhecer quem não pagou.
- Sem migração: nada muda no banco.

### Página `/dashboard/embaixador`
1. **Link e código**, com "Copiar link" e "Enviar no WhatsApp" (abre o WhatsApp com a mensagem pronta, sem destinatário).
2. **Cortesia**, conforme o caso:
   - com prazo: "Cortesia até {data}", "{n} de 3 pagantes", barra e "Falta(m) {n} para poder renovar";
   - meta batida: "Meta batida! A equipe do EasyAgenda+ vai analisar a renovação";
   - já renovada: "Renovada até {data}";
   - período encerrado: "Período encerrado em {data}", com o resultado;
   - sem prazo: "Cortesia sem prazo", sem meta;
   - sem cortesia: "Sua cortesia ainda não foi ativada. Fale com o suporte".
3. **Totais:** cadastros e pagantes desde o início.
4. **Como conta:** 60 dias do link, 30% para o indicado em Solo e Equipe, pagante é quem paga a primeira mensalidade, indicar o próprio negócio não conta.
5. **Material de divulgação.**

### Material
- **Textos:** mensagem para WhatsApp, legenda para post e texto para story, com link e código já preenchidos e botão de copiar. Percentual e meta vêm das constantes do programa, sem número solto no texto.
- **Artes:** 4 posts 4:5 (agenda online, robô do WhatsApp, caixa, segmentos) e 2 stories 9:16 (apresentação e 30% na primeira mensalidade), feitos a partir do projeto dos posts do Instagram. Miniatura, nome e "Baixar".
- Chamada "Peça meu código e ganhe 30% na primeira mensalidade". Nos stories, espaço livre para a figurinha de link.
- Sem preço, sem promessa de resultado, poucos emojis e imagens do setor de beleza todo, não só de barbearia.
- A arte com 30% depende do percentual atual: mudar o percentual exige refazê-la. O aviso fica ao lado da constante.
- **As artes só entram depois de aprovadas pelo dono.** Aprovadas em 2026-12-16.
- Textos e artes são inspirações, não obrigação: a página incentiva o embaixador a usar as próprias fotos.

### Menu e tela Hoje
- Item "Embaixador" no menu lateral e em "Mais" no celular, só para quem está aprovado ou pausado. Se a consulta falhar, o item não aparece e o resto do menu segue igual.
- O card da tela Hoje, para aprovado, mostra o progresso em uma linha e "Ver meu painel". Os outros estados ficam como estão.

### E-mail de aprovação
- Ganha um parágrafo: o resultado aparece em "Embaixador" no painel; quem ainda não tem conta cria uma com o mesmo e-mail da candidatura.
- O texto do botão "Avisar no WhatsApp" no admin ganha a mesma orientação.

### Textos públicos
- Seção 10 de `/privacidade`: acrescenta que o embaixador vê só os totais de cadastros e pagantes.
- `/embaixadores`: cita o painel e o material de divulgação.

## Testes
Rota (aprovado, pausado, recusado, sem candidatura, e-mail igual sem ligação, duas candidaturas, outro papel que não a dona); nenhuma informação de indicado na resposta; cada estado da cortesia na página; copiar com e sem permissão do navegador; menu com e sem embaixador e com falha na consulta; textos com link e código certos; existência de cada arte listada.

## Publicação
Sem migração. Vai por branch e PR; o merge publica o sistema e só acontece a pedido.

## Fica para quem implementa
Nome da rota, ícone do menu (dentro do subconjunto de ícones do site), posição dos blocos, textos finais dentro destas regras e formato dos arquivos de imagem.
