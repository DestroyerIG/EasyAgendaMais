import { SegmentLandingPage, metadataDoSegmento } from '@/components/marketing/segmento/SegmentLandingPage';
import { SALAO } from '@/components/marketing/segmento/conteudos';

export const metadata = metadataDoSegmento(SALAO);

export default function SalaoDeBelezaPage() {
  return <SegmentLandingPage conteudo={SALAO} />;
}
