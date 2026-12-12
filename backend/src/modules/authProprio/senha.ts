import bcrypt from 'bcryptjs';

// Senha do login próprio (sem Supabase Auth). Plano: docs/design/auth-proprio-postgres.md.
//
// Os hashes vindos do Supabase (auth.users.encrypted_password) são bcrypt `$2a$`, o mesmo
// formato que o bcryptjs lê: a migração só copia o hash e ninguém troca de senha.

export const CUSTO_BCRYPT = 12;

// Hash de bcrypt válido: $2a$, $2b$ ou $2y$, custo de dois dígitos, 53 caracteres de sal+hash.
const FORMATO_BCRYPT = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;

export const ehHashBcrypt = (valor: string | null | undefined): valor is string =>
  typeof valor === 'string' && FORMATO_BCRYPT.test(valor);

export const hashSenha = (senha: string): Promise<string> => bcrypt.hash(senha, CUSTO_BCRYPT);

// Comparado quando o usuário não existe ou não tem senha, para o tempo de resposta não
// revelar se o e-mail está cadastrado. Gerado uma vez, na primeira comparação.
let hashFicticio: Promise<string> | null = null;
const obterHashFicticio = (): Promise<string> => {
  hashFicticio ??= bcrypt.hash('senha-que-nao-existe', CUSTO_BCRYPT);
  return hashFicticio;
};

/**
 * Confere a senha. Sem hash válido (usuário inexistente, login só com Google, marcador antigo
 * `supabase:`), compara com um hash fictício e devolve false: o tempo é o mesmo nos dois casos.
 */
export const conferirSenha = async (senha: string, hash: string | null | undefined): Promise<boolean> => {
  if (!ehHashBcrypt(hash)) {
    await bcrypt.compare(senha, await obterHashFicticio());
    return false;
  }
  return bcrypt.compare(senha, hash);
};
