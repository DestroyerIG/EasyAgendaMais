'use client';

import { useEffect, useRef, useState } from 'react';
import { Field, Input } from '@/components/ui';
import { conferirCodigo, indicacaoAtual, limparCodigo } from '@/lib/indicacao';

interface Props {
  id: string;
  /** Undefined = a pessoa não mexeu e nada foi carregado: o servidor usa o link guardado, se houver. */
  value: string | undefined;
  onChange: (codigo: string | undefined) => void;
}

const DESCONHECIDO = 'Não encontramos esse código. Confira ou siga sem ele.';

/** Código de indicação, opcional: nunca impede o cadastro. */
export function CampoIndicacao({ id, value, onChange }: Props) {
  const [aviso, setAviso] = useState<string | null>(null);
  const mexeu = useRef(false);
  const ultimo = useRef('');
  const aoMudar = useRef(onChange);
  aoMudar.current = onChange;

  const indicadoPor = (nome: string) =>
    `Indicação de ${nome}: 30% de desconto na primeira mensalidade dos planos Solo e Equipe.`;

  useEffect(() => {
    let ativo = true;
    void indicacaoAtual().then((i) => {
      if (!ativo || mexeu.current || !i) return;
      aoMudar.current(i.apelido);
      setAviso(indicadoPor(i.nome));
    });
    return () => { ativo = false; };
  }, []);

  const conferir = async () => {
    const codigo = limparCodigo(value);
    if (!mexeu.current || !value?.trim()) return;
    ultimo.current = value;
    const i = codigo ? await conferirCodigo(codigo) : null;
    // Resposta de um valor que já mudou não vale mais.
    if (i === undefined || ultimo.current !== value) return;
    setAviso(i ? indicadoPor(i.nome) : DESCONHECIDO);
  };

  return (
    <Field id={id} label="Código de indicação (opcional)">
      <Input
        id={id}
        type="text"
        value={value ?? ''}
        onChange={(e) => {
          mexeu.current = true;
          ultimo.current = e.target.value;
          setAviso(null);
          onChange(e.target.value);
        }}
        onBlur={() => void conferir()}
        maxLength={200}
        autoComplete="off"
        autoCapitalize="none"
      />
      {aviso && <p role="status" className="text-[13px] text-muted">{aviso}</p>}
    </Field>
  );
}
