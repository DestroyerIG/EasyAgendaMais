# Importação de clientes por planilha — desenho

## Por quê

O salão que chega ao EasyAgenda+ já tem clientes: numa planilha do Excel ou num sistema concorrente (AppBarber, Trinks e outros). Cadastrar um por um afasta quem quer trocar de sistema. A importação deixa a dona trazer a lista inteira de uma vez, do jeito que o arquivo veio.

## Objetivos

- A dona sobe um arquivo Excel (.xlsx ou .xls) ou CSV e as clientes entram no cadastro do salão.
- Funciona com qualquer formato de coluna: o sistema reconhece os nomes comuns e a dona confere e corrige antes de gravar.
- Antes de gravar, a dona vê uma prévia: quantas entram, quantas já existem e quantas têm problema, com o motivo.
- Subir a mesma planilha de novo não duplica ninguém.
- Quem chega pela importação fica quieta: não recebe mensagem automática até agendar ou até a dona decidir falar com ela.

## Fora do escopo

- Importar agendamentos, histórico de atendimentos, pacotes, saldo ou valores gastos para os relatórios.
- Importar profissionais e serviços.
- Integração direta com AppBarber ou Trinks (pela API deles): só pelo arquivo exportado.
- Mesclar clientes que já estão duplicadas no cadastro.

## O que não pode acontecer

- Mensagem de WhatsApp em massa para quem acabou de ser importada.
- Apagar ou trocar dados que o salão já tem de uma cliente.
- A mesma cliente (mesmo telefone) entrar duas vezes.
- Um arquivo grande ou malformado derrubar ou pesar na VPS (8 GB divididos com banco e WhatsApp).

## Formatos de origem

Não há documentação pública do formato de exportação do AppBarber nem do Trinks (busca feita em 2026-12-24), e o dono não tem um arquivo de exemplo. Por isso a importação não depende de layout fixo: reconhece colunas pelo nome e a dona confirma. Quando o primeiro salão vier de um desses sistemas, os nomes das colunas dele entram na lista de reconhecimento.

O arquivo que o próprio EasyAgenda+ exporta (Nome, Telefone, E-mail, Aniversário, Cadastrada em) é reconhecido sem ajuste.

## Abordagens consideradas

- **A. Ler a planilha no navegador (escolhida pelo dono).** O site abre o arquivo e manda ao servidor só as linhas, como texto. O servidor valida tudo, monta a prévia e grava. O arquivo não sobe para a VPS. Custo: uma biblioteca de leitura de Excel no site, carregada só na tela de importação.
- **B. Subir o arquivo para o servidor ler.** Mais simples no site, mas a VPS passa a abrir arquivos de Excel de qualquer tamanho, no mesmo lugar onde estão o banco e o WhatsApp.
- **Só CSV ("salve como CSV antes").** Descartada: é a parte em que a dona mais erra, e a ideia é subir o arquivo do jeito que veio.

## Como funciona

### Quem e onde

- Botão "Importar planilha" na tela de Clientes, só para a dona (tenant_admin). *(decisão minha: importação em massa é decisão do dono do salão, como as outras ações de configuração.)*
- Em todos os planos. Não há limite de clientes por plano hoje.

### Passo 1 — escolher o arquivo

- Aceita .xlsx, .xls e .csv (separador vírgula ou ponto e vírgula; codificação UTF-8 ou Windows-1252, o padrão do Excel brasileiro).
- Lê a primeira aba que tiver dados. A primeira linha com conteúdo é o cabeçalho.
- Limite: 5.000 linhas por arquivo e arquivo de até 10 MB. Acima disso, a dona divide a planilha. *(decisão minha: cobre um salão grande e mantém a prévia rápida.)*
- Linhas totalmente vazias são ignoradas.

### Passo 2 — conferir as colunas

O sistema sugere qual coluna é qual campo, pelo nome do cabeçalho (sem acento, sem diferença de maiúscula):

| Campo | Nomes reconhecidos (exemplos) |
|---|---|
| Nome (obrigatório) | nome, cliente, nome do cliente, nome completo |
| Telefone (obrigatório) | telefone, celular, whatsapp, fone, contato, telefone 1 |
| E-mail | e-mail, email |
| Aniversário | aniversário, nascimento, data de nascimento, data nasc |
| Endereço | endereço, rua, logradouro |
| Observações | observação, observações, obs, anotações |

- Planilha com nome e sobrenome em colunas separadas: a dona pode marcar as duas como "Nome", e elas são juntadas.
- A dona vê as 5 primeiras linhas e, para cada coluna, escolhe o campo ou "Não importar".
- **Colunas extras** que não têm campo (ex.: "Total gasto", "Última visita") podem ir para as observações: a dona marca "Juntar nas observações", e entram como "Total gasto: R$ 350,00", uma por linha.
- Sem uma coluna de nome e uma de telefone, não avança.

### Passo 3 — prévia

O site manda as linhas (já com as colunas escolhidas) ao servidor, em lotes. O servidor responde, sem gravar nada:

