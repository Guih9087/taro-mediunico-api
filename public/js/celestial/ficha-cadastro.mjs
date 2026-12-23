import { el, carregar, aviso, vazio } from './ui.mjs';
import { momento, valor, botao, bloco, grade, nota, papeis, estados, protegido, paginar, detalhe, opcoes } from './ficha-componentes.mjs';

const restrito = () => aviso('A consulta das candidaturas exige autorização de revisor.');
function ler(ctx, rota, exibir) {
    const alvo = el('div');
    carregar(alvo, ctx.signal, () => ctx.api(rota, ctx.signal), exibir);
    return alvo;
}
const verificacao = v => v ? 'Confirmado em ' + momento(v) : 'Sem confirmação registrada';
const conta = r => r.ativo ? 'Ativa' : 'Bloqueada';
const foto = r => r.foto ? el('img', { src: r.foto, class: 'ficha-foto', alt: 'Foto pública de ' + r.nomeProfissional }) : null;
export function dados(ctx) {
    const r = ctx.resumo;
    const civil = r.profissional && r.revisaoPermitida && r.candidatura && r.candidatura !== 'RASCUNHO';
    return ler(ctx, 'dados', d => el('div', { class: 'ficha-colunas' },
        bloco('Identificação', grade([['Nome de exibição', r.nomeExibicao], ['Nome profissional', r.nomeProfissional],
            ['Nome civil', civil ? 'Protegido · último envio' : 'Sem dado disponível'], ['Perfis vinculados', papeis(r)],
            ['Situação da conta', conta(r)], ['Cadastro', momento(r.criadoEm)], ['Atualização da conta', momento(d.atualizadoEm)],
            ['Último acesso', 'Sem registro']]),
            civil ? protegido(ctx, 'Consultar nome civil', 'nome-civil', p =>
                grade([['Nome civil', p.nomeCompleto], ['Revisão', p.revisao]])) : null),
        bloco('Contatos', grade([['E-mail', d.email], ['Verificação do e-mail', verificacao(d.emailVerificadoEm)],
            ['Celular', d.telefone], ['Verificação do celular', verificacao(d.celularVerificadoEm)]]),
            nota('Os contatos estão ocultos. Informe a finalidade para consultá-los.'),
            protegido(ctx, 'Ver contatos', 'contatos', p => grade([['E-mail', p.email], ['Celular', p.telefone]])))));
}
export function seguranca(ctx) {
    return ler(ctx, 'seguranca', s => bloco('Segurança e acessos', grade([['Conta', conta(s)],
        ['Perfil profissional', estados[s.statusProfissional]], ['E-mail', verificacao(s.emailVerificadoEm)],
        ['Celular', verificacao(s.celularVerificadoEm)], ['Último acesso', 'Sem registro'], ['Última troca de senha', 'Sem registro']]),
        nota('O sistema não mantém histórico consultável de logins, recuperações de conta ou bloqueios.')));
}
function lerPerfil(p) {
    return el('div', { class: 'ficha-pilha' }, grade([['Nome profissional', p.nomeProfissional],
        ['Especialidades', p.especialidade], ['Baralhos', p.baralhos],
        ['Por minuto', valor(p.valorMinutoCentavos)], ['Referência da consulta', valor(p.valorConsultaCentavos)]]),
        grade([['Apresentação', p.apresentacao], ['Experiência profissional', p.experiencia]], 'ficha-textos'));
}
function versao(ctx, revisao) {
    return botao('Ver revisão ' + revisao, () => detalhe(ctx, 'Candidatura · revisão ' + revisao, sub =>
        sub.area.append(ler(sub, 'versoes/' + revisao, v => bloco('Dados enviados', nota(momento(v.enviadoEm)), lerPerfil(v.perfil))))));
}
export function profissional(ctx) {
    const r = ctx.resumo;
    return ler(ctx, 'profissional', ({ atual, ultimo, aprovacao }) => el('div', { class: 'ficha-pilha' },
        bloco('Perfil atual', grade([['Situação profissional', estados[r.situacao]], ['Candidatura', estados[r.candidatura]],
            ['Aprovação', momento(aprovacao?.data)], ['Catálogo', atual?.noCatalogo ? 'Publicado' : 'Fora do catálogo'],
            ['Disponibilidade', atual ? (atual.disponivel ? 'Disponível' : 'Indisponível') : null]]),
            atual ? [foto(r), lerPerfil(atual)] : nota('Sem perfil publicado. Alterações privadas ficam ocultas até o envio formal.')),
        !r.revisaoPermitida ? restrito() : bloco('Última candidatura enviada',
            ultimo?.perfil ? [nota('Revisão ' + ultimo.revisao + ' · ' + momento(ultimo.enviadoEm)), lerPerfil(ultimo.perfil)] :
                nota('Nenhuma versão enviada disponível.')),
        aprovacao ? bloco('Versão aprovada', nota(momento(aprovacao.data)), versao(ctx, aprovacao.revisao)) : null));
}
const arquivos = { foto: 'Foto de perfil', selfie: 'Selfie privada', documento: 'Documento de identificação', comprovante: 'Comprovante de assinatura', nome: 'Nome civil' };
async function imagem(blob, sub) {
    const bitmap = await createImageBitmap(blob);
    const tela = el('canvas', { width: bitmap.width, height: bitmap.height, 'aria-label': 'Imagem protegida', role: 'img' });
    try { tela.getContext('2d').drawImage(bitmap, 0, 0); } finally { bitmap.close(); }
    sub.signal.addEventListener('abort', () => { tela.width = 0; }, { once: true });
    const ampliar = botao('Ampliar', () => {
        ampliar.textContent = tela.classList.toggle('ampliada') ? 'Ajustar à janela' : 'Ampliar';
    });
    return el('div', { class: 'ficha-pilha' }, ampliar, el('div', { class: 'ficha-imagem' }, tela));
}
function comprovante(c) {
    return el('div', { class: 'ficha-pilha' }, grade([['Nome civil', c.nomeCompleto], ['E-mail na assinatura', c.email],
        ['Assinatura', momento(c.assinadoEm)], ['Termos aceitos', c.aceite ? 'Sim' : 'Sem registro'], ['Ciência do aviso', c.ciencia ? 'Sim' : 'Sem registro']]),
        [c.termos,c.aviso].map(t => bloco(t.titulo, nota(t.versao), el('p', { class: 'ficha-texto' }, t.conteudo))));
}
export function documentos(ctx) {
    if (!ctx.resumo.revisaoPermitida) return restrito();
    return paginar(ctx, 'documentos', (r, sub) => [
        r.prazos ? nota('Prazos de retenção · identidade por ' + r.prazos.identidade + ' dias e comprovante por ' + r.prazos.comprovante + ' dias. A foto pública de um perfil ativo aprovado é preservada.') : null,
        ctx.resumo.candidatura === 'CORRECAO' ? aviso('Imagens protegidas até o reenvio da candidatura.') : null,
        !r.dados.length ? vazio('Sem documentos disponíveis', 'Nenhum envio formal com arquivos consultáveis.') : null,
        r.dados.map(d => {
            const rota = 'documentos/' + d.revisao + '/';
            return bloco('Revisão ' + d.revisao, nota('Envio · ' + momento(d.enviadoEm)),
                d.expurgadoEm ? nota('Retenção aplicada em ' + momento(d.expurgadoEm)) : null,
                el('div', { class: 'ficha-arquivos' }, [...d.imagens, { tipo: 'comprovante', disponivel: d.comprovante }].map(a => {
                    const recibo = a.tipo === 'comprovante';
                    return el('div', {}, el('strong', {}, arquivos[a.tipo]), nota(a.disponivel ?
                        (a.substituido ? 'Substituído neste envio' : 'Disponível') : 'Indisponível'),
                    a.disponivel ? protegido(sub, 'Ver ' + arquivos[a.tipo].toLowerCase(), rota + a.tipo,
                        recibo ? comprovante : imagem, !recibo) : null);
                })),
                grade([['Assinatura', momento(d.assinadoEm)], ['Versão dos termos', d.termos], ['Aviso de privacidade', d.aviso]]));
        })]);
}
const acoes = { ...estados, CONTA: 'Conta criada', ENVIO: 'Candidatura enviada', REENVIO: 'Candidatura reenviada',
    APROVADO: 'Candidatura aprovada', RECUSADO: 'Candidatura recusada' };
