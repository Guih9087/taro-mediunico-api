'use strict';
const { randomInt, randomUUID } = require('node:crypto');
const { obterSistema, descreverMetodo } = require('./biblioteca');

function recusar(codigo, mensagem) { throw Object.assign(new Error(mensagem), { codigo }); }
function concluirTiragem(m) {
    if (!['EMBARALHADA', 'DISTRIBUIDA'].includes(m.fase)) recusar('FASE_INVALIDA', 'Não há tiragem aberta.');
    m.fase = 'ENCERRADA'; m.ordem = [];
    m.cartas.forEach(c => { if (!c.revelada) delete c.id; });
}
function criarEstado(idConsulta, expiraEm = null) {
    return { idConsulta, instancia: randomUUID(), revisao: 0, eventoId: randomUUID(),
        acao: 'criar', fase: 'PREPARADA', sistema: null, metodo: null, tiragemId: null,
        ordem: [], cartas: [], operacoes: new Map(), expiraEm };
}
function criarRepositorio({ agora = Date.now, ttlMs = 4 * 60 * 60 * 1000, limite = 1000 } = {}) {
    const mesas = new Map();
    function obter(idConsulta) {
        const instante = agora();
        for (const [id, mesa] of mesas) if (mesa.expiraEm <= instante) mesas.delete(id);
        if (!mesas.has(idConsulta)) {
            if (mesas.size >= limite) recusar('LIMITE', 'Limite temporário de mesas atingido.');
            mesas.set(idConsulta, criarEstado(idConsulta, instante + ttlMs));
        }
        return mesas.get(idConsulta);
    }
    return { obter, limpar: () => mesas.clear() };
}

// Projeção única para os dois perfis: nem mesmo o tarólogo recebe a ordem oculta.
function projetar(m, sistema = obterSistema(m.sistema)) {
    const metodo = sistema?.metodos.find(x => x.id === m.metodo);
    return { idConsulta: m.idConsulta, instancia: m.instancia, revisao: m.revisao, eventoId: m.eventoId,
        acao: m.acao, fase: m.fase, sistema: m.sistema, metodo: m.metodo, tiragemId: m.tiragemId,
        ...(metodo ? { metodoDetalhes: descreverMetodo(metodo) } : {}),
        expiraEm: m.expiraEm === null ? null : new Date(m.expiraEm).toISOString(),
        cartas: m.cartas.map((c, posicao) => ({ posicao, rotulo: metodo.posicoes[posicao], revelada: c.revelada,
            ...(c.revelada ? { carta: sistema.cartas.find(x => x.id === c.id) } : {}) })) };
}

function executar(m, usuario, consulta, comando, resolver = obterSistema) {
    if (usuario.tipo !== 'TAROLOGO' || usuario.id !== consulta.idTarologo || consulta.id !== m.idConsulta)
        recusar('PROIBIDO', 'Somente o tarólogo desta consulta controla a mesa.');
    if (consulta.status !== 'EM_ANDAMENTO') recusar('CONSULTA_INATIVA', 'A mesa requer uma consulta em andamento.');
    if (!comando || typeof comando !== 'object' || Array.isArray(comando) ||
        Object.keys(comando).some(k => !['idConsulta', 'operacaoId', 'instancia', 'revisao', 'acao', 'sistema', 'metodo', 'posicao'].includes(k)) ||
        typeof comando.operacaoId !== 'string' || !/^[0-9a-f-]{36}$/i.test(comando.operacaoId) ||
        !Number.isSafeInteger(comando.revisao) || comando.revisao < 0 || comando.instancia !== m.instancia)
        recusar('COMANDO_INVALIDO', 'Comando inválido ou mesa expirada. Atualize a mesa.');
    const assinatura = JSON.stringify([comando.instancia, comando.revisao, comando.acao, comando.sistema, comando.metodo, comando.posicao]);
    const anterior = m.operacoes.get(comando.operacaoId);
    if (anterior) {
        if (anterior !== assinatura) recusar('OPERACAO_REUTILIZADA', 'Identificação de operação reutilizada.');
        return { alterou: false, mesa: projetar(m, resolver(m.sistema)) };
    }
    if (comando.revisao !== m.revisao) recusar('REVISAO_DESATUALIZADA', 'A mesa mudou. Atualize antes de continuar.');
    const sistema = resolver(m.sistema), metodo = sistema?.metodos.find(x => x.id === m.metodo);
    switch (comando.acao) {
    case 'selecionar': {
        if (!['PREPARADA', 'ENCERRADA'].includes(m.fase)) recusar('FASE_INVALIDA', 'Encerre a tiragem antes de trocar o método.');
        const escolhido = resolver(comando.sistema);
        if (!escolhido || !escolhido.metodos.some(x => x.id === comando.metodo)) recusar('SISTEMA_INVALIDO', 'Sistema ou método não permitido.');
        m.sistema = escolhido.id; m.metodo = comando.metodo; m.fase = 'PREPARADA';
        m.cartas = []; m.ordem = []; m.tiragemId = null;
        break;
    }
    case 'embaralhar': {
        if (!sistema || m.fase !== 'PREPARADA') recusar('FASE_INVALIDA', 'Selecione o sistema e o método antes de embaralhar.');
        const ordem = sistema.cartas.map(c => c.id);
        for (let i = ordem.length - 1; i > 0; i--) {
            const j = randomInt(i + 1); [ordem[i], ordem[j]] = [ordem[j], ordem[i]];
        }
        m.ordem = ordem; m.tiragemId = randomUUID(); m.fase = 'EMBARALHADA';
        break;
    }
    case 'distribuir':
        if (m.fase !== 'EMBARALHADA') recusar('FASE_INVALIDA', 'Embaralhe antes de distribuir.');
        m.cartas = m.ordem.slice(0, metodo.quantidade).map(id => ({ id, revelada: false }));
        m.ordem = []; m.fase = 'DISTRIBUIDA'; break;
    case 'revelar':
        if (m.fase !== 'DISTRIBUIDA' || !Number.isInteger(comando.posicao) || !m.cartas[comando.posicao] || m.cartas[comando.posicao].revelada)
            recusar('FASE_INVALIDA', 'Esta carta não pode ser revelada.');
        m.cartas[comando.posicao].revelada = true; break;
    case 'encerrar':
        concluirTiragem(m); break;
    default: recusar('COMANDO_INVALIDO', 'Ação desconhecida.');
    }
    m.revisao++; m.acao = comando.acao; m.eventoId = randomUUID();
    m.operacoes.set(comando.operacaoId, assinatura);
    if (m.operacoes.size > 128) m.operacoes.delete(m.operacoes.keys().next().value);
    return { alterou: true, mesa: projetar(m, resolver(m.sistema)) };
}
module.exports = { criarEstado, criarRepositorio, projetar, executar, concluirTiragem };
