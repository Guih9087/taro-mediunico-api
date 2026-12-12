import { requisitar } from './api.mjs';

export function horarioISO(valor, agora = Date.now()) {
    const partes = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(valor);
    const d = new Date(valor);
    if (!partes || !Number.isFinite(d.getTime()) ||
        [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()].some((n, i) => n !== Number(partes[i + 1])) || d.getTime() <= agora) {
        throw new Error('Escolha uma data e hora local válidas e futuras.');
    }
    return d.toISOString();
}
// Previa da formula publicada pela API; nao e uma cotacao nem autoriza o debito.
export function estimativa(valorMinuto, duracao) {
    const centavos = Math.round(valorMinuto * 100);
    if (!Number.isFinite(valorMinuto) || centavos < 1 || !Number.isInteger(duracao) || duracao < 10 || duracao > 240) return null;
    return centavos * duracao / 100;
}
const payloadCanonico = p => {
    if (!Number.isSafeInteger(p?.idTarologo) || p.idTarologo < 1 || !Number.isInteger(p.duracaoMinutos) || p.duracaoMinutos < 10 || p.duracaoMinutos > 240 ||
        typeof p.dataHora !== 'string' || !Number.isFinite(new Date(p.dataHora).getTime())) throw new Error('Solicitação de agendamento inválida.');
    return { idTarologo: p.idTarologo, dataHora: new Date(p.dataHora).toISOString(), duracaoMinutos: p.duracaoMinutos };
};
export function criarOperacoes({ storage, gerarChave = () => crypto.randomUUID(), enviar = (p, chave, signal) =>
    requisitar('/consultas', { method: 'POST', auth: true, body: p, idempotencyKey: chave, signal }) } = {}) {
    const memoria = new Map(), emCurso = new Map(), resultados = new Map();
    let persistente = Boolean(storage);
    const nome = id => {
        if (!Number.isSafeInteger(id) || id < 1) throw new Error('Cliente inválido.');
        return 'taromediunico.agendamento.' + id;
    };
    const guardar = (id, registro) => {
        memoria.set(id, registro);
        try { storage?.setItem(nome(id), JSON.stringify(registro)); } catch { persistente = false; }
    };
    const remover = id => {
        memoria.set(id, null); resultados.delete(id);
        try { storage?.removeItem(nome(id)); } catch { persistente = false; }
    };
    function ler(id) {
        const key = nome(id);
        if (memoria.has(id) && memoria.get(id) === null) return null;
        let r = memoria.get(id);
        if (!r) {
            let salvo;
            try { salvo = storage?.getItem(key); } catch { persistente = false; }
            if (!salvo) return null;
            try { r = JSON.parse(salvo); } catch { throw new Error('Registro local inválido. Confira suas consultas antes de agendar novamente.'); }
        }
        if (r.usuarioId !== id || !['PENDENTE', 'CONCLUIDA'].includes(r.estado) || typeof r.chave !== 'string' || !/^[\x21-\x7e]{1,191}$/.test(r.chave) ||
            r.estado === 'CONCLUIDA' && (!Number.isSafeInteger(r.consultaId) || r.consultaId < 1)) throw new Error('Registro local inválido. Confira suas consultas.');
        return { ...r, payload: payloadCanonico(r.payload) };
    }
    return {
        ler,
        get persistente() { return persistente; },
        preparar(id, payload) {
            const p = payloadCanonico(payload), anterior = ler(id);
            if (anterior) {
                if (anterior.estado === 'CONCLUIDA') throw new Error('Este pedido já foi confirmado. Inicie outra solicitação explicitamente.');
                if (JSON.stringify(anterior.payload) !== JSON.stringify(p)) throw new Error('Há uma solicitação em verificação. Retome o mesmo pedido antes de mudar os dados.');
                return anterior;
            }
            const r = { usuarioId: id, chave: gerarChave(), payload: p, estado: 'PENDENTE' };
            if (typeof r.chave !== 'string' || !/^[\x21-\x7e]{1,191}$/.test(r.chave)) throw new Error('Não foi possível criar uma chave segura.');
            guardar(id, r); return r;
        },
        executar(id, signal) {
            if (emCurso.has(id)) return emCurso.get(id);
            const r = ler(id);
            if (!r) return Promise.reject(new Error('Nenhuma solicitação para enviar.'));
            if (r.estado === 'CONCLUIDA') return Promise.resolve(resultados.get(id) || { consulta: { id: r.consultaId } });
            const promessa = Promise.resolve().then(() => enviar(r.payload, r.chave, signal)).then(resposta => {
                if (!Number.isSafeInteger(resposta?.consulta?.id) || resposta.consulta.id < 1) throw new Error('Resposta incompleta; confira a mesma solicitação novamente.');
                guardar(id, { ...r, estado: 'CONCLUIDA', consultaId: resposta.consulta.id }); resultados.set(id, resposta);
                return resposta;
            }).catch(erro => {
                if ([400, 403, 404, 422].includes(erro.status) || erro.codigo === 'HORARIO_INDISPONIVEL') remover(id);
                throw erro;
            }).finally(() => emCurso.delete(id));
            emCurso.set(id, promessa); return promessa;
        },
        nova(id) {
            if (emCurso.has(id) || ler(id)?.estado === 'PENDENTE') throw new Error('Confirme o resultado do pedido atual antes de iniciar outro.');
            remover(id);
        }
    };
}
let storage;
try { storage = globalThis.sessionStorage; } catch { /* Recuperacao na mesma aba em memoria. */ }
export const operacoesAgendamento = criarOperacoes({ storage });