const itens = { ...arquivos, nomeCompleto: 'Nome civil', nomeProfissional: 'Nome profissional', apresentacao: 'Apresentação',
    experiencia: 'Experiência', especialidade: 'Especialidades', valorConsulta: 'Referência', valorMinuto: 'Tarifa', baralhos: 'Baralhos' };
export function historico(ctx) {
    const filtros = ctx.resumo.profissional && ctx.resumo.revisaoPermitida ?
        el('form', { class: 'ficha-filtros' }, opcoes('eventos', 'Eventos da linha do tempo',
            { CANDIDATURA: 'Conta e candidatura', TODOS: 'Todos, incluindo acessos de revisores' })) : null;
    return paginar(ctx, 'historico', (r, sub) => [
        !ctx.resumo.revisaoPermitida && ctx.resumo.profissional ? restrito() : null,
        el('ol', { class: 'ficha-tempo' }, r.dados.map(e => {
            const [origem, tipo] = e.acao.split('_');
            const titulo = acoes[e.acao] || (arquivos[tipo] ?
                (origem === 'LER' ? 'Conferência na fila · ' : 'Consulta na ficha · ') + arquivos[tipo] : 'Evento registrado');
            return el('li', {}, el('h3', {}, titulo), nota([momento(e.data), e.revisao && 'Revisão ' + e.revisao,
                e.revisorId && 'Administrador #' + e.revisorId].filter(Boolean).join(' · ')),
                e.itens?.length ? el('p', {}, e.itens.map(i => itens[i] || i).join(' · ')) : null,
                e.motivo ? el('p', { class: 'ficha-texto' }, e.motivo) : null, e.consultavel ? versao(sub, e.revisao) : null);
        })), nota('Bloqueios e desbloqueios são registrados no log administrativo, sem histórico por conta no banco.')], filtros);
}
