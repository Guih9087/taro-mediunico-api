const destinos = Object.freeze({ CLIENTE: '/cliente', TAROLOGO: '/tarologo', ADMIN: '/admin' });
export const destinoPerfil = tipo => Object.hasOwn(destinos, tipo) ? destinos[tipo] : '/entrar';

export function expiracao(token) {
    try {
        const partes = token.split('.');
        if (partes.length !== 3) return 0;
        const base = partes[1].replace(/-/g, '+').replace(/_/g, '/');
        const texto = new TextDecoder().decode(Uint8Array.from(atob(base), c => c.charCodeAt(0)));
        const { exp } = JSON.parse(texto);
        return Number.isFinite(exp) ? exp * 1000 : 0;
    } catch { return 0; }
}

// A leitura do JWT serve somente ao ciclo visual da sessao; o backend autoriza cada operacao.
export function criarSessao(storage, agora = Date.now) {
    const chave = 'taromediunico.sessao';
    let memoria = null;
    const limpar = () => { memoria = null; try { storage?.removeItem(chave); } catch { /* Sessao somente em memoria. */ } };
    const valida = s => typeof s?.token === 'string' && expiracao(s.token) > agora() &&
        Number.isSafeInteger(s.usuario?.id) && s.usuario.id > 0 && Object.hasOwn(destinos, s.usuario.tipo);
    const ler = () => {
        let s = memoria;
        if (!s) { try { s = JSON.parse(storage?.getItem(chave) || 'null'); } catch { /* Conteudo invalido. */ } }
        if (!valida(s)) { limpar(); return null; }
        memoria = s; return s;
    };
    const salvar = ({ token, usuario }) => {
        const s = { token, usuario: { id: usuario?.id, tipo: usuario?.tipo, nome: usuario?.nome, email: usuario?.email,
            ...(Number.isSafeInteger(usuario?.idProfissional) ? { idProfissional: usuario.idProfissional } : {}) } };
        if (!valida(s)) throw new Error('Não foi possível iniciar a sessão. Entre novamente.');
        memoria = s;
        try { storage?.setItem(chave, JSON.stringify(s)); } catch { /* Sem persistencia quando o navegador a bloqueia. */ }
        return s;
    };
    return { ler, salvar, limpar };
}
let storage;
try { storage = globalThis.sessionStorage; } catch { /* Modo privado restrito. */ }
export const sessao = criarSessao(storage);

export function acesso(rota, usuario) {
    if (/^\/atendimento\/[1-9][0-9]*$/.test(rota)) return !usuario ? '/entrar' : ['CLIENTE', 'TAROLOGO'].includes(usuario.tipo) ? rota : destinoPerfil(usuario.tipo);
    const perfil = /^\/agendar\/[1-9][0-9]*$/.test(rota) ? 'CLIENTE' : Object.keys(destinos).find(p => destinos[p] === rota);
    if (!perfil) return rota;
    return !usuario ? '/entrar' : usuario.tipo === perfil ? rota : destinoPerfil(usuario.tipo);
}
