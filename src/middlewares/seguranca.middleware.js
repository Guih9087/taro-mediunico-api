'use strict';

// Cabeçalhos de segurança sem dependências adicionais (CSP específica da página de teste).
function cabecalhosSeguranca(req, res, next) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (!req.path.startsWith('/docs')) {
        res.setHeader('Content-Security-Policy', "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self' ws: wss:");
    }
    next();
}

// Limitador simples para ambiente de um único processo. Em produção com múltiplos nós usar Redis/WAF.
const tentativas = new Map();
function limitarLogin(req, res, next) {
    const agora = Date.now();
    const chave = req.ip || req.socket.remoteAddress || 'desconhecido';
    const janela = 15 * 60 * 1000;
    for (const [ip, entrada] of tentativas) {
        if (entrada.inicio + janela < agora) tentativas.delete(ip);
    }
    const entrada = tentativas.get(chave) || { inicio: agora, quantidade: 0 };
    if (entrada.quantidade >= 15) {
        res.setHeader('Retry-After', String(Math.ceil((entrada.inicio + janela - agora) / 1000)));
        return res.status(429).json({ mensagem: 'Muitas tentativas de login. Tente novamente mais tarde.' });
    }
    entrada.quantidade++;
    tentativas.set(chave, entrada);
    next();
}

module.exports = { cabecalhosSeguranca, limitarLogin };
