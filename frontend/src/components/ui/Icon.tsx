import { cn } from '@/lib/cn';

export interface IconProps {
  name: string;
  size?: number;
  filled?: boolean;
  className?: string;
}

// Ícone Material Symbols. O nome do símbolo é o conteúdo do elemento (ligadura da fonte).
// Largura e altura fixas: enquanto a fonte carrega, o texto do nome ("check_circle") não
// alarga o elemento, então nada na página se mexe quando o ícone aparece.
export function Icon({ name, size = 20, filled = false, className }: IconProps) {
  return (
    <span
      aria-hidden="true"
      style={{ fontSize: `${size}px`, width: `${size}px`, height: `${size}px` }}
      className={cn('material-symbols-outlined shrink-0 overflow-hidden leading-none', filled && 'fill', className)}
    >
      {name}
    </span>
  );
}
