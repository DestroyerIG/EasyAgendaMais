'use client';

/**
 * Importação de clientes por planilha, em quatro passos: escolher o arquivo, conferir as colunas,
 * ver a prévia e importar. O arquivo é lido aqui no navegador; ao servidor vão só as linhas, em lotes.
 */

import { useMemo, useRef, useState } from 'react';
import { Banner, Button, Modal, Select } from '@/components/ui';
import { lerPlanilha, TAMANHO_LOTE } from '@/lib/lerPlanilha';
import {
  type Campo, type LinhaImport, type ResultadoLinha, type ResultadoLote,
  MOTIVOS_QUE_BARRAM, ROTULO_CAMPO, ROTULO_MOTIVO,
  criarImportacao, csvComProblema, gravarLote, montarLinhas, podeAvancar, previaImportacao, sugerirMapeamento,
} from '@/lib/importacaoClientes';

type Etapa = 'arquivo' | 'colunas' | 'previa' | 'fim';

const ERRO_MEIO = 'A importação parou no meio. Suba o mesmo arquivo de novo: quem já entrou não será duplicada.';
const CAMPOS = Object.keys(ROTULO_CAMPO) as Campo[];

const lotes = <T,>(lista: T[]): T[][] =>
  Array.from({ length: Math.ceil(lista.length / TAMANHO_LOTE) }, (_, i) => lista.slice(i * TAMANHO_LOTE, (i + 1) * TAMANHO_LOTE));

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** Um telefone que já apareceu numa linha anterior (de qualquer lote) é repetida: vale a primeira. */
function marcarRepetidas(resultados: ResultadoLinha[]): ResultadoLinha[] {
  const vistos = new Set<string>();
  return resultados.map((r) => {
    if (r.status === 'problema' || !r.telefone) return r;
    if (vistos.has(r.telefone)) return { ...r, status: 'repetida' };
    vistos.add(r.telefone);
    return r;
  });
}

const barra = (r: ResultadoLinha) => r.motivos.some((m) => MOTIVOS_QUE_BARRAM.includes(m));

interface Props { aberto: boolean; onFechar: () => void; onImportou: () => void }

