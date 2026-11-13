'use strict';
// Esta entrega não oferece ativação de produção/dev por variável de ambiente.
// A futura autorização exige migration, client candidato, preflight e política de legado.
let atual = null;
function validarIntencaoAtivacao(env = process.env) {
    if (env.ATENDIMENTO_PROTEGIDO !== undefined && env.ATENDIMENTO_PROTEGIDO !== 'false') {
        throw new Error('Ativação do atendimento protegido requer autorização posterior e preflight do schema/client.');
    }
}
function obterAtendimento() { return atual; }
function instalarFixture(coordenador) {
    if (process.env.NODE_ENV !== 'test' || process.env.DATABASE_MODE !== 'memory' || atual) {
        throw new Error('Injeção reservada a fixtures isoladas, sem MySQL.');
    }
    atual = coordenador;
    return () => { if (atual === coordenador) { coordenador.dispose(); atual = null; } };
}
module.exports = { obterAtendimento, validarIntencaoAtivacao, instalarFixture };
