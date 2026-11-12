export function criarMensagens(idConsulta, limite = 300) {
    const mensagens = new Map();
    function adicionar(lista) {
        let mudou = false;
        for (const m of Array.isArray(lista) ? lista : []) {
            if (m?.idConsulta !== idConsulta || !Number.isSafeInteger(m.idEmissor) || m.idEmissor < 1 ||
                !['CLIENTE', 'TAROLOGO'].includes(m.tipoEmissor) || typeof m.emissor !== 'string' || m.emissor.length > 100 ||
                typeof m.mensagem !== 'string' || !m.mensagem.trim() || m.mensagem.length > 2000 ||
                typeof m.horario !== 'string' || !Number.isFinite(new Date(m.horario).getTime())) continue;
            const chave = Number.isSafeInteger(m.id) && m.id > 0 ? 'id:' + m.id :
                'legado:' + JSON.stringify([m.idConsulta, m.idEmissor, m.tipoEmissor, m.horario, m.mensagem]);
            if (mensagens.has(chave)) continue;
            mensagens.set(chave, { chave, id: m.id, idConsulta, idEmissor: m.idEmissor, tipoEmissor: m.tipoEmissor,
                emissor: m.emissor, mensagem: m.mensagem, horario: m.horario }); mudou = true;
        }
        if (mensagens.size > limite) for (const m of listar().slice(0, mensagens.size - limite)) mensagens.delete(m.chave);
        return mudou;
    }
    function listar() {
        return [...mensagens.values()].sort((a,b) => new Date(a.horario) - new Date(b.horario) || (a.id || 0) - (b.id || 0));
    }
    return { adicionar, listar };
}
export const mensagemPropria = (m, usuario) => m.idEmissor === usuario.id && m.tipoEmissor === usuario.tipo;
export const permiteMensagens = status => ['AGENDADO', 'EM_ANDAMENTO'].includes(status);
