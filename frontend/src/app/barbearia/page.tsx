import { SegmentLandingPage, metadataDoSegmento } from '@/components/marketing/segmento/SegmentLandingPage';
import { BARBEARIA } from '@/components/marketing/segmento/conteudos';

export const metadata = metadataDoSegmento(BARBEARIA);

export default function BarbeariaPage() {
  return <SegmentLandingPage conteudo={BARBEARIA} />;
}
