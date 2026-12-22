'use strict';
const { Prisma } = require('@prisma/client');
const { transacaoSegura } = require('../../db/helpers');
const dia = 86400000;
function politica(env = process.env) {
    function prazo(chave, padrao) {
        const valor = env['CADASTRO_' + chave + '_DIAS'] ?? String(padrao);
        if (!/^[1-9]\d{0,3}$/.test(valor)) throw new Error('Prazo de retenção inválido.');
        return Number(valor);
    }
    const grupo = (nome, a, b) => ({ identidade: prazo(nome + '_IDENTIDADE', a), comprovante: prazo(nome + '_COMPROVANTE', b) });
    return { APROVADO: grupo('APROVADO', 7, 90), RECUSADO: grupo('RECUSADO', 7, 30), ABANDONADO: grupo('ABANDONADO', 30, 60) };
}
async function expurgar(banco, prazos, agora = new Date()) {
    let cursor = 0, total = 0;
    for (;;) {
        const lote = await banco.cadastroProfissional.findMany({ where: { usuarioId: { gt: cursor }, legado: false,
            OR: [{ estado: { not: 'ENVIADO' } }, { usuario: { ativo: false } }] },
            select: { usuarioId: true }, orderBy: { usuarioId: 'asc' }, take: 100 });
        if (!lote.length) return total;
        for (const { usuarioId } of lote) {
            cursor = usuarioId;
            total += await transacaoSegura(banco, async tx => {
                const where = { usuarioId };
                const c = await tx.cadastroProfissional.findUnique({ where, include: { usuario: { select: { ativo: true, nome: true, tipo: true } } } });
                if (!c || (c.estado === 'ENVIADO' && c.usuario.ativo) || c.legado) return 0;
                const p = prazos[c.estado] || prazos.ABANDONADO;
                const idade = agora - c.atualizadoEm;
                const data = {};
                let apagados = 0;
                if (c.desafio && c.desafio.expira <= agora.getTime()) data.desafio = Prisma.DbNull;
                if (idade >= p.identidade * dia) {
                    const r = await tx.arquivoProfissional.updateMany({ where: { usuarioId, hash: { not: null },
                        ...(c.estado === 'APROVADO' && c.usuario.ativo ? { tipo: { not: 'foto' } } : {}) }, data: { conteudo: null, hash: null } });
                    apagados += r.count;
                    if (c.nomeCompleto || c.emailVerificado || c.motivo || c.desafio || c.assinaturaId) {
                        Object.assign(data, { nomeCompleto: null, emailVerificado: null, verificadoEm: null,
                            motivo: null, item: null, desafio: Prisma.DbNull, assinaturaId: null });
                    }
                    const nomeInicial = c.usuario.tipo === 'CLIENTE' ? '' : c.usuario.nome;
                    if (!prazos[c.estado] && (c.estado !== 'RASCUNHO' || c.experiencia || c.baralhos || c.apresentacao || c.nomeProfissional !== nomeInicial))
                        Object.assign(data, { estado: 'RASCUNHO', nomeProfissional: nomeInicial, experiencia: null, baralhos: null, apresentacao: '', corrigido: false });
                }
                if (idade >= p.comprovante * dia) {
                    const r = await tx.assinaturaProfissional.updateMany({ where: { usuarioId, comprovante: { not: Prisma.DbNull } },
                        data: { comprovante: Prisma.DbNull } });
                    apagados += r.count;
                    if (c.assinaturaId) data.assinaturaId = null;
                }
                if (apagados || Object.keys(data).some(k => k !== 'desafio')) data.revisao = { increment: 1 };
                if (Object.keys(data).length) await tx.cadastroProfissional.update({ where, data });
                return apagados;
            });
        }
    }
}
module.exports = { politica, expurgar };
