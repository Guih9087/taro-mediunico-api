'use strict';
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const raiz = path.resolve(__dirname, '../../..');
const MIGRATIONS = ['20261110000000_inicial', '20261113000000_atendimento_tempo_v1'];
const NOVOS = ['AtendimentoConsulta', 'PresencaAtendimento', 'IntervaloAtendimento', 'EventoAtendimento'];
const antigos = ['Usuario', 'PerfilTarologo', 'Consulta', 'Mensagem', 'MovimentoCarteira', 'Avaliacao', 'OperacaoIdempotente'];
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const ler = p => fs.readFileSync(path.join(raiz, p), 'utf8');
const normal = t => t.replace(/\r\n/g, '\n');
function modelosEsperados() {
    return [...ler('prisma/atendimento.schema.prisma').matchAll(/model (\w+)\s*\{([\s\S]*?)\n\}/g)].map(m => ({ name: m[1],
        fields: m[2].split('\n').map(l => /^\s*(\w+)\s+(\w+)(\?|\[\])?(?:\s|$)/.exec(l)).filter(Boolean)
            .map(f => ({ name: f[1], type: f[2], isRequired: f[3] !== '?', isList: f[3] === '[]' })) }));
}
function verificarClient(prisma, Prisma, { mesa = false } = {}) {
    const referencia = mesa ? 'prisma/candidatos/mesa-astral-v1/schema.prisma' : 'prisma/atendimento.schema.prisma';
    const ativo = normal(ler('prisma/schema.prisma'));
    const base = mesa ? ativo.split('// Cadastro profissional.')[0]
        .replace('  moderacao String @default("PUBLICO") @db.VarChar(16)\n  motivoDenuncia String? @db.VarChar(24)\n', '')
        .replace('  favoritos Favorito[] @relation("Favoritos")\n  favoritado Favorito[] @relation("Favoritado")\n', '')
        .replace('  agenda Json?\n', '')
        .replace('  notificacoes Notificacao[]\n', '')
        .replace('  oferta Json?\n', '')
        .replace('  sessoes SessaoConta[]\n  eventosSeguranca EventoSeguranca[] @relation("Alvo")\n  atosAdmin EventoSeguranca[] @relation("Autor")\n', '')
        .replace('  acessoConta AcessoConta?\n  cadastroProfissional CadastroProfissional?\n  revisoesProfissionais EventoProfissional[]\n', '').trim() : ativo.trim();
    if (Prisma?.prismaVersion?.client !== '6.19.3' || base !== normal(ler(referencia)).trim()) {
        throw new Error('SCHEMA_CLIENT_NAO_PROMOVIDO');
    }
    if (mesa) {
        require('../mesa-astral/preflight-candidato').verificarClientCandidato(Prisma, true);
        for (const m of Prisma.dmmf.datamodel.models) if (!prisma[m.name[0].toLowerCase() + m.name.slice(1)]) throw new Error('CLIENT_INCOMPATIVEL');
    } else verificarModelos(prisma, Prisma);
}
function verificarModelos(prisma, Prisma) {
    const modelos = Prisma?.dmmf?.datamodel?.models || [], esperados = modelosEsperados();
    if (modelos.length !== 11 || esperados.length !== 11 || [...antigos, ...NOVOS].some(n => !prisma[n[0].toLowerCase() + n.slice(1)])) throw new Error('CLIENT_INCOMPATIVEL');
    for (const e of esperados) {
        const m = modelos.find(m => m.name === e.name);
        if (!m || m.fields.length !== e.fields.length || e.fields.some(f => !m.fields.some(a =>
            ['name', 'type', 'isRequired', 'isList'].every(k => a[k] === f[k])))) throw new Error('CAMPOS_CLIENT_INCOMPATIVEIS');
    }
}
function checksums(nome) {
    const sql = ler(`prisma/migrations/${nome}/migration.sql`), lf = normal(sql);
    return [sha(sql), sha(lf), sha(lf.replace(/\n/g, '\r\n'))];
}
function verificarHistorico(lista, completo) {
    const esperado = completo ? MIGRATIONS : MIGRATIONS.slice(0, 1);
    if (lista.length !== esperado.length || lista.some((m, i) => m.nome !== esperado[i] || !m.fim || m.revertida !== null ||
        Number(m.passos) !== 1 || !checksums(m.nome).includes(m.checksum))) throw new Error('HISTORICO_INCOMPATIVEL');
}
async function verificarBanco(prisma, { conta = 'taro_dev', completo = true, inicioPolitica, mesa = false } = {}) {
    const [r] = await prisma.$queryRaw`SELECT DATABASE() AS banco,CURRENT_USER() AS conta,VERSION() AS versao,@@port AS porta,@@bind_address AS host,CURRENT_ROLE() AS papel`;
    if (r?.banco !== 'taromediunico_dev' || r.conta !== conta + '@127.0.0.1' || r.versao !== '8.4.13' || Number(r.porta) !== 3307 || r.host !== '127.0.0.1' || r.papel !== 'NONE') throw new Error('DESTINO_INCOMPATIVEL');
    const { estruturaEsperada, comparar, lerEstrutura } = require('../../../scripts/estrutura-inicial');
    let estrutura = await lerEstrutura(prisma);
    let contrato;
    if (mesa) {
        if (!completo) throw new Error('CONFIGURACAO_MESA_INCOMPATIVEL');
        contrato = await require('../../db/estrutura-mesa').verificarEstrutura(prisma, { cadastro: true, banco: 'taromediunico_dev' });
        // As mesmas verificações financeiras continuam sobre as onze tabelas originais.
        // O contrato integral acima já conferiu tipo e nulabilidade das adições.
        const adicionais = new Set(['perfiltarologo.agenda','perfiltarologo.oferta','avaliacao.moderacao','avaliacao.motivodenuncia']);
        estrutura.colunas = estrutura.colunas.filter(c=>!adicionais.has((c.tabela+'.'+c.nome).toLowerCase()));
        const novas = new Set(['patrocinador','notificacao','favorito','sessaoconta','eventoseguranca','envioprofissional','orientacaoprofissional','acessoconta','cadastroprofissional','arquivoprofissional','assinaturaprofissional','eventoprofissional','mesaastral','tiragemastral','cartatiragemastral','posicaomesaastral','operacaomesaastral']);
        estrutura = Object.fromEntries(Object.entries(estrutura).map(([k,v]) => [k,
            k === 'historico' ? v.slice(0,2) : v.filter(x => !novas.has((k === 'tabelas' ? x.nome : x.tabela).toLowerCase()))]));
    }
    verificarHistorico(estrutura.historico, completo);
    const nomes = [...antigos, ...(completo ? NOVOS : []), '_prisma_migrations'].map(n => n.toLowerCase()).sort();
    if (JSON.stringify(estrutura.tabelas.map(t => t.nome.toLowerCase()).sort()) !== JSON.stringify(nomes) ||
        estrutura.tabelas.some(t => t.engine !== 'InnoDB' || t.tipo !== 'BASE TABLE' || t.collation !== 'utf8mb4_unicode_ci')) throw new Error('TABELAS_INCOMPATIVEIS');
    const velha = estruturaEsperada(ler(`prisma/migrations/${MIGRATIONS[0]}/migration.sql`));
    const permitido = n => antigos.some(a => a.toLowerCase() === n.toLowerCase()) || n === '_prisma_migrations';
    const base = Object.fromEntries(Object.entries(estrutura).map(([k, v]) => [k,
        k === 'historico' ? v.slice(0, 1) : v.filter(l => permitido(k === 'tabelas' ? l.nome : l.tabela))]));
    const validada = comparar(velha, base, estrutura.historico[0].checksum);
    if (!validada.aprovada) throw new Error('ESTRUTURA_BASE_INCOMPATIVEL');
    if (completo) {
        await require('../../db/estrutura-atendimento').verificarMetadadosNovos(prisma);
        const sql = ler(`prisma/migrations/${MIGRATIONS[1]}/migration.sql`);
        const nomesChecks = [...sql.matchAll(/ADD CONSTRAINT `([^`]+)` CHECK/g)].map(m => m[1].toLowerCase());
        const novosChecks = estrutura.checks.filter(c => !permitido(c.tabela));
        if (novosChecks.length !== 16 || JSON.stringify(novosChecks.map(c => c.nome.toLowerCase()).sort()) !== JSON.stringify(nomesChecks.sort()) ||
            novosChecks.some(c => c.efetivo !== 'YES' || !c.expressao) || estrutura.fks.length !== 19 ||
            estrutura.fks.some(f => f.bancoReferencia !== 'taromediunico_dev')) throw new Error('CONSTRAINTS_INCOMPATIVEIS');
        const [estados] = await prisma.$queryRaw`SELECT COUNT(*) AS quantidade FROM AtendimentoConsulta a JOIN Consulta c ON c.id=a.idConsulta
            WHERE c.status <> CASE WHEN a.estadoLiquidacao='CONCLUIDA' THEN CASE WHEN a.iniciadoEm IS NULL THEN 'CANCELADO' ELSE 'FINALIZADO' END
            ELSE CASE WHEN a.iniciadoEm IS NULL THEN 'AGENDADO' ELSE 'EM_ANDAMENTO' END END`;
        if (Number(estados?.quantidade) !== 0) throw new Error('ESTADO_CONSULTA_DIVERGENTE');
    }
    const [legado] = completo
        ? await prisma.$queryRaw`SELECT COUNT(*) AS quantidade FROM Consulta c LEFT JOIN AtendimentoConsulta a ON a.idConsulta=c.id WHERE c.status IN ('AGENDADO','EM_ANDAMENTO') AND a.idConsulta IS NULL`
        : await prisma.$queryRaw`SELECT COUNT(*) AS quantidade FROM Consulta WHERE status IN ('AGENDADO','EM_ANDAMENTO')`;
    if (Number(legado?.quantidade) !== 0) throw new Error('LEGADOS_ATIVOS_EXIGEM_DECISAO');
    const [reservas] = await prisma.$queryRaw`SELECT COUNT(*) AS quantidade FROM OperacaoIdempotente WHERE estado='PROCESSANDO'`;
    if (Number(reservas?.quantidade) !== 0) throw new Error('RESERVAS_PENDENTES_EXIGEM_REVISAO');
    if (completo && inicioPolitica !== undefined) {
        const [politicas] = await prisma.$queryRaw`SELECT COUNT(*) AS quantidade FROM AtendimentoConsulta a JOIN Consulta c ON c.id=a.idConsulta WHERE a.politicaVersao<>'TEMPO_V1' OR c.criadoEm<${new Date(inicioPolitica)}`;
        if (Number(politicas?.quantidade) !== 0) throw new Error('MARCO_POLITICA_INCOMPATIVEL');
    }
    return { banco: r.banco, migrations: contrato?.migrations ?? estrutura.historico.length, tabelasAplicacao: contrato?.tabelasAplicacao ?? nomes.length - 1, legadosAtivos: 0 };
}
// No modo inativo, não abrir a aplicação antiga sobre atendimentos protegidos.
async function verificarInativo(prisma) {
    const [mesa] = await prisma.$queryRaw`SELECT COUNT(*) AS quantidade FROM information_schema.TABLES WHERE TABLE_SCHEMA='taromediunico_dev' AND TABLE_NAME='MesaAstral'`;
    if (Number(mesa?.quantidade) !== 0) throw new Error('MESA_PERSISTENTE_EXIGE_PROTECAO_ATIVA');
    const [r] = await prisma.$queryRaw`SELECT COUNT(*) AS quantidade FROM information_schema.TABLES WHERE TABLE_SCHEMA='taromediunico_dev' AND TABLE_NAME='AtendimentoConsulta'`;
    if (Number(r?.quantidade) !== 0) {
        const [a] = await prisma.$queryRaw`SELECT COUNT(*) AS quantidade FROM AtendimentoConsulta`;
        if (Number(a?.quantidade) !== 0) throw new Error('PROTECAO_DESLIGADA_COM_ATENDIMENTOS_PERSISTIDOS');
    }
}
module.exports = { MIGRATIONS, NOVOS, verificarClient, verificarModelos, verificarHistorico, verificarBanco, verificarInativo, modelosEsperados, checksums };
