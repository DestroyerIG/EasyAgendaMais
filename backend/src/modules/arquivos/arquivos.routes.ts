import express, { type Request, type Response } from 'express';
import { assinaturaValida, caminhoValido, tipoPeloCaminho, type Area } from './arquivos.rules.js';
import { noDisco } from './arquivos.storage.js';

// Entrega das fotos. Fica fora do limitador global da API: uma vitrine carrega várias imagens.
const router = express.Router();

const UM_ANO_S = 365 * 24 * 60 * 60;

const caminhoDoPedido = (req: Request): string => (req.params as Record<string, string | undefined>)['0'] ?? '';

const naoAchou = (res: Response) => res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Arquivo não encontrado' } });

function entregar(area: Area, req: Request, res: Response, cache: string): void {
  const caminho = caminhoDoPedido(req);
  const tipo = tipoPeloCaminho(caminho);
  if (!caminhoValido(caminho) || !tipo) {
    naoAchou(res);
    return;
  }
  res.setHeader('Content-Type', tipo);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // O site (outro domínio) mostra as fotos em <img>.
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
  res.setHeader('Cache-Control', cache);
  res.sendFile(noDisco(area, caminho), { dotfiles: 'deny', headers: { 'Content-Type': tipo } }, (erro) => {
    if (erro && !res.headersSent) naoAchou(res);
  });
}

// Os nomes nunca são reaproveitados (cada envio ganha um nome novo): o cache pode ser longo.
router.get('/publico/*', (req, res) => entregar('publico', req, res, `public, max-age=${UM_ANO_S}, immutable`));

// Foto de cliente: só com o link assinado, que vence em minutos. Link inválido ou vencido some como 404.
router.get('/clientes/*', (req, res) => {
  const caminho = caminhoDoPedido(req);
  if (!assinaturaValida(caminho, req.query.exp, req.query.sig)) {
    naoAchou(res);
    return;
  }
  entregar('clientes', req, res, 'private, max-age=600');
});

export default router;
