'use client';

import { Icon } from '@/components/ui';
import { formatarDuracao, formatCurrency, horaCurta } from '@/lib/agendamentoPublico';
import { comodidadesDe } from '@/lib/comodidades';
import type { StorefrontDto } from '@/lib/publicBooking';
import { iniciais, MarcaPlataforma } from './CascaPublica';

const SERVICOS_NO_PERFIL = 5;

// O desenho tem 32px, mas a área de toque do link continua com 44px.
const CLASSE_CONTATO = 'inline-flex min-h-11 items-center';
const CLASSE_PILULA =
  'inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-[13px] font-semibold text-ink';

/** A fonte de ícones do site não tem marcas: WhatsApp e Instagram são SVG. */
function IconeWhatsapp() {
  return (
    <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="currentColor" className="shrink-0 text-whatsapp">
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
    </svg>
  );
}

function IconeInstagram() {
  return (
    <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="shrink-0">
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.2" cy="6.8" r="1.2" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function PerfilNegocio({
  storefront,
  especialidade,
  semServicos,
  whatsapp,
  ocupado,
  onServico,
  onVerTodos,
}: {
  storefront: StorefrontDto;
  especialidade: string | null;
  semServicos: string | null;
  /** Número já com o 55; null esconde o botão. */
  whatsapp: string | null;
  ocupado: boolean;
  onServico: (id: string) => void;
  onVerTodos: () => void;
}) {
  const { name, logoUrl, galleryPhotos, address, descricao, nota, atendeHojeAte, services } = storefront;
  const instagram = storefront.instagram?.replace(/^@/, '') || null;
  const capa = storefront.coverUrl ?? galleryPhotos[0];
  const comodidades = comodidadesDe(storefront.comodidades);

  return (
    <div className="flex flex-col pb-2">
      <div className="relative">
        <div className="relative h-44 overflow-hidden rounded-b-card bg-gradient-to-br from-brand to-brand-text">
          {capa && (
            // eslint-disable-next-line @next/next/no-img-element -- galeria vem de URL externa (fotos servidas pela API), sem domínio pro next/image otimizar
            <img src={capa} alt="" className="h-full w-full object-cover" />
          )}
          <div className="absolute inset-0 bg-gradient-to-b from-ink/20 via-transparent to-ink/40" />
        </div>
        <div className="absolute -bottom-10 left-4 flex h-20 w-20 items-center justify-center rounded-full bg-surface p-1 shadow-md">
          {logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- URL externa (fotos servidas pela API), sem domínio pro next/image otimizar
            <img src={logoUrl} alt="" className="h-full w-full rounded-full object-cover" />
          ) : (
            <span aria-hidden="true" className="flex h-full w-full items-center justify-center rounded-full bg-surface-2 text-[22px] font-bold text-brand-text">
              {iniciais(name)}
            </span>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-2 px-4 pt-12">
        <div>
          <h1 className="text-[24px] font-bold leading-tight tracking-tight text-ink">{name}</h1>
          {especialidade && <p className="text-sm text-muted">{especialidade}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {nota && (
            <span className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2.5 py-1 text-[13px] text-ink">
              <Icon name="star" size={15} filled className="text-warning-text" />
              <span className="font-bold tabular-nums">{nota.media.toLocaleString('pt-BR', { minimumFractionDigits: 1 })}</span>
              <span className="tabular-nums text-muted">({nota.quantidade})</span>
            </span>
          )}
          <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-success/10 px-2.5 py-1 text-[13px] font-semibold text-success-text">
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-success" />
            {atendeHojeAte ? `Atende hoje até ${horaCurta(atendeHojeAte)}` : 'Agendamento online'}
          </span>
        </div>
      </div>

      {(whatsapp || instagram) && (
        <div className="flex gap-2 px-4 pt-1">
          {whatsapp && (
            <a
              href={`https://wa.me/${whatsapp}`}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Tirar dúvidas no WhatsApp"
              className={CLASSE_CONTATO}
            >
              <span className={CLASSE_PILULA}>
                <IconeWhatsapp />
                {instagram ? 'WhatsApp' : 'Tirar dúvidas no WhatsApp'}
              </span>
            </a>
          )}
          {instagram && (
            <a
              href={`https://www.instagram.com/${encodeURIComponent(instagram)}/`}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Instagram de ${name}`}
              className={CLASSE_CONTATO}
            >
              <span className={CLASSE_PILULA}>
                <IconeInstagram />
                Instagram
              </span>
            </a>
          )}
        </div>
      )}

      {(descricao || comodidades.length > 0) && (
        <section className="mx-4 mt-4 flex flex-col gap-2 rounded-card bg-surface p-4 shadow-sm">
          {descricao && <p className="whitespace-pre-line text-sm leading-relaxed text-ink">{descricao}</p>}
          {comodidades.length > 0 && (
            <ul className="flex flex-wrap gap-x-3 gap-y-1 pt-1 text-[13px] text-muted">
              {comodidades.map((c) => (
                <li key={c.id} className="flex items-center gap-1">
                  <Icon name={c.icone} size={15} className="text-brand-text" />
                  {c.rotulo}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {semServicos && <p className="mx-4 mt-4 rounded-card border border-line bg-surface p-4 text-sm text-muted">{semServicos}</p>}

      {galleryPhotos.length > 0 && (
        <section className="mt-6 flex flex-col gap-2 px-4">
          <div className="flex items-center justify-between">
            <h2 className="text-[17px] font-bold text-ink">Trabalhos recentes</h2>
            <span className="text-[13px] font-semibold text-brand-text">
              {galleryPhotos.length} {galleryPhotos.length === 1 ? 'foto' : 'fotos'}
            </span>
          </div>
          <div className="-mx-4 flex snap-x scroll-px-4 gap-2 overflow-x-auto px-4 pb-1">
            {galleryPhotos.map((url, index) => (
              // eslint-disable-next-line @next/next/no-img-element -- galeria vem de URL externa (fotos servidas pela API), sem domínio pro next/image otimizar
              <img
                key={url}
                src={url}
                alt={`Trabalho realizado ${index + 1}`}
                className="h-[104px] w-[104px] shrink-0 snap-start rounded-card bg-surface-2 object-cover shadow-sm"
              />
            ))}
          </div>
        </section>
      )}

      {services.length > 0 && (
        <section className="mt-6 flex flex-col gap-2 px-4">
          <h2 className="text-[17px] font-bold text-ink">Serviços</h2>
          <ul className="divide-y divide-line overflow-hidden rounded-card bg-surface shadow-sm">
            {services.slice(0, SERVICOS_NO_PERFIL).map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  disabled={ocupado}
                  onClick={() => onServico(s.id)}
                  className="flex min-h-[60px] w-full items-center gap-2 py-2 pl-4 pr-3 text-left disabled:opacity-60"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-bold text-ink">{s.name}</span>
                    <span className="block text-[12px] tabular-nums text-muted">
                      {formatarDuracao(s.durationMinutes)}
                      {s.depositAmount > 0 && ` · Sinal de ${formatCurrency(s.depositAmount)}`}
                    </span>
                  </span>
                  <span className="shrink-0 text-[15px] font-bold tabular-nums text-ink">{formatCurrency(s.price)}</span>
                  <Icon name="chevron_right" size={20} className="text-muted" />
                </button>
              </li>
            ))}
            {services.length > SERVICOS_NO_PERFIL && (
              <li>
                <button type="button" onClick={onVerTodos} className="min-h-11 w-full text-[14px] font-bold text-brand-text">
                  Ver todos os {services.length} serviços
                </button>
              </li>
            )}
          </ul>
        </section>
      )}

      {address && (
        <section className="mx-4 mt-6 flex flex-col gap-2 rounded-card bg-surface p-4 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[13px] font-bold uppercase tracking-wide text-ink">Localização</h2>
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-0.5 text-[13px] font-semibold text-brand-text"
            >
              Como chegar
              <Icon name="open_in_new" size={14} />
            </a>
          </div>
          <p className="text-sm leading-tight text-muted">{address}</p>
          <iframe
            title="Localização do negócio"
            src={`https://maps.google.com/maps?q=${encodeURIComponent(address)}&output=embed`}
            className="h-28 w-full rounded-control border-0"
            loading="lazy"
          />
        </section>
      )}

      <p className="mt-6 px-4 text-center text-[13px] text-muted">Agendamento rápido · Sem necessidade de criar conta</p>
      <MarcaPlataforma className="pt-2" />
    </div>
  );
}
