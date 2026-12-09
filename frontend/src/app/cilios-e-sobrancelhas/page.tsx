import { SegmentLandingPage, metadataDoSegmento } from '@/components/marketing/segmento/SegmentLandingPage';
import { CILIOS } from '@/components/marketing/segmento/conteudos';

export const metadata = metadataDoSegmento(CILIOS);

export default function CiliosESobrancelhasPage() {
  return <SegmentLandingPage conteudo={CILIOS} />;
}
