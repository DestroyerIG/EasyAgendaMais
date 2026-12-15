'use client';

import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { capturarRefDaUrl } from '@/lib/indicacao';
import { rotaPermitePixel } from '@/lib/metaPixel';

/** Guarda a indicação do ?ref nas páginas públicas do EasyAgenda+ (não nas de agendamento dos clientes). */
export function CapturaIndicacao() {
  const pathname = usePathname();
  useEffect(() => {
    if (rotaPermitePixel(pathname)) void capturarRefDaUrl();
  }, [pathname]);
  return null;
}
