'use strict';
const fs = require('node:fs'), path = require('node:path');
function verificarClientCandidato(Prisma, cadastro = false) {
    const texto = fs.readFileSync(path.resolve(__dirname, cadastro ? '../../../prisma/schema.prisma' : '../../../prisma/candidatos/mesa-astral-v1/schema.prisma'), 'utf8');
    const esperado = [...texto.matchAll(/^model (\w+)\s*\{([\s\S]*?)\n\}/gm)].map(m => ({ nome: m[1],
        campos: m[2].split('\n').map(l => /^\s*(\w+)\s+(\w+)(\?|\[\])?(?:\s|$)/.exec(l)).filter(Boolean)
            .map(c => ({ name: c[1], type: c[2], isRequired: c[3] !== '?', isList: c[3] === '[]' })) }));
    const modelos = Prisma?.dmmf?.datamodel?.models;
    if (Prisma?.prismaVersion?.client !== '6.19.3' || esperado.length !== (cadastro ? 23 : 16) || modelos?.length !== esperado.length)
        throw new Error('CLIENT_MESA_CANDIDATO_INCOMPATIVEL');
    for (const e of esperado) {
        const m = modelos.find(m => m.name === e.nome);
        if (!m || m.fields.length !== e.campos.length || e.campos.some(c => !m.fields.some(f =>
            ['name', 'type', 'isRequired', 'isList'].every(k => c[k] === f[k])))) throw new Error('CAMPOS_MESA_CANDIDATOS_INCOMPATIVEIS');
    }
    return { modelos: esperado.length, versaoClient: Prisma.prismaVersion.client };
}
module.exports = { verificarClientCandidato };
