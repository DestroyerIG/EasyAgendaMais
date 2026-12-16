import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

interface PageHeaderProps {
  title: string;
  description?: string;
  action?: ReactNode;
  /** No computador a barra do topo já mostra o nome da tela: o título fica só para leitores de tela. */
  tituloSoNoCelular?: boolean;
}

export function PageHeader({ title, description, action, tituloSoNoCelular }: PageHeaderProps) {
  return (
    <header className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className={cn('text-2xl font-bold text-ink', tituloSoNoCelular && 'lg:sr-only')}>{title}</h1>
        {description ? <p className="mt-1 text-[15px] text-muted">{description}</p> : null}
      </div>
      {action ? <div className="flex flex-wrap gap-2">{action}</div> : null}
    </header>
  );
}
