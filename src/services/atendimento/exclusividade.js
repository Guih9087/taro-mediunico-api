'use strict';
const NOME = 'taromediunico_dev:atendimento:TEMPO_V1';
/** Conexão EXCLUSIVA, mantida em transação interativa para fixar a sessão do
 * advisory lock. Nenhuma tabela é lida/escrita nela. Nunca usar o pool financeiro.
 * Falha/timeout fecha o client dedicado, inclusive se RELEASE_LOCK for impossível.
 */
async function adquirirExclusividade(cliente, aoPerder = () => {}) {
    let liberar, timer, pendente = false, vivo = false, encerrando = false, verificarSessao;
    let resolver, rejeitar;
    const pronto = new Promise((r, j) => { resolver = r; rejeitar = j; });
    const sinal = new Promise(r => { liberar = r; });
    function perder() {
        if (encerrando) return;
        const estavaVivo = vivo; vivo = false; clearInterval(timer); liberar();
        if (estavaVivo) aoPerder();
    }
    const transacao = cliente.$transaction(async tx => {
        const [r] = await tx.$queryRaw`SELECT GET_LOCK('taromediunico_dev:atendimento:TEMPO_V1',0) AS adquirido, CONNECTION_ID() AS conexao`;
        if (Number(r?.adquirido) !== 1 || !Number.isSafeInteger(Number(r.conexao))) throw new Error('INSTANCIA_JA_ATIVA');
        const dono = Number(r.conexao); vivo = true;
        verificarSessao = async () => {
            const [s] = await tx.$queryRaw`SELECT IS_USED_LOCK('taromediunico_dev:atendimento:TEMPO_V1') = CONNECTION_ID() AS valido`;
            if (Number(s?.valido) !== 1) throw new Error('EXCLUSIVIDADE_PERDIDA');
        };
        resolver({ dono });
        try { await sinal; }
        finally { await tx.$queryRaw`SELECT RELEASE_LOCK('taromediunico_dev:atendimento:TEMPO_V1') AS liberado`; }
    }, { isolationLevel: 'ReadCommitted', maxWait: 5000, timeout: 2147483647 });
    const fim = transacao.catch(erro => {
        perder();
        const codigo = erro.code || erro.errorCode;
        rejeitar(Object.assign(new Error('Exclusividade MySQL recusada ou perdida.'),
            { code: /^P\d{4}$/.test(codigo || '') ? codigo : 'EXCLUSIVIDADE_RECUSADA' }));
    })
        .finally(async () => {
            vivo = false; clearInterval(timer);
            try { await cliente.$disconnect(); } catch { throw new Error('Encerramento da sessão exclusiva não confirmado.'); }
        });
    fim.catch(() => { perder(); }); // Notifica imediatamente; encerrar() também aguarda e propaga falha de fechamento.
    let dono;
    try { ({ dono } = await pronto); }
    catch (e) { await fim; throw e; }
    timer = setInterval(async () => {
        if (pendente || !vivo) return;
        pendente = true;
        try { await verificarSessao(); } catch { perder(); }
        finally { pendente = false; }
    }, 5000);
    timer.unref?.();
    return Object.freeze({
        async validar(tx) {
            if (!vivo || encerrando) throw new Error('EXCLUSIVIDADE_INDISPONIVEL');
            try {
                const [r] = await tx.$queryRaw`SELECT IS_USED_LOCK('taromediunico_dev:atendimento:TEMPO_V1') AS dono`;
                if (Number(r?.dono) !== dono) throw new Error('EXCLUSIVIDADE_PERDIDA');
            } catch { perder(); throw new Error('EXCLUSIVIDADE_INDISPONIVEL'); }
        },
        async encerrar() { encerrando = true; vivo = false; clearInterval(timer); liberar(); await fim; }
    });
}
module.exports = { NOME, adquirirExclusividade };
