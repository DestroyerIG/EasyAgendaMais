import { createHash } from 'node:crypto';

// API nativa do Backblaze B2: https://www.backblaze.com/apidocs/introduction-to-the-b2-native-api
const API = 'https://api.backblazeb2.com';
const TENTATIVAS_DE_ENVIO = 3;

export interface Backblaze {
  existe(prefixo: string): Promise<boolean>;
  enviar(nome: string, dados: Buffer): Promise<void>;
}

const pedir = async <T>(oQue: string, url: string, init: RequestInit): Promise<T> => {
  const resposta = await fetch(url, { signal: AbortSignal.timeout(60_000), ...init });
  if (!resposta.ok) {
    throw new Error(`Backblaze respondeu ${resposta.status} ao ${oQue}: ${(await resposta.text()).slice(0, 300)}`);
  }
  return resposta.json() as Promise<T>;
};

export const conectarBackblaze = async (keyId: string, applicationKey: string, api = API): Promise<Backblaze> => {
  const conta = await pedir<{
    authorizationToken: string;
    apiInfo: { storageApi: { apiUrl: string; bucketId: string | null } };
  }>('entrar', `${api}/b2api/v3/b2_authorize_account`, {
    headers: { Authorization: `Basic ${Buffer.from(`${keyId}:${applicationKey}`).toString('base64')}` },
  });
  const { apiUrl, bucketId } = conta.apiInfo.storageApi;
  if (!bucketId) throw new Error('A chave do Backblaze precisa ser restrita a um bucket');

  const chamar = <T>(oQue: string, operacao: string, dados: object) =>
    pedir<T>(oQue, `${apiUrl}/b2api/v3/${operacao}`, {
      method: 'POST',
      headers: { Authorization: conta.authorizationToken },
      body: JSON.stringify({ bucketId, ...dados }),
    });

  return {
    async existe(prefixo) {
      const { files } = await chamar<{ files: unknown[] }>('listar', 'b2_list_file_names', { prefix: prefixo, maxFileCount: 1 });
      return files.length > 0;
    },

    async enviar(nome, dados) {
      // Servidor de envio ocupado é rotina no B2: a orientação é pedir outro endereço e repetir.
      for (let tentativa = 1; ; tentativa += 1) {
        try {
          const destino = await chamar<{ uploadUrl: string; authorizationToken: string }>('preparar o envio', 'b2_get_upload_url', {});
          await pedir('enviar', destino.uploadUrl, {
            method: 'POST',
            headers: {
              Authorization: destino.authorizationToken,
              'X-Bz-File-Name': encodeURIComponent(nome).replaceAll('%2F', '/'),
              'Content-Type': 'application/gzip',
              'X-Bz-Content-Sha1': createHash('sha1').update(dados).digest('hex'),
            },
            body: new Uint8Array(dados),
            signal: AbortSignal.timeout(5 * 60_000),
          });
          return;
        } catch (err) {
          if (tentativa >= TENTATIVAS_DE_ENVIO) throw err;
        }
      }
    },
  };
};
