'use client';

import { useState } from 'react';
import { Modal, Button, Field, Input, Select, Textarea } from '@/components/ui';
import { formatCurrency } from '@/lib/formatters';

const MOTIVO_MINIMO_PADRAO = 3;
const MOTIVO_MAXIMO = 255;
const DIAS_MINIMO = 1;
const DIAS_MAXIMO = 30;

export interface CampoEscolha {
  rotulo: string;
  opcoes: Array<{ valor: string; rotulo: string }>;
  /** Valor já escolhido. Fora das opções (ex.: ''), o operador precisa escolher antes de confirmar. */
  inicial: string;
}

export interface AcaoComMotivoModalProps {
  titulo: string;
  descricao: string;
  rotuloConfirmar: string;
  /** Ação destrutiva: o botão de confirmar fica vermelho. */
  perigo?: boolean;
  /** Mostra o campo de dias (estender o teste grátis). */
  campoDias?: boolean;
  /** Mostra uma escolha (mudar plano, mudar status). O valor escolhido vem no 3º argumento. */
  campoEscolha?: CampoEscolha;
  /** Segunda escolha (prazo da cortesia). Começa sempre numa opção válida; vem no 5º argumento. */
  segundaEscolha?: CampoEscolha;
  /** Mínimo de caracteres do motivo (o padrão é 3). */
  motivoMinimo?: number;
  /** Mostra o campo de valor em reais (valor combinado do Salão): por mês ou pelos 12 meses. */
  campoValor?: boolean | 'ano';
  /** Ação sem volta: o operador digita este texto (ex.: o e-mail do negócio) para liberar o botão. */
  textoDeConfirmacao?: string;
  enviando?: boolean;
  onConfirmar: (motivo: string, dias?: number, escolha?: string, valor?: number, segundaEscolha?: string) => void;
  onFechar: () => void;
}

const dicaDoAno = (valor: number | null): string =>
  `Total dos 12 meses, não o valor por mês.${valor ? ` Equivale a ${formatCurrency(valor / 12)} por mês.` : ' Ex.: 4800,00.'}`;

