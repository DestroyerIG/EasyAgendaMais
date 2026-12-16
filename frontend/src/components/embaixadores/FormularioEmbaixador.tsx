'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Banner, Button, Field, Icon, Input, Select, Textarea } from '@/components/ui';
import { embaixadoresApi } from '@/lib/embaixadores';
import { getApiErrorMessage } from '@/utils/handleApiError';
import {
  PERFIS,
  SEGMENTOS,
  type DadosCandidatura,
  type PerfilEmbaixador,
  type SegmentoEmbaixador,
} from '@/types/embaixadores';

// Limites validados também no backend (embaixadores.types.ts).
const PLANO_MIN = 20;
const PLANO_MAX = 1000;

const UFS = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA',
  'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
];

export interface ValoresIniciais {
  nome?: string;
  email?: string;
  whatsapp?: string;
  cidade?: string;
  uf?: string;
}

export interface FormularioEmbaixadorProps {
  modo: 'publico' | 'dono';
  valoresIniciais?: ValoresIniciais;
  onEnviado?: () => void;
}

type SituacaoApelido = { tipo: 'livre' | 'em_uso' | 'invalido'; apelido: string } | null;

export function FormularioEmbaixador({ modo, valoresIniciais, onEnviado }: FormularioEmbaixadorProps) {
  const [nome, setNome] = useState(valoresIniciais?.nome ?? '');
  const [whatsapp, setWhatsapp] = useState(valoresIniciais?.whatsapp ?? '');
  const [email, setEmail] = useState(valoresIniciais?.email ?? '');
  const [cidade, setCidade] = useState(valoresIniciais?.cidade ?? '');
  const [uf, setUf] = useState(valoresIniciais?.uf ?? '');
  const [perfil, setPerfil] = useState<PerfilEmbaixador | ''>(modo === 'dono' ? 'dono' : '');
  const [segmento, setSegmento] = useState<SegmentoEmbaixador | ''>('');
  const [redeSocial, setRedeSocial] = useState('');
  const [seguidores, setSeguidores] = useState('');
  const [plano, setPlano] = useState('');
  const [jaUsa, setJaUsa] = useState(modo === 'dono');
  const [apelido, setApelido] = useState('');
  const [situacaoApelido, setSituacaoApelido] = useState<SituacaoApelido>(null);
  const [termos, setTermos] = useState(false);
  const [site, setSite] = useState('');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [enviado, setEnviado] = useState(false);

  async function checarApelido() {
    const bruto = apelido.trim();
    if (!bruto) return setSituacaoApelido(null);
    try {
      const r = await embaixadoresApi.apelidoDisponivel(bruto);
      if (r.apelido.length < 3) setSituacaoApelido({ tipo: 'invalido', apelido: r.apelido });
      else setSituacaoApelido({ tipo: r.disponivel ? 'livre' : 'em_uso', apelido: r.apelido });
    } catch {
      // Sem resposta, o envio valida de novo.
      setSituacaoApelido(null);
    }
  }

  function validar(): string | null {
    if (nome.trim().length < 3) return 'Informe seu nome.';
    const digitos = whatsapp.replace(/\D/g, '');
    if (digitos.length < 10 || digitos.length > 13) return 'Informe um WhatsApp com DDD.';
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return 'Informe um e-mail válido.';
    if (cidade.trim().length < 2 || !uf) return 'Informe sua cidade e UF.';
    if (!perfil || !segmento) return 'Escolha seu perfil e segmento.';
    if (plano.trim().length < PLANO_MIN) return `Conte como pretende divulgar (mínimo de ${PLANO_MIN} caracteres).`;
    if (apelido.trim().length < 3) return 'Escolha um apelido com pelo menos 3 caracteres.';
    if (situacaoApelido?.tipo === 'em_uso') return 'Esse apelido já está em uso. Escolha outro.';
    if (!termos) return 'Para continuar, aceite os termos do programa.';
    return null;
  }

  async function enviar(e: FormEvent) {
    e.preventDefault();
    const problema = validar();
    if (problema) return setErro(problema);
    setErro('');
    setEnviando(true);
    const seguidoresNum = Number(seguidores.replace(/\D/g, ''));
    const dados: DadosCandidatura = {
      nome: nome.trim(),
      whatsapp,
      email: email.trim(),
      cidade: cidade.trim(),
      uf,
      perfil: perfil as PerfilEmbaixador,
      segmento: segmento as SegmentoEmbaixador,
      ...(redeSocial.trim() ? { redeSocial: redeSocial.trim() } : {}),
      ...(seguidores.trim() && Number.isFinite(seguidoresNum) ? { seguidores: seguidoresNum } : {}),
      planoDivulgacao: plano.trim(),
      jaUsa,
      apelido: apelido.trim(),
      aceitouTermos: true,
      site,
    };
    try {
      if (modo === 'dono') await embaixadoresApi.candidatarComoDono(dados);
      else await embaixadoresApi.candidatar(dados);
      setEnviado(true);
      onEnviado?.();
    } catch (err) {
      setErro(getApiErrorMessage(err, 'Não foi possível enviar sua candidatura. Tente de novo.'));
    } finally {
      setEnviando(false);
    }
  }

  if (enviado) {
    return (
      <div role="status" className="flex flex-col items-center gap-3 rounded-2xl border border-line bg-surface p-8 text-center">
        <Icon name="check_circle" size={40} className="text-success" />
        <h3 className="text-lg font-bold text-ink">Recebemos sua candidatura!</h3>
        <p className="max-w-md text-sm text-muted">
          Nossa equipe vai analisar e você recebe a resposta no e-mail informado. Se não encontrar, olhe também o spam.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={enviar} noValidate className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="emb-nome" label="Nome completo" required>
          <Input id="emb-nome" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={120} autoComplete="name" />
        </Field>
        <Field id="emb-whatsapp" label="WhatsApp" hint="Com DDD" required>
          <Input id="emb-whatsapp" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} inputMode="tel" autoComplete="tel" maxLength={20} />
        </Field>
        <Field id="emb-email" label="E-mail" required>
          <Input id="emb-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" maxLength={255} />
        </Field>
        <div className="grid grid-cols-[1fr_96px] gap-3">
          <Field id="emb-cidade" label="Cidade" required>
            <Input id="emb-cidade" value={cidade} onChange={(e) => setCidade(e.target.value)} maxLength={80} autoComplete="address-level2" />
          </Field>
          <Field id="emb-uf" label="UF" required>
            <Select id="emb-uf" value={uf} onChange={(e) => setUf(e.target.value)}>
              <option value="">—</option>
              {UFS.map((u) => <option key={u} value={u}>{u}</option>)}
            </Select>
          </Field>
        </div>
        <Field id="emb-perfil" label="Seu perfil" required>
          <Select id="emb-perfil" value={perfil} onChange={(e) => setPerfil(e.target.value as PerfilEmbaixador)}>
            <option value="">Escolha</option>
            {PERFIS.map((p) => <option key={p.valor} value={p.valor}>{p.rotulo}</option>)}
          </Select>
        </Field>
        <Field id="emb-segmento" label="Segmento" required>
          <Select id="emb-segmento" value={segmento} onChange={(e) => setSegmento(e.target.value as SegmentoEmbaixador)}>
            <option value="">Escolha</option>
            {SEGMENTOS.map((s) => <option key={s.valor} value={s.valor}>{s.rotulo}</option>)}
          </Select>
        </Field>
        <Field id="emb-rede" label="Instagram ou TikTok" hint="Ex.: @seuperfil">
          <Input id="emb-rede" value={redeSocial} onChange={(e) => setRedeSocial(e.target.value)} maxLength={120} />
        </Field>
        <Field id="emb-seguidores" label="Seguidores (aproximado)">
          <Input id="emb-seguidores" value={seguidores} onChange={(e) => setSeguidores(e.target.value)} inputMode="numeric" maxLength={12} />
        </Field>
      </div>

      <Field id="emb-plano" label="Como pretende divulgar o EasyAgenda+?" hint="Ex.: stories, grupos de profissionais, cursos, indicação para colegas" required>
        <Textarea id="emb-plano" value={plano} onChange={(e) => setPlano(e.target.value)} rows={4} maxLength={PLANO_MAX} />
      </Field>

      <Field
        id="emb-apelido"
        label="Apelido de embaixador"
        hint={
          situacaoApelido?.tipo === 'livre'
            ? `Disponível: ${situacaoApelido.apelido}`
            : situacaoApelido?.tipo === 'em_uso'
              ? `“${situacaoApelido.apelido}” já está em uso. Escolha outro.`
              : situacaoApelido?.tipo === 'invalido'
                ? 'Use de 3 a 30 letras, números ou hífens.'
                : 'É como vamos identificar você no programa. Letras, números e hífens.'
        }
        required
      >
        <Input
          id="emb-apelido"
          value={apelido}
          onChange={(e) => { setApelido(e.target.value); setSituacaoApelido(null); }}
          onBlur={checarApelido}
          maxLength={60}
          invalid={situacaoApelido?.tipo === 'em_uso' || situacaoApelido?.tipo === 'invalido'}
        />
      </Field>

      <label className="flex items-center gap-2 text-sm text-ink">
        <input type="checkbox" checked={jaUsa} onChange={(e) => setJaUsa(e.target.checked)} className="h-4 w-4 accent-brand" />
        Já uso o EasyAgenda+ no meu negócio
      </label>

      {/* Honeypot: fora da tela e fora do Tab; só robôs preenchem. */}
      <div aria-hidden="true" className="absolute -left-[9999px] top-auto h-px w-px overflow-hidden">
        <label htmlFor="emb-site">Site</label>
        <input id="emb-site" tabIndex={-1} autoComplete="off" value={site} onChange={(e) => setSite(e.target.value)} />
      </div>

      <label htmlFor="emb-termos" className="flex items-start gap-2 text-sm text-ink">
        <input id="emb-termos" type="checkbox" checked={termos} onChange={(e) => setTermos(e.target.checked)} className="mt-0.5 h-4 w-4 accent-brand" />
        <span>
          Li e aceito as{' '}
          <Link href="/embaixadores#regras" target="_blank" className="text-brand-text hover:underline">regras do programa</Link>{' '}
          de embaixadores e a{' '}
          <Link href="/privacidade" target="_blank" className="text-brand-text hover:underline">Política de Privacidade</Link>.
        </span>
      </label>

      {erro ? <Banner tone="danger">{erro}</Banner> : null}

      <Button type="submit" disabled={enviando} className="self-start">
        {enviando ? 'Enviando…' : 'Enviar candidatura'}
      </Button>
    </form>
  );
}
