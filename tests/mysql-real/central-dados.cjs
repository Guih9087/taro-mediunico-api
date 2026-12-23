'use strict';
const { randomUUID } = require('node:crypto');
const { amostra, validarImagem, tipos } = require('../../src/services/cadastro/arquivos');
const { calcularLiquidacao } = require('../../src/services/atendimento/liquidacao');
const { versao } = require('../../src/services/cadastro/historico');

module.exports = async ({ db, senha, admin, docs }) => {
    const senhaTeste = require('bcryptjs').hashSync(senha, 10);
    const hoje = new Date(), antes = n => new Date(+hoje - n * 3600000);
    const criar = (nome, email, outros = {}) => db.usuario.create({ data: {
        nome, email: email + '@example.test', senha: senhaTeste, tipo: 'CLIENTE', ...outros } });
    await db.usuario.update({ where: { id: 2 }, data: { nome: 'Clara Horizonte',
        acessoConta: { create: { celular: '+5511900000001', celularVerificadoEm: antes(3), emailVerificadoEm: antes(4) } } } });
    const bloqueada = await criar('Marina Brisa', 'marina', { ativo: false });
    const texto = 'Atendimento com escuta e atenção.\n\nCarreira e relações pessoais.';
    const perfil = { especialidade: 'Carreira, Amor', valorMinutoCentavos: 275, valorConsultaCentavos: 5500,
        bio: texto, disponivel: true };
    async function candidata(nome, email, estado, tipo = 'CLIENTE') {
        const aprovado = estado === 'APROVADO', edicao = estado === 'CORRECAO';
        const u = await criar(aprovado ? 'Aurora Horizonte' : nome, email, { tipo, saldoCentavos: aprovado ? 11250 : 0,
            perfilTarologo: { create: { ...perfil, status: aprovado ? 'APROVADO' : 'PENDENTE' } } });
        const usuarioId = u.id, assinaturaId = randomUUID();
        const arquivos = tipos.map(t => ({ tipo: t, ...validarImagem(t, amostra(t, 2)) }));
        const comprovante = { usuarioId, id: assinaturaId, nomeCompleto: 'Nome Civil Sintético', email: u.email,
            assinadoEm: antes(46).toISOString(), aceite: true, ciencia: true, textos: docs };
        const assinatura = { id: assinaturaId, assinadoEm: antes(46), comprovante };
        const cadastro = { usuarioId, nomeProfissional: nome, nomeCompleto: comprovante.nomeCompleto,
            apresentacao: texto, experiencia: 'Leituras há oito anos.\n\nFormação contínua.', baralhos: 'Petit Lenormand, Tarot de Marselha',
            estado, assinaturaId, revisao: 8, emailVerificado: u.email, verificadoEm: antes(47) };
        await db.cadastroProfissional.create({ data: { ...cadastro, arquivos: { create: arquivos }, assinaturas: { create: assinatura } } });
        const envio = versao({ ...cadastro, arquivos, assinaturas: [assinatura], usuario: { perfilTarologo: perfil } }, 8, antes(14));
        await db.envioProfissional.create({ data: envio });
        const decisao = (revisao, acao, n) => db.eventoProfissional.create({ data: { usuarioId, revisao, acao,
            revisorId: admin.id, criadoEm: antes(n), ...(acao === 'CORRECAO' && { orientacao: { create: {
                itens: ['documento','experiencia'], motivo: 'Reenvie o documento legível e detalhe sua experiência.' } } }) } });
        if (aprovado) {
            await db.envioProfissional.create({ data: { ...envio, revisao: 5, enviadoEm: antes(40),
                arquivos: { ...envio.arquivos, documento: validarImagem('documento', amostra('documento', 1)).hash },
                perfil: { ...envio.perfil, experiencia: 'Primeira versão' } } });
            await decisao(5, 'CORRECAO', 30);
            await decisao(8, 'APROVADO', 13);
            await db.perfilTarologo.update({ where: { usuarioId }, data: { valorMinutoCentavos: 500, bio: texto + '\n\nAgenda aberta.' } });
        }
        if (edicao) {
            await decisao(8, 'CORRECAO', 12);
            await db.cadastroProfissional.update({ where: { usuarioId }, data: {
                nomeProfissional: 'INEDITO', experiencia: 'RASCUNHO-SECRETO', nomeCompleto: 'Identidade inédita' } });
        }
        return u;
    }
    const dupla = await candidata('Aurora das Cartas','aurora','APROVADO');
    const candidataNova = await candidata('Íris do Vale','iris','ENVIADO','TAROLOGO');
    const editando = await candidata('Violeta do Sol','violeta','CORRECAO');
    await db.usuario.createMany({ data: Array.from({ length: 13 }, (_,i) => ({ nome: 'Exemplo ' + (i+1),
        tipo: 'CLIENTE', email: 'exemplo' + i + '@example.test', senha: senhaTeste })) });
    async function movimento(idUsuario, tipo, valorCentavos, n, idConsulta) {
        return db.movimentoCarteira.create({ data: { idUsuario, tipo, valorCentavos, idConsulta, criadoEm: antes(n), chaveIdempotencia: randomUUID() } });
    }
    await movimento(2, 'CREDITO_DEMO', 13720, 10);
    await movimento(dupla.id, 'CREDITO_DEMO', 14000, 10);
    async function atender(idCliente, idTarologo, parcial, nota) {
        const dataHora = antes(8), fimPrevisto = new Date(+dataHora + 600000);
        const c = await db.consulta.create({ data: { idCliente, idTarologo, dataHora, fimPrevisto, duracaoMinutos: 10,
            valorCentavos: 2750, valorMinutoCentavosAplicado: 275, status: 'FINALIZADO' } });
        const idConsulta = c.id;
        await movimento(idCliente, 'DEBITO_CONSULTA', -2750, 9, idConsulta);
        if (parcial) {
            const encerradoEm = new Date(+dataHora + 300000);
            const valores = calcularLiquidacao({ tarifaMinutoCentavos: 275, duracaoMinutos: 10, debitoOriginalCentavos: 2750, tempoFaturavelMs: 300000 });
            const m = await movimento(2, 'ESTORNO_CONSULTA', valores.estornoCentavos, 7, idConsulta);
            await db.atendimentoConsulta.create({ data: { idConsulta, politicaVersao: 'TEMPO_V1', geracaoProcesso: randomUUID(),
                estado: 'ENCERRADO', inicioPrevisto: dataHora, fimPrevisto, duracaoContratadaMs: 600000,
                tarifaMinutoCentavos: 275, iniciadoEm: dataHora, ultimoProcessadoEm: encerradoEm, encerradoEm,
                motivoEncerramento: 'MANUAL', estadoLiquidacao: 'CONCLUIDA', ...valores, liquidadoEm: antes(7), idMovimentoEstorno: m.id } });
            await db.mesaAstral.create({ data: { idConsulta, instancia: randomUUID(), eventoId: randomUUID(), acao: 'ENCERRAR',
                fase: 'ENCERRADA', tiragens: { create: { id: randomUUID(), sistemaId: 'petit-lenormand', edicaoId: 'teste',
                    catalogoVersao: 1, artesVersao: '1', metodoId: 'linha-tres', quantidade: 3, catalogo: { segredo: 'Carta oculta' },
                    fase: "ENCERRADA", encerradaEm: encerradoEm } } } });
        }
        await db.avaliacao.create({ data: { idCliente, idTarologo, idConsulta, nota, comentario: 'Ótima experiência! ' + 'Á'.repeat(650) } });
        return idConsulta;
    }
    const recebida = await atender(2, dupla.id, true, 5), feita = await atender(dupla.id, 1, false, 4);
    return { dupla, editando, candidataNova, bloqueada, recebida, feita };
};
