import { Icon } from '@/components/ui';
import type { DescontoIndicacao } from '@/lib/billing';
import { cn } from '@/lib/cn';

export function AvisoDescontoIndicacao({ desconto, className }: { desconto: DescontoIndicacao; className?: string }) {
  return (
    <div className={cn('flex items-start gap-2 rounded-control border border-success/30 bg-success/12 px-3 py-2.5 text-[13px]', className)}>
      <Icon name="check" size={16} className="mt-0.5 shrink-0 text-success-text" />
      <div>
        <p className="font-semibold text-success-text">
          Indicação de {desconto.nome}: {desconto.percentual}% de desconto na primeira mensalidade
        </p>
        {desconto.cartaoNaSegunda && (
          <p className="mt-0.5 text-muted">
            No Pix, o desconto vale já nesta cobrança. No cartão, a primeira cobrança é no valor cheio e o desconto entra na
            segunda mensalidade.
          </p>
        )}
      </div>
    </div>
  );
}
