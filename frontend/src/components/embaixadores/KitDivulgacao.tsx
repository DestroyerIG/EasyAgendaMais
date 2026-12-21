import Image from 'next/image';
import { Icon, buttonVariants } from '@/components/ui';
import { ARTES, type TextoDoKit } from '@/lib/kitEmbaixador';
import { BotaoCopiar } from './BotaoCopiar';

/** Textos prontos com o link e o código da pessoa, e artes iguais para todos. */
export function KitDivulgacao({ textos }: { textos: TextoDoKit[] }) {
  return (
    <div className="flex flex-col gap-6">
      <p className="text-sm text-muted">
        Os textos e as artes são inspirações, o uso não é obrigatório. Use suas próprias fotos e conte do seu jeito: mostre
        o seu espaço, o seu trabalho e como você usa o EasyAgenda+. Se aparecer alguma cliente, peça antes a autorização de
        quem aparece.
      </p>
      <ul className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {textos.map((t) => (
          <li key={t.id} className="flex min-w-0 flex-col gap-3 rounded-control border border-line p-4">
            <h3 className="font-bold text-ink">{t.titulo}</h3>
            <p className="flex-1 select-text whitespace-pre-line break-words text-sm text-muted">{t.texto}</p>
            <BotaoCopiar texto={t.texto} rotulo="Copiar" nome={`Copiar: ${t.titulo}`} />
          </li>
        ))}
      </ul>
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted">
          Nos stories, cole a figurinha de link no espaço livre embaixo. Nos posts, escreva o seu código na legenda.
        </p>
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
          {ARTES.map((a) => (
            <li key={a.arquivo} className="flex flex-col gap-2">
              <Image
                src={a.arquivo}
                alt=""
                width={1080}
                height={a.formato === 'Post' ? 1350 : 1920}
                sizes="(min-width: 1024px) 180px, (min-width: 640px) 30vw, 45vw"
                className="aspect-[4/5] w-full rounded-control border border-line bg-surface-2 object-contain"
              />
              <div className="flex-1">
                <p className="text-sm font-semibold text-ink">{a.titulo}</p>
                <p className="text-xs text-muted">{a.formato}</p>
              </div>
              <a
                href={a.arquivo}
                download
                aria-label={`Baixar: ${a.titulo} (${a.formato})`}
                className={buttonVariants({ size: 'sm', variant: 'secondary', fullWidth: true })}
              >
                <Icon name="download" size={18} />
                Baixar
              </a>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
