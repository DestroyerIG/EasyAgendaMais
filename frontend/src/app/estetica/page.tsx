import { SegmentLandingPage, metadataDoSegmento } from '@/components/marketing/segmento/SegmentLandingPage';
import { ESTETICA } from '@/components/marketing/segmento/conteudos';

export const metadata = metadataDoSegmento(ESTETICA);

export default function EsteticaPage() {
  return <SegmentLandingPage conteudo={ESTETICA} />;
}
