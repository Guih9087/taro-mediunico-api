import { publicidade } from './patrocinios.mjs';
import { favorito, listarFavoritos } from './favoritos.mjs';
import { resumoOferta, filtrarCatalogo } from './oferta.mjs';
import { sessao, destinoPerfil } from './session.mjs';
import { requisitar } from './api.mjs';
import { el, dinheiro, carregar, vazio, link } from './ui.mjs';

export function catalogo(signal) {
    const lista = el('div', { class: 'catalog-grid', id: 'lista-tarologos' });
    const usuario = sessao.ler()?.usuario;
    const cliente = usuario?.tipo==='CLIENTE';
    carregar(lista, signal, () => Promise.all([requisitar('/tarologos', { signal }),
        cliente ? listarFavoritos(signal).catch(()=>null) : null]), ([dados,itens]) => {
        const ids = itens && new Set(itens.map(t=>t.id));
        if (!Array.isArray(dados)) throw new Error('Não foi possível interpretar o catálogo.');
        if (!dados.length) return vazio('Novos encontros estão por vir', 'Ainda não há profissionais aprovados no catálogo. Volte em breve.');
        return filtrarCatalogo(dados, parte => el('div', { class: 'cards-grid' }, parte.map(t => el('article', { class: 'reader-card' },
            el('div', { class: 'reader-top' }, t.foto ? el('img', { class: 'avatar', alt: '', src: t.foto, width: 56, height: 56 }) : el('span', { class: 'avatar', 'aria-hidden': 'true' }, String(t.nome || '?').trim().slice(0, 1).toUpperCase()),
                el('span', { class: 'availability' }, t.disponivel ? 'Disponível' : 'Indisponível no momento')),
            el('h3', {}, t.nome), el('p', { class: 'specialty' }, t.especialidade || 'Leitura de tarot'),
            el('details', {}, el('summary', {}, 'Conheça o profissional'), resumoOferta(t.oferta), el('p', { class: 'bio' }, t.bio || 'Este profissional ainda não adicionou uma apresentação.'), t.experiencia ? el('p', { class: 'bio experiencia' }, t.experiencia) : null, t.baralhos ? el('p', {}, 'Baralhos utilizados • ' + t.baralhos) : null),
            el('div', { class: 'reader-bottom' }, el('span', {}, el('strong', {}, dinheiro(t.valorMinuto)), ' / minuto'), el('span', { 'aria-hidden': 'true' }, '✧')),
            ids && t.id!==usuario.idProfissional ? favorito(t.id,ids,signal) : null,
            link('Ver detalhes e agendamento', '#/profissional/' + t.id, 'button button-outline button-small reader-booking')
        ))));
    });
    return lista;
}

export function inicio(signal,espaco) {
    const usuario = sessao.ler()?.usuario;
    return el('div', {},
        el('section', { class: 'hero shell', 'aria-labelledby': 'hero-titulo' },
            el('div', { class: 'hero-copy' }, el('p', { class: 'eyebrow' }, 'TAROT · ESCUTA · AUTOCONHECIMENTO'),
                el('h1', { id: 'hero-titulo' }, 'Clareza para', el('br'), 'o seu ', el('em', {}, 'agora.')),
                el('p', { class: 'hero-description' }, 'Há caminhos que se revelam em uma boa conversa. Encontre profissionais de tarot e abra espaço para novas perspectivas.'),
                el('div', { class: 'actions' }, el('a', { class: 'button', href: '#/catalogo' }, 'Encontre seu oráculo', el('span', { class:'seta-catalogo', 'aria-hidden':'true' })),
                    el('a', { class: 'text-link', href: '#/como-funciona' }, 'Como funciona →')),
                el('p', { class: 'hero-note' }, 'No seu tempo. Com acolhimento. De onde você estiver.')),
            el('div', { class: 'hero-art' }, el('span', { class: 'orbit-label' }, 'UM NOVO OLHAR PARA O SEU UNIVERSO'),
                el('img', { src: '/img/oraculo.svg', alt: 'Carta de tarot ilustrada com lua, estrelas e órbitas douradas', width: '540', height: '560' }),
                el('span', { class: 'art-caption' }, 'AS RESPOSTAS COMEÇAM COM UMA CONEXÃO'))),
        el('div', { class: 'principles shell' }, ['Escuta com acolhimento', 'Encontros online', 'Sua escolha, seu caminho'].map(x => el('p', {}, el('span', { 'aria-hidden': 'true' }, '✧ '), x))),
        el('section', { class: 'section shell', id: 'catalogo', 'aria-labelledby': 'catalogo-titulo' },
            el('div', { class: 'section-heading heading-row' }, el('div', {}, el('p', { class: 'eyebrow' }, 'ENCONTRE SUA CONEXÃO'),
                el('h2', { id: 'catalogo-titulo' }, 'Diferentes olhares.', el('br'), el('em', {}, 'Novas possibilidades.'))),
                el('p', { class: 'muted' }, 'Conheça os profissionais aprovados e descubra uma abordagem que converse com você.')),
            catalogo(signal)), publicidade(signal,espaco),
        el('section', { class: 'how-section', id: 'como-funciona' }, el('div', { class: 'shell section' },
            el('div', { class: 'section-heading' }, el('p', { class: 'eyebrow' }, 'SIMPLES, DO PRIMEIRO PASSO'), el('h2', {}, 'Um encontro pode abrir caminhos.')),
            el('div', { class: 'steps' }, [
                ['01', 'Encontre uma afinidade', 'Explore as especialidades e conheça quem está do outro lado da conversa.'],
                ['02', 'Crie seu espaço', 'Cadastre-se para acessar seu painel, acompanhar seu saldo e suas consultas.'],
                ['03', 'Acompanhe sua jornada', 'As consultas acontecem online, com acompanhamento pela sua área pessoal.']
            ].map(([numero, titulo, texto]) => el('article', {}, el('span', { class: 'step-number' }, numero), el('h3', {}, titulo), el('p', {}, texto)))))),
        el('section', { class: 'join-section shell section' }, el('span', { class: 'join-star', 'aria-hidden': 'true' }, '✺'),
            el('p', { class: 'eyebrow' }, 'PARA QUEM ACOLHE E ORIENTA'), el('h2', {}, 'Seu conhecimento pode', el('br'), 'iluminar uma conversa.'),
            el('p', { class: 'muted' }, 'Faça parte da comunidade de profissionais do TaroMediunico.'),
            link(usuario ? 'Ir ao meu espaço' : 'Quero ser tarólogo',
                usuario ? '#' + destinoPerfil(usuario.tipo) : '#/cadastro/tarologo', 'button button-outline')));
}
