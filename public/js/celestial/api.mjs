import { sessao } from './session.mjs';

export class ErroAPI extends Error {
    constructor(status, mensagem, codigo) { super(mensagem); this.status = status; this.codigo = codigo; }
}
export async function requisitar(caminho, { method = 'GET', body, auth = false, signal, idempotencyKey, png, imagem = false } = {}) {
    if (!caminho.startsWith('/') || caminho.startsWith('//')) throw new Error('Destino de API inválido.');
    if (signal?.aborted) throw new DOMException('Operação interrompida.', 'AbortError');
    if (idempotencyKey !== undefined && (typeof idempotencyKey !== 'string' || !/^[\x21-\x7e]{1,191}$/.test(idempotencyKey))) throw new Error('Chave de operação inválida.');
    const atual = auth ? sessao.ler() : null;
    if (auth && !atual) {
        globalThis.dispatchEvent(new Event('sessao-expirada'));
        throw new ErroAPI(401, 'Sua sessão terminou. Entre novamente.');
    }
    const controle = new AbortController();
    const cancelar = () => controle.abort();
    if (signal?.aborted) cancelar(); else signal?.addEventListener('abort', cancelar, { once: true });
    const prazo = setTimeout(cancelar, 15000);
    try {
        const r = await fetch(caminho, { method, signal: controle.signal, credentials: 'same-origin', headers: {
            accept: imagem ? 'image/png' : 'application/json', ...(png ? { 'content-type': 'image/png' } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }),
            ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
            ...(atual ? { authorization: 'Bearer ' + atual.token } : {})
        }, ...(png ? { body: png } : body === undefined ? {} : { body: JSON.stringify(body) }) });
        if (r.ok && imagem && r.headers.get('content-type') === 'image/png') return r.blob();
        const dados = await r.json().catch(() => null);
        if (!r.ok) {
            if (r.status === 401 && auth) {
                const vigente = sessao.ler();
                if (!vigente || vigente.token === atual?.token) { sessao.limpar(); globalThis.dispatchEvent(new Event('sessao-expirada')); }
            }
            throw new ErroAPI(r.status, r.status >= 500 ? 'O serviço está indisponível no momento. Tente novamente.' :
                r.status === 403 ? 'Você não tem permissão para esta ação.' : dados?.mensagem || 'Não foi possível concluir a solicitação.', dados?.codigo);
        }
        if (dados === null) throw new ErroAPI(0, 'O servidor retornou uma resposta inesperada.');
        return dados;
    } catch (e) {
        if (signal?.aborted) throw e;
        if (e instanceof ErroAPI) throw e;
        throw new ErroAPI(0, 'Não foi possível acessar o servidor. Verifique sua conexão e tente novamente.');
    } finally { clearTimeout(prazo); signal?.removeEventListener('abort', cancelar); }
}