- **Novas:** vão ser cadastradas.
- **Já existem:** o telefone já está no salão (também quando a cliente está inativa; ela não é reativada). *(decisão minha.)* Nada é trocado; só os campos vazios da cliente existente são completados (e-mail, aniversário, endereço; observações vindas da planilha são acrescentadas ao final das existentes).
- **Repetidas na planilha:** o mesmo telefone aparece mais de uma vez; vale a primeira linha.
- **Com problema:** não entram, com o motivo por linha: "sem nome", "sem telefone", "telefone inválido", "e-mail inválido", "data de aniversário inválida" (nos casos de e-mail e aniversário a dona pode escolher importar mesmo assim, deixando o campo vazio; sem telefone válido a cliente não entra).

A dona pode baixar a lista "com problema" como planilha, para corrigir e subir de novo.

### Passo 4 — importar

- A dona confirma; o servidor grava em lotes e responde com o resumo final (cadastradas, completadas, com problema).
- Cada cliente nova fica ligada ao registro desta importação.
- Se cair no meio (conexão, servidor), subir de novo continua de onde parou, porque o telefone já gravado conta como "já existe".

### Telefone

- O telefone é normalizado como o resto do sistema faz para o WhatsApp (`normalizePhone`: só dígitos, com 55 na frente quando vier com 10 ou 11 dígitos).
- A comparação com as clientes já cadastradas é pelo telefone normalizado dos dois lados, porque o cadastro antigo pode ter telefones gravados com máscara.
- Excel costuma transformar telefone em número (perdendo o zero ou mostrando em notação científica): a leitura pega o texto da célula como aparece na planilha.

### Datas

- Aniversário aceita dd/mm/aaaa, dd/mm/aa, dd-mm-aaaa, aaaa-mm-dd e a data nativa do Excel. Ano com dois dígitos: até o ano atual vira 20xx, acima vira 19xx.
- Sem ano (dd/mm): o cadastro manual hoje só aceita data completa, então o campo fica vazio e a linha vai para "com problema" com o motivo "aniversário sem ano" (a dona pode importar mesmo assim, sem o aniversário).

### Desfazer

- Na tela de Clientes, a última importação aparece com "Desfazer esta importação" por 7 dias. Remove só as clientes criadas por ela que ainda não têm nenhum agendamento, comanda, contrato de clube ou mensagem enviada; as que já têm, ficam (e a tela diz quantas ficaram). Campos completados em clientes que já existiam não são desfeitos. *(decisão minha: rede de segurança para a coluna trocada, como nome no lugar do telefone.)*

### Clientes importadas ficam quietas

Uma cliente importada é "importada e ainda não agendou" enquanto não tiver nenhum agendamento.

- **Aniversário (rotina diária):** não recebe.
- **Retorno:** já não recebe, porque a mensagem depende de um atendimento anterior no EasyAgenda+ (o construtor confirma na consulta).
- **Campanhas:** os segmentos atuais ("todas", "aniversariantes" e os outros) não incluem quem foi importada e ainda não agendou. Novo segmento **"Clientes importadas que ainda não agendaram"**, para quando a dona decidir falar com elas (ex.: "Mudamos de sistema, agende por aqui"). *(decisão minha: segmento próprio deixa claro para a dona quem ela vai atingir.)*
- **Mensagens ligadas a agendamento** (confirmação, lembrete, avaliação…): funcionam normalmente, porque só existem depois de ela agendar.
- Mensagem enviada à mão pela dona (pelo painel ou pelo celular): funciona normalmente.

## Dados

- Nova tabela de importações: salão, quem importou, quando, nome do arquivo, totais (novas, completadas, com problema) e quando foi desfeita.
- Na cliente: referência à importação que a criou (vazia para quem foi cadastrada de outro jeito). A migração só acrescenta.

## Segurança e limites

- O servidor valida tudo de novo; não confia no que o site mandou (tamanho dos campos, formato, limite de linhas, salão da sessão).
- Lotes de até 500 linhas por chamada; o limite de linhas vale também no servidor.
- Nenhum dado da planilha vai para os registros (log), só contagens.
- A biblioteca de leitura de Excel é carregada só na tela de importação.

## O que fica para o construtor

- Escolher a biblioteca de leitura de Excel no site (precisa ler .xls antigo e .xlsx; atenção às versões com falha de segurança conhecida no npm).
- O desenho das telas, seguindo os componentes já usados no painel.
- Como guardar o mapeamento das colunas entre o passo 2 e o 4 (no próprio site é suficiente).
- Texto das mensagens de erro e da tela, em português simples.

## Pronto quando

- Uma planilha do Excel com colunas de nomes variados é importada, com a dona conferindo as colunas.
- Subir a mesma planilha duas vezes não cria ninguém na segunda.
- Nenhuma importada recebe aniversário ou campanha (fora do segmento novo) antes de agendar.
- Desfazer remove só quem não tem movimento.