// Toda ação do SuperAdmin pede motivo, gravado na auditoria.
// A tela monta o modal só quando a ação está aberta, então o estado começa limpo a cada vez.
export function AcaoComMotivoModal({
  titulo, descricao, rotuloConfirmar, perigo = false, campoDias = false, campoEscolha, segundaEscolha, motivoMinimo = MOTIVO_MINIMO_PADRAO, campoValor = false, textoDeConfirmacao, enviando = false, onConfirmar, onFechar,
}: AcaoComMotivoModalProps) {
  const [motivo, setMotivo] = useState('');
  const [dias, setDias] = useState('7');
  const [valor, setValor] = useState('');
  const [digitado, setDigitado] = useState('');
  const ehOpcao = (valor: string) => campoEscolha?.opcoes.some((opcao) => opcao.valor === valor) ?? false;
  // Sem inicial válida (ex.: plano fora do catálogo) o select começa em "Escolha uma opção".
  const semInicialValida = campoEscolha !== undefined && !ehOpcao(campoEscolha.inicial);
  const [escolha, setEscolha] = useState(campoEscolha && !semInicialValida ? campoEscolha.inicial : '');

  const [segunda, setSegunda] = useState(segundaEscolha?.inicial ?? '');

  const motivoLimpo = motivo.trim();
  const diasNumero = Number(dias);
  const diasValidos = Number.isInteger(diasNumero) && diasNumero >= DIAS_MINIMO && diasNumero <= DIAS_MAXIMO;
  const escolhaValida = !campoEscolha || ehOpcao(escolha);
  // Aceita vírgula ou ponto como separador decimal, até duas casas.
  const valorNumero = /^\d{1,5}([.,]\d{1,2})?$/.test(valor.trim()) ? Number(valor.trim().replace(',', '.')) : NaN;
  const valorValido = Number.isFinite(valorNumero) && valorNumero >= 1 && valorNumero <= 99999;
  const confirmacaoValida =
    !textoDeConfirmacao || digitado.trim().toLowerCase() === textoDeConfirmacao.trim().toLowerCase();
  const podeConfirmar =
    motivoLimpo.length >= motivoMinimo &&
    (!campoDias || diasValidos) &&
    escolhaValida &&
    (!campoValor || valorValido) &&
    confirmacaoValida;

  const confirmar = () => {
    if (!podeConfirmar) return;
    const diasEnviados = campoDias ? diasNumero : undefined;
    if (segundaEscolha) onConfirmar(motivoLimpo, diasEnviados, campoEscolha ? escolha : undefined, undefined, segunda);
    else if (campoValor) onConfirmar(motivoLimpo, diasEnviados, campoEscolha ? escolha : undefined, valorNumero);
    else if (campoEscolha) onConfirmar(motivoLimpo, diasEnviados, escolha);
    else onConfirmar(motivoLimpo, diasEnviados);
  };

  // Enquanto a ação está sendo enviada, Esc, o fundo e o X não fecham o modal.
  const fechar = enviando ? () => {} : onFechar;

  return (
    <Modal
      isOpen
      onClose={fechar}
      title={titulo}
      icon={perigo ? 'warning' : 'edit_note'}
      footer={(
        <>
          <Button variant="secondary" onClick={onFechar} disabled={enviando}>
            Cancelar
          </Button>
          <Button variant={perigo ? 'danger' : 'primary'} onClick={confirmar} loading={enviando} disabled={!podeConfirmar}>
            {rotuloConfirmar}
          </Button>
        </>
      )}
    >
      <div className="flex flex-col gap-4">
        <p className="text-[15px] text-muted">{descricao}</p>

        {campoEscolha ? (
          <Field id="acao-escolha" label={campoEscolha.rotulo} required>
            <Select id="acao-escolha" value={escolha} onChange={(event) => setEscolha(event.target.value)}>
              {semInicialValida && (
                <option value="" disabled>
                  Escolha uma opção
                </option>
              )}
              {campoEscolha.opcoes.map((opcao) => (
                <option key={opcao.valor} value={opcao.valor}>
                  {opcao.rotulo}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}

        {segundaEscolha ? (
          <Field id="acao-segunda-escolha" label={segundaEscolha.rotulo} required>
            <Select id="acao-segunda-escolha" value={segunda} onChange={(event) => setSegunda(event.target.value)}>
              {segundaEscolha.opcoes.map((opcao) => (
                <option key={opcao.valor} value={opcao.valor}>
                  {opcao.rotulo}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}

        {campoDias ? (
          <Field
            id="acao-dias"
            label="Dias"
            hint={`De ${DIAS_MINIMO} a ${DIAS_MAXIMO} dias.`}
            error={dias !== '' && !diasValidos ? `Use de ${DIAS_MINIMO} a ${DIAS_MAXIMO} dias.` : undefined}
            required
          >
            <Input
              id="acao-dias"
              type="number"
              inputMode="numeric"
              min={DIAS_MINIMO}
              max={DIAS_MAXIMO}
              value={dias}
              invalid={dias !== '' && !diasValidos}
              onChange={(event) => setDias(event.target.value)}
            />
          </Field>
        ) : null}

        {campoValor ? (
          <Field
            id="acao-valor"
            label={campoValor === 'ano' ? 'Valor do ano (R$)' : 'Valor mensal (R$)'}
            hint={campoValor === 'ano' ? dicaDoAno(valorValido ? valorNumero : null) : 'Valor combinado com o negócio. Ex.: 450,00.'}
            error={valor !== '' && !valorValido ? 'Use um valor de R$ 1,00 a R$ 99.999,00.' : undefined}
            required
          >
            <Input
              id="acao-valor"
              inputMode="decimal"
              value={valor}
              invalid={valor !== '' && !valorValido}
              onChange={(event) => setValor(event.target.value)}
            />
          </Field>
        ) : null}

        {textoDeConfirmacao ? (
          <Field
            id="acao-confirmacao"
            label={`Digite ${textoDeConfirmacao} para confirmar`}
            hint="Esta ação não pode ser desfeita."
            required
          >
            <Input
              id="acao-confirmacao"
              value={digitado}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              onChange={(event) => setDigitado(event.target.value)}
            />
          </Field>
        ) : null}

        <Field id="acao-motivo" label="Motivo" hint={`Fica registrado na auditoria. Mínimo de ${motivoMinimo} caracteres.`} required>
          <Textarea
            id="acao-motivo"
            value={motivo}
            maxLength={MOTIVO_MAXIMO}
            rows={4}
            placeholder="Descreva o motivo da ação"
            onChange={(event) => setMotivo(event.target.value)}
          />
        </Field>
      </div>
    </Modal>
  );
}