export function ImportarClientesModal({ aberto, onFechar, onImportou }: Props) {
  const [etapa, setEtapa] = useState<Etapa>('arquivo');
  const [arquivo, setArquivo] = useState('');
  const [cabecalho, setCabecalho] = useState<string[]>([]);
  const [linhas, setLinhas] = useState<string[][]>([]);
  const [mapa, setMapa] = useState<Campo[]>([]);
  const [previa, setPrevia] = useState<ResultadoLinha[]>([]);
  const [aceitar, setAceitar] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [progresso, setProgresso] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [total, setTotal] = useState<Omit<ResultadoLote, 'linhas'> | null>(null);
  const gravando = useRef(false);
  // Tentar de novo depois de um erro continua a mesma importação: o "Desfazer" cobre tudo o que entrou.
  const importacaoId = useRef<string | null>(null);
  const importou = useRef(false);

  const fechar = () => {
    if (gravando.current) return;
    if (importou.current) onImportou();
    onFechar();
  };

  const escolher = async (f: File | undefined) => {
    if (!f) return;
    setErro(null);
    setOcupado(true);
    try {
      const t = await lerPlanilha(f);
      setArquivo(f.name);
      setCabecalho(t.cabecalho);
      setLinhas(t.linhas);
      setMapa(sugerirMapeamento(t.cabecalho));
      setEtapa('colunas');
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível ler a planilha.');
    } finally {
      setOcupado(false);
    }
  };

  const montadas = useMemo<LinhaImport[]>(() => montarLinhas(cabecalho, linhas, mapa), [cabecalho, linhas, mapa]);

  const verPrevia = async () => {
    setErro(null);
    setOcupado(true);
    try {
      const partes: ResultadoLinha[] = [];
      for (const lote of lotes(montadas)) partes.push(...await previaImportacao(lote));
      setPrevia(marcarRepetidas(partes));
      setEtapa('previa');
    } catch {
      setErro('Não foi possível conferir a planilha agora. Tente de novo.');
    } finally {
      setOcupado(false);
    }
  };

  const contagem = useMemo(() => {
    const c = { novas: 0, existem: 0, repetidas: 0, problema: 0, contornaveis: 0 };
    for (const r of previa) {
      if (r.status === 'repetida') c.repetidas++;
      else if (r.status === 'problema' || barra(r)) c.problema++;
      else if (r.motivos.length && !aceitar) { c.problema++; c.contornaveis++; }
      else {
        if (r.motivos.length) c.contornaveis++;
        if (r.status === 'existe') c.existem++; else c.novas++;
      }
    }
    return c;
  }, [previa, aceitar]);

  const comProblema = previa.filter((r) => r.motivos.length > 0 && r.status !== 'repetida');

  const baixarProblemas = () => {
    const csv = csvComProblema(
      comProblema.map((r) => ({ linha: r.linha, motivos: r.motivos, original: linhas[r.linha - 2] ?? [] })),
      cabecalho,
    );
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'clientes-com-problema.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const importar = async () => {
    if (gravando.current) return;
    gravando.current = true;
    setOcupado(true);
    setErro(null);
    try {
      importacaoId.current ??= (await criarImportacao(arquivo, montadas.length)).id;
      const id = importacaoId.current;
      const soma = { cadastradas: 0, completadas: 0, repetidas: 0, comProblema: 0 };
      const partes = lotes(montadas);
      for (const [i, lote] of partes.entries()) {
        setProgresso(`Importando… parte ${i + 1} de ${partes.length}`);
        const r = await gravarLote(id, lote, aceitar);
        soma.cadastradas += r.cadastradas;
        soma.completadas += r.completadas;
        soma.repetidas += r.repetidas;
        soma.comProblema += r.comProblema;
        importou.current = true;
      }
      setTotal(soma);
      setEtapa('fim');
    } catch {
      setErro(ERRO_MEIO);
    } finally {
      gravando.current = false;
      setOcupado(false);
      setProgresso('');
    }
  };

  const rodape = etapa === 'colunas' ? (
    <>
      <Button variant="secondary" onClick={() => setEtapa('arquivo')}>Voltar</Button>
      <Button onClick={verPrevia} loading={ocupado} disabled={!podeAvancar(mapa)}>Continuar</Button>
    </>
  ) : etapa === 'previa' ? (
    <>
      <Button variant="secondary" onClick={() => setEtapa('colunas')} disabled={ocupado}>Voltar</Button>
      <Button onClick={importar} loading={ocupado} disabled={contagem.novas + contagem.existem === 0}>Importar</Button>
    </>
  ) : etapa === 'fim' ? (
    <Button onClick={fechar}>Concluir</Button>
  ) : (
    <Button variant="secondary" onClick={fechar}>Cancelar</Button>
  );

  return (
    <Modal isOpen={aberto} onClose={fechar} title="Importar planilha de clientes" icon="upload_file" size="lg" footer={rodape}>
      <div className="space-y-4 text-[14px]">
        {etapa === 'arquivo' && (
          <>
            <p className="text-muted">
              Suba a planilha do Excel ou o arquivo exportado do seu sistema antigo (.xlsx, .xls ou .csv), com até 5.000 clientes.
              Quem já está cadastrada não é duplicada.
            </p>
            <label htmlFor="arquivo-planilha" className="block font-semibold">Arquivo da planilha</label>
            <input
              id="arquivo-planilha"
              type="file"
              accept=".xlsx,.xls,.csv"
              disabled={ocupado}
              onChange={(e) => escolher(e.target.files?.[0])}
              className="block w-full text-[14px]"
            />
          </>
        )}

        {etapa === 'colunas' && (
          <>
            <p className="text-muted">
              Confira o que é cada coluna. Nome e telefone são obrigatórios. Colunas sem campo no cadastro podem ir para as observações.
            </p>
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="min-w-full text-left text-[13px]">
                <thead>
                  <tr>
                    {cabecalho.map((h, j) => (
                      <th key={j} className="min-w-[160px] p-2 align-top">
                        <div className="mb-1 truncate font-semibold">{h || `Coluna ${j + 1}`}</div>
                        <Select
                          aria-label={`Campo da coluna ${h || j + 1}`}
                          value={mapa[j]}
                          onChange={(e) => setMapa((m) => m.map((c, k) => (k === j ? (e.target.value as Campo) : c)))}
                        >
                          {CAMPOS.map((c) => <option key={c} value={c}>{ROTULO_CAMPO[c]}</option>)}
                        </Select>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {linhas.slice(0, 5).map((l, i) => (
                    <tr key={i} className="border-t border-border">
                      {cabecalho.map((_, j) => <td key={j} className="max-w-[200px] truncate p-2 text-muted">{l[j]}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!podeAvancar(mapa) && <p className="text-muted">Escolha qual coluna é o nome e qual é o telefone.</p>}
          </>
        )}

        {etapa === 'previa' && (
          <>
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <li className="rounded-lg bg-surface-2 p-3 font-semibold">{plural(contagem.novas, 'nova', 'novas')}</li>
              <li className="rounded-lg bg-surface-2 p-3 font-semibold">{plural(contagem.existem, 'já existe', 'já existem')}</li>
              <li className="rounded-lg bg-surface-2 p-3 font-semibold">{plural(contagem.repetidas, 'repetida', 'repetidas')}</li>
              <li className="rounded-lg bg-surface-2 p-3 font-semibold">{`${contagem.problema} com problema`}</li>
            </ul>
            <p className="text-muted">
              Quem já existe não tem nada trocado: só os campos vazios são completados. As clientes importadas não recebem
              mensagens automáticas até agendarem.
            </p>
            {comProblema.length > 0 && (
              <div className="space-y-2">
                <ul className="max-h-40 overflow-y-auto rounded-lg border border-border p-2 text-[13px]">
                  {comProblema.map((r) => (
                    <li key={r.linha}>{`Linha ${r.linha}: ${r.motivos.map((m) => ROTULO_MOTIVO[m]).join(', ')}`}</li>
                  ))}
                </ul>
                <Button variant="secondary" size="sm" onClick={baixarProblemas}>Baixar lista com problema</Button>
              </div>
            )}
            {contagem.contornaveis > 0 && (
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={aceitar} onChange={(e) => setAceitar(e.target.checked)} />
                Importar mesmo assim, sem o campo com problema
              </label>
            )}
            {progresso && <p className="text-muted">{progresso}</p>}
          </>
        )}

        {etapa === 'fim' && total && (
          <p>
            {`Pronto! ${plural(total.cadastradas, 'cliente cadastrada', 'clientes cadastradas')}, `}
            {`${plural(total.completadas, 'completada', 'completadas')} e ${total.comProblema} com problema.`}
          </p>
        )}

        {erro && <Banner tone="danger" variant="inline">{erro}</Banner>}
      </div>
    </Modal>
  );
}
