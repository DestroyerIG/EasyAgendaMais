# Embaixadores: grátis enquanto houver 3 indicados ativos — design

## Intenção
Hoje a cortesia só é renovada, à mão, para quem traz 3 pagantes **novos** por período. É pesado para um negócio pequeno e difícil de explicar. Regra nova: **com 3 indicados com a assinatura em dia, o embaixador não paga**, sem prazo final e sem precisar trazer mais ninguém.

## Fora desta etapa
Comissão em dinheiro (próxima etapa, a partir do 4º ativo), níveis, WhatsApp automático, troca automática do plano da cortesia.

## Regras
1. **Começo:** ao aprovar, o admin concede a cortesia como hoje. O prazo sugerido passa a ser 3 meses; 1, 6, 12 e "sem prazo" continuam.
2. **Indicado ativo** é o que cumpre tudo:
   - indicação válida (autoindicação não conta);
   - já pagou uma mensalidade que não foi estornada;
   - conta em dia agora: não está em atraso, cancelada nem bloqueada pelo admin;
   - não está em cortesia.

   Quem cancelou conta até o fim do mês pago.
3. **Conquista:** com 3 ativos, a gratuidade passa a ser automática e o fim da cortesia avança sozinho.
4. **Tolerância:** quem já conquistou e fica com menos de 3 tem 30 dias, contados do dia em que a rotina percebe a queda. Nunca termina antes do prazo que o admin concedeu.
5. **Repôs:** com 3 de novo dentro do prazo, a tolerância é apagada. Uma nova queda dá 30 dias novos.
6. **Não repôs:** a cortesia vence e a conta volta ao fluxo normal, como hoje. No cartão, a cobrança cai 2 dias depois do último dia grátis, para a rotina do dia seguinte ainda reconhecer quem repôs no último dia.
7. **Nunca chegou a 3:** a cortesia inicial acaba no prazo, sem tolerância.
8. **Volta:** quem perdeu a gratuidade (ou não chegou a 3 no prazo) e passa a ter 3 ativos recebe a cortesia de novo, no mesmo plano, sem perder dias já pagos. Não volta sozinha se:
   - o admin encerrou a última cortesia;
   - o embaixador assina hoje um plano maior que o da cortesia (o admin decide);
   - o negócio está bloqueado ou nunca teve cortesia.
9. **Pausado ou encerrado no programa:** a gratuidade para de avançar e acaba na data já marcada (de 30 a 61 dias). Para cortar na hora, o admin usa "Encerrar cortesia".
10. **Cortesia sem prazo** e cortesia de quem não é embaixador não são tocadas.

## Avisos por e-mail
- **Conquistou ou voltou:** "Seu EasyAgenda+ está grátis enquanto você tiver 3 indicados ativos."
- **Faltam indicados:** quantos estão ativos e a data limite. Só sai se a queda durar 3 dias, para um Pix pago com um dia de atraso não gerar alarme. Os 30 dias contam desde a queda.
- **Terminou:** a gratuidade acabou, o que acontece com a cobrança e que ela volta com 3 ativos.

Falha no e-mail não desfaz nada: tenta de novo no dia seguinte.

## Telas
- **Painel do embaixador:** "3 de 3 ativos" e "Grátis enquanto você tiver 3 indicados ativos"; na tolerância, "Reponha até 09/08/2027". Só totais, nunca quem são os indicados.
- **Tela Hoje e planos:** a faixa de "dias restantes" não aparece com a gratuidade automática em dia.
- **Admin:** ativos, situação (inicial, automática, repor até, terminou) e se cada indicado está ativo. Some o botão "Pode renovar". Quem tem 3 ativos e depende de decisão aparece como "3 ativos: conceder cortesia".
- **Página pública, e-mails e mensagem de aprovação:** trocam a regra antiga pela nova.
- **Privacidade:** o embaixador passa a ver também o total de indicados **ativos**; o texto precisa dizer isso.

## Abordagens
- **A. Data de fim que avança (escolhida).** A cortesia continua tendo `fim`, sempre de 30 a 61 dias à frente enquanto houver 3 ativos. Reaproveita vencimento, bloqueio e adiamento da cobrança que já existem. Se a rotina ou o Asaas falhar por alguns dias, ninguém perde a gratuidade.
- **B. Cortesia sem prazo até perder os 3.** Mais simples no banco, mas a concessão sem prazo cancela a assinatura no Asaas: o embaixador teria de cadastrar o cartão de novo.
- **C. Renovar criando uma linha por mês.** Usa o "Renovar" atual, mas enche o histórico do admin e confunde renovação manual com automática.

## Embaixadores atuais
Mantêm o prazo já concedido. A primeira rotina depois da publicação reconhece quem já tem 3 ativos.

## Riscos
- Mover a mesma cobrança do cartão várias vezes, inclusive para uma data **mais próxima**, não foi testado no Asaas. Precisa passar no sandbox antes de publicar.
- A regra pública e a política mudam: o texto de privacidade precisa do aval do jurídico.
