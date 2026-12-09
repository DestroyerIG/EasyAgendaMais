import { SegmentLandingPage, metadataDoSegmento } from '@/components/marketing/segmento/SegmentLandingPage';
import { NAIL_DESIGNERS } from '@/components/marketing/segmento/conteudos';

export const metadata = metadataDoSegmento(NAIL_DESIGNERS);

export default function NailDesignersPage() {
  return <SegmentLandingPage conteudo={NAIL_DESIGNERS} />;
}
