import { apresentacao, precos, valores } from './campos-profissionais.mjs';
import { requisitar } from './api.mjs';
import { el, campo, envio, aviso, carregar, dinheiro, data, confirmarAcao } from './ui.mjs';

const estados = { RASCUNHO: 'Rascunho', ENVIADO: 'Enviado para análise', CORRECAO: 'Correção solicitada',
    APROVADO: 'Aprovado', RECUSADO: 'Recusado' };
const campos = { nomeCompleto: 'Nome completo privado', nomeProfissional: 'Nome profissional público',
    apresentacao: 'Apresentação', experiencia: 'Experiência com leituras', especialidade: 'Especialidades',
    baralhos: 'Baralhos utilizados', valorMinuto: 'Tarifa por minuto', valorConsulta: 'Valor de referência da consulta' };
const imagens = { documento: 'Documento privado', selfie: 'Selfie privada', foto: 'Foto pública de perfil (opcional)' };
const itens = { ...campos, ...imagens };
const secao = () => el('section', { class: 'panel-section verificacao' });
const formulario = id => el('form', { id, class: 'celestial-form', autocomplete: 'off' });
const botao = (texto, onClick) => el('button', { class: 'button button-small button-outline', type: 'button', onClick }, texto);
const opcoes = (obj, titulo) => el('select', { 'aria-label': titulo }, Object.entries(obj).map(([value, label]) => el('option', { value }, label)));
const ler = doc => el('details', {}, el('summary', {}, doc.titulo), el('pre', {}, doc.conteudo),
    el('small', {}, doc.versao + ' · SHA-256 ' + doc.sha256));
const api = (url, signal, opts) => requisitar('/cadastro/' + url, { auth: true, signal, ...opts });
function comprovante(a) {
    return el('details', {}, el('summary', {}, 'Comprovante de assinatura · ' + data(a.assinadoEm)),
        el('p', {}, a.nomeCompleto + ' · ' + a.email), el('p', {}, 'Confirmação ' + a.id),
        el('p', {}, 'Termos aceitos e ciência do aviso registrada em ' + a.assinadoEm),
        ler(a.textos.termos), ler(a.textos.aviso),
        botao('Baixar comprovante e textos', () => {
            const url = URL.createObjectURL(new Blob([JSON.stringify(a, null, 2)], { type: 'application/json' }));
            el('a', { href: url, download: 'comprovante-' + a.id + '.json' }).click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        }));
}
function assinatura(c, signal, atualizar) {
    const form = formulario('declaracoes'), assinar = c.emailVerificado;
    form.append(el('h3', {}, assinar ? 'Assinar os termos' : 'Verificar o e-mail'));
    if (assinar) {
        campo(form, 'nomeCompleto', 'Digite o nome completo salvo no rascunho', { required: true, maxlength: 150 });
        campo(form, 'aceite', 'Li e aceito os Termos de Atuação.', { type: 'checkbox', required: true });
        campo(form, 'ciencia', 'Li e estou ciente do Aviso de Privacidade.', { type: 'checkbox', required: true });
    }
    const destino = el('div');
    const declaracoes = () => assinar ? { finalidade: 'assinar', versao: c.textos.versao,
        nomeCompleto: form.elements.nomeCompleto.value.trim(), aceite: form.elements.aceite.checked,
        ciencia: form.elements.ciencia.checked } : { finalidade: 'email' };
    async function postar(url, body) {
        try { return await api('meu/' + url, signal, { method: 'POST', body }); }
        catch (e) {
            if (e.status === 409) atualizar(e.message);
            throw e;
        }
    }
    envio(form, assinar ? 'Solicitar código de assinatura' : 'Enviar código de verificação', async () => {
        const { id } = await postar('codigo', declaracoes());
        const confirmar = formulario('confirmacao');
        confirmar.append(aviso('Confira a caixa de simulação em ~/.local/share/taro-mediunico/private/correio-teste/' + id +
            '.txt. O código vale por 10 minutos e permite cinco tentativas.'));
        campo(confirmar, 'codigo', 'Código de seis dígitos', { required: true, inputmode: 'numeric', pattern: '[0-9]{6}', autocomplete: 'one-time-code' });
        envio(confirmar, assinar ? 'Confirmar assinatura' : 'Confirmar e-mail', async dados => {
            await postar('confirmar', { id, codigo: dados.get('codigo'), ...declaracoes() });
            atualizar(assinar ? 'Assinatura registrada.' : 'E-mail verificado.');
        });
        destino.replaceChildren(confirmar);
    });
    return el('div', {}, form, destino);
}
function arquivos(c, signal, atualizar) {
    const area = secao();
    area.append(el('h3', {}, 'Conferência manual'), aviso('Baixe uma amostra do item e selecione esse PNG. Para uma correção, escolha a outra variante. Nunca envie uma imagem real.'));
    for (const [tipo, nome] of Object.entries(imagens)) {
        const form = formulario('enviar-' + tipo);
        form.append(el('strong', {}, nome + (c.arquivos.includes(tipo) ? ' · Recebido' : '')),
            el('div', { class: 'acoes' }, [1, 2].map(n => botao('Baixar amostra ' + n, async () => {
                try {
                    const blob = await api('meu/amostra/' + tipo + '/' + n, signal, { imagem: true });
                    const url = URL.createObjectURL(blob);
                    el('a', { href: url, download: tipo + '-' + n + '.png' }).click();
                    setTimeout(() => URL.revokeObjectURL(url), 1000);
                } catch (e) { form.append(aviso(e.message, 'erro')); }
            }))));
        const file = campo(form, tipo, 'PNG sintético · até 512 KiB', { type: 'file', accept: 'image/png', required: true });
        envio(form, c.arquivos.includes(tipo) ? 'Substituir' : 'Anexar', async () => {
            const png = file.files[0];
            if (!png || png.size > 524288) throw new Error('Arquivo inválido.');
            const bytes = new Uint8Array(await png.arrayBuffer());
            const aceitas = await Promise.all([1, 2].map(async n => new Uint8Array(await (await api(
                'meu/amostra/' + tipo + '/' + n, signal, { imagem: true })).arrayBuffer())));
            if (!aceitas.some(a => a.length === bytes.length && bytes.every((v, i) => v === a[i])))
                throw new Error('Selecione uma das amostras deste item.');
            await api('meu/arquivos/' + tipo + '?revisao=' + c.revisao, signal, { method: 'PUT', png });
            atualizar('Arquivo recebido.');
        });
        area.append(form);
    }
    return area;
}

const etapas = ['Perfil profissional', 'Preços', 'Termos e documentos', 'Revisão'];
function etapaDe(k) {
    if (['valorMinuto','valorConsulta'].includes(k)) return 1;
    if (['email','assinatura', ...Object.keys(imagens)].includes(k)) return 2;
    return 0;
}
function resumo(c) {
    const lista = el('dl', { class: 'resumo-candidatura' });
    for (const [k, nome] of Object.entries(campos)) {
        const valor = etapaDe(k) === 1 ? dinheiro(c[k]) : c[k];
        lista.append(el('dt', {}, nome), el('dd', {}, valor || 'Não informado'));
    }
    for (const [k, nome] of Object.entries(imagens))
        lista.append(el('dt', {}, nome), el('dd', {}, c.indisponiveis?.includes(k) ? 'Indisponível' : c.arquivos.includes(k) ? 'Recebido' : 'Não enviado'));
    return lista;
}
function perfil(form, c) {
    campo(form, 'nomeProfissional', campos.nomeProfissional, { valor: c.nomeProfissional, maxlength: 100 });
    apresentacao(form, c, 'apresentacao');
    campo(form, 'experiencia', campos.experiencia, { type: 'textarea', rows: 3, maxlength: 2000, valor: c.experiencia || '' });
    const grupo = el('fieldset', { id: 'baralhos' }, el('legend', {}, campos.baralhos));
    const anteriores = new Set((c.baralhos || '').split(/[,;\n]/).map(s => s.trim()).filter(Boolean));
    for (const { id, nome } of c.catalogoBaralhos) {
        const aliases = id === 'petit-lenormand' ? ['Cigano','Baralho Cigano','Petit Lenormand'] : ['Marselha'];
        const marcados = [...anteriores].filter(s => [nome, id, ...aliases].some(v => v.toLowerCase() === s.toLowerCase()));
        marcados.forEach(s => anteriores.delete(s));
        grupo.append(el('label', { class: 'check-field' }, el('input', { type: 'checkbox', name: 'baralho', value: nome,
            id: 'baralho-' + id, checked: marcados.length > 0 }), nome));
    }
    form.append(grupo);
    campo(form, 'outros', 'Outros baralhos (opcional)', { valor: [...anteriores].join(', '), maxlength: 400 });
    campo(form, 'nomeCompleto', campos.nomeCompleto, { valor: c.nomeCompleto || '', maxlength: 150 });
    form.append(el('small', {}, 'O nome civil fica privado. Alterá-lo exige nova assinatura e novo envio dos documentos.'));
}
function lerPerfil(dados) {
    const { baralho, outros, ...valores } = Object.fromEntries(dados);
    const lista = [...dados.getAll('baralho'), outros.trim()].filter(Boolean);
    return { ...valores, baralhos: lista.join(', ') };
}

function historico(c, abrir) {
    const bloco = el('details', { class: 'historico-candidatura' }, el('summary', {}, 'Histórico da candidatura'));
    const lista = el('ol');
    for (const h of c.historico || []) {
        const linha = el('li', {}, el('strong', {}, 'Revisão ' + h.revisao),
            h.enviadoEm ? ' · Envio em ' + data(h.enviadoEm) : ' · Registro legado');
        if (h.decisao) linha.append(el('p', {}, estados[h.decisao] + ' · ' + data(h.decididoEm) +
            (h.revisorId ? ' · Revisor #' + h.revisorId : '')));
        if (h.itens.length) linha.append(el('p', {}, h.itens.map(i => itens[i]).join(', ')));
        if (h.motivo) linha.append(el('p', {}, h.motivo));
        if (h.decisao === 'CORRECAO') linha.append(el('p', {}, h.revisaoReenvio
            ? 'Reenvio em ' + data(h.reenviadoEm) + ' · Revisão ' + h.revisaoReenvio + ' · ' + estados[h.resultado]
            : h.situacao === 'PENDENTE' ? 'Aguardando reenvio' : 'Sem registro de reenvio'));
        if (abrir && h.consultavel && c.revisao !== h.revisao)
            linha.append(botao('Consultar revisão ' + h.revisao, () => abrir(h.revisao)));
        lista.append(linha);
    }
    bloco.append(lista);
    return bloco;
}

export function cadastro(signal, aprovado) {
    const alvo = el('div');
    let etapa;
    const atualizar = (mensagem, avancar = false) => carregar(alvo, signal, () => api('meu', signal).catch(e => {
        if (e.status !== 404) throw e;
    }), c => {
        if (!c || c.legado) return aprovado ? el('div') : aviso('Verificação documental indisponível neste ambiente.');
        const area = secao();
        if (!['RASCUNHO', 'CORRECAO'].includes(c.estado)) {
            area.append(el('h2', {}, 'Verificação profissional'), el('div', { class: 'acoes' },
                el('strong', {}, estados[c.estado]), botao('Atualizar situação', () => location.reload())));
            if (c.motivo) area.append(aviso(c.motivo));
            for (const a of c.comprovantes) area.append(comprovante(a));
            if (c.estado === 'ENVIADO') area.append(resumo(c));
            if (c.historico?.length) area.append(historico(c));
            return area;
        }
        const pendentes = c.pendencias.map(etapaDe);
        const corrigir = c.item && !c.corrigido && !c.comparacaoIndisponivel;
        etapa ??= corrigir ? etapaDe(c.item) : Math.min(3, ...pendentes);
        const ir = n => {
            etapa = n;
            window.scrollTo(0, 0);
            atualizar();
        };
        const faltam = lista => 'Complete ou corrija estes itens — ' + lista.map(k => ({ email: 'Verificação de e-mail', assinatura: 'Assinatura dos termos' })[k] || itens[k]).join(', ') + '.';
        if (avancar) {
            const incompletos = c.pendencias.filter(k => etapaDe(k) === etapa);
            if (incompletos.length) mensagem = faltam(incompletos);
            else etapa++;
        }
        area.append(el('h1', {}, 'Cadastro profissional de tarólogo'),
            el('p', { class: 'eyebrow' }, 'Etapa ' + (etapa + 1) + ' de 4 · ' + etapas[etapa]),
            el('progress', { max: 4, value: etapa + 1, 'aria-label': etapas[etapa] }));
        if (c.motivo) {
            const lista = (c.itens || [c.item]).filter(k => !corrigir || c.pendencias.includes(k));
            const prefixo = c.comparacaoIndisponivel ? 'Correção legada para conferência manual · ' : corrigir ? 'Corrija ' : 'Alteração salva · ';
            area.append(aviso(prefixo + lista.map(k => itens[k]).join(', ') + ' — ' + c.motivo));
        }
        if (c.historico?.length) area.append(historico(c));
        if (mensagem) area.append(aviso(mensagem));
        if (etapa < 2) {
            const form = formulario('rascunho');
            if (etapa === 0) perfil(form, c);
            else precos(form, c);
            form.prepend(el('small', {}, 'Simulação local · Use apenas dados fictícios.'));
            envio(form, 'Salvar rascunho', async (dados, mensagens, botao) => {
                const campos = etapa === 0 ? lerPerfil(dados) : valores(dados);
                await api('meu', signal, { method: 'PUT', body: { ...campos, revisao: c.revisao } });
                window.scrollTo(0, 0);
                if (botao?.value === 'avancar') atualizar('', true);
                else atualizar('Rascunho salvo.');
            });
            form.append(el('button', { type: 'submit', class: 'button button-outline', value: 'avancar' }, 'Salvar e continuar'));
            area.append(form);
        } else if (etapa === 2) {
            area.append(ler(c.textos.termos), ler(c.textos.aviso));
            for (const a of c.comprovantes) area.append(comprovante(a));
            area.append(c.assinaturaValida ? arquivos(c, signal, atualizar) : assinatura(c, signal, atualizar),
                botao('Revisar candidatura', () => ir(3)));
        } else {
            area.append(resumo(c), aviso(c.assinaturaValida ? 'Assinatura válida · ' + data(c.assinadoEm) : 'Assinatura pendente'));
            if (c.pendencias.length) area.append(aviso(faltam(c.pendencias), 'erro'));
            for (const i of [0,1,2]) area.append(botao('Editar · ' + etapas[i], () => ir(i)));
            const enviar = formulario('protocolar');
            envio(enviar, c.estado === 'CORRECAO' ? 'Reenviar para análise' : 'Enviar para análise', async () => {
                await api('meu/enviar', signal, { method: 'POST', body: { revisao: c.revisao } });
                atualizar();
            });
            enviar.querySelector('button').disabled = !!c.pendencias.length;
            area.append(enviar);
        }
        if (etapa > 0 && etapa < 3) area.append(botao('Voltar · ' + etapas[etapa - 1], () => ir(etapa - 1)));
        if (corrigir && etapa === etapaDe(c.item) && !mensagem) requestAnimationFrame(() => {
            const campo = c.item;
            const item = area.querySelector('#rascunho-' + campo + ', #enviar-' + campo + ', #' + campo);
            if (item && (imagens[campo] || campo === 'baralhos'))
                item.prepend(aviso('Correção solicitada — ' + c.motivo));
            item?.scrollIntoView({ block: 'center' });
            item?.focus({ preventScroll: true });
        });
        return area;
    });
    atualizar();
    return alvo;
}

function detalhe(c, signal, atualizar, abrir) {
    const area = el('article', {}, el('h3', {}, (c.nomeProfissional || 'Cadastro #' + c.usuarioId) +
        (c.revisao ? ' · Revisão ' + c.revisao : '')), el('p', {}, 'Situação atual · ' + estados[c.estado]));
    if (c.legado) area.append(aviso(c.semFicha ? 'Registro legado sem cópia da ficha enviada.' :
        'Envio anterior ao versionamento. A data original não está disponível.'));
    if (c.motivo) area.append(aviso([...(c.itens || []).map(i => itens[i]), c.motivo].join(' · ')));
    if (c.historico?.length) area.append(historico(c, abrir));
    if (c.semFicha) return area;
    if (c.enviadoEm) area.append(el('p', {}, 'Enviado em ' + data(c.enviadoEm)));
    area.append(resumo(c));
    const estadoAssinatura = c.assinaturaValida ? 'Assinatura válida' :
        c.comprovanteDisponivel ? 'Assinatura de versão anterior' : 'Comprovante indisponível';
    area.append(aviso(estadoAssinatura + (c.assinadoEm ? ' · ' + data(c.assinadoEm) : '')));
    if (c.comprovanteId) area.append(el('p', {}, 'Comprovante ' + c.comprovanteId + ' · Revisão ' + c.revisao));
    if (c.versaoTermos) area.append(el('p', {}, 'Termos aceitos · ' + c.versaoTermos));
    if (c.versaoAviso) area.append(el('p', {}, 'Aviso de privacidade · ' + c.versaoAviso));
    if (c.estado !== 'ENVIADO' || c.atual === false) return area;
    const base = 'revisoes/' + c.usuarioId;
    for (const tipo of c.arquivos) {
        const alvo = el('div');
        area.append(botao('Examinar ' + imagens[tipo], async () => {
            try {
                const blob = await api(base + '/arquivos/' + tipo + '?revisao=' + c.revisao, signal, { imagem: true });
                const leitor = new FileReader();
                leitor.onload = () => { if (!signal.aborted) alvo.replaceChildren(el('img', { src: leitor.result, alt: imagens[tipo] })); };
                leitor.readAsDataURL(blob);
            } catch (e) { alvo.replaceChildren(aviso(e.message, 'erro')); }
        }), alvo);
    }
    const form = formulario('decisao');
    const decisao = opcoes({ '': 'Escolha a decisão', CORRECAO: 'Pedir correção', APROVADO: 'Aprovar', RECUSADO: 'Recusar' }, 'Decisão');
    const item = opcoes({ '': 'Item a corrigir', ...itens }, 'Item a corrigir');
    const adicionais = el('div', { class: 'acoes' });
    const adicionar = botao('Adicionar outro item', () => {
        if (adicionais.childElementCount < Object.keys(itens).length - 1)
            adicionais.append(opcoes({ '': 'Remover seleção', ...itens }, 'Outro item a corrigir'));
    });
    form.append(decisao, item, adicionais, adicionar);
    campo(form, 'motivo', 'Motivo para o candidato (obrigatório em correção ou recusa)', { type: 'textarea', maxlength: 500 });
    envio(form, 'Registrar decisão', async dados => {
        if (!decisao.value) throw new Error('Escolha a decisão.');
        const escolhidos = [item, ...adicionais.querySelectorAll('select')].map(n => n.value).filter(Boolean);
        if (decisao.value === 'CORRECAO' && !escolhidos.length) throw new Error('Selecione os itens para correção.');
        if (!await confirmarAcao(decisao.selectedOptions[0].textContent + '?', c.nomeProfissional + ' · Revisão ' + c.revisao, signal)) return;
        await api(base + '/decisao', signal, { method: 'POST', body: { estado: decisao.value, revisao: c.revisao, itens: escolhidos, motivo: dados.get('motivo') } });
        globalThis.dispatchEvent(new Event('admin-usuarios-alterados'));
        globalThis.dispatchEvent(new Event('cadastro-decidido'));
        atualizar();
    });
    area.append(form);
    return area;
}
export function fila(signal) {
    const alvo = el('div'), lista = el('div'), ficha = el('div'), filtro = opcoes(estados, 'Situação do cadastro');
    let pagina = 1, controle;
    filtro.value = 'ENVIADO';
    function atualizar() {
        controle?.abort();
        controle = new AbortController();
        const atual = AbortSignal.any([signal, controle.signal]);
        ficha.replaceChildren();
        carregar(lista, atual, () => api('revisoes?estado=' + filtro.value + '&pagina=' + pagina, atual), r => {
            const linhas = r.dados.map(c => {
                if (c.estado === 'RASCUNHO') return el('p', {}, 'Cadastro #' + c.usuarioId + ' · Ainda não enviado');
                const abrir = revisao => carregar(ficha, atual, () => api('revisoes/' + c.usuarioId +
                    (revisao ? '?revisao=' + revisao : ''), atual), d => detalhe(d, atual, atualizar, abrir));
                return botao((c.nomeProfissional || 'Cadastro legado') + ' · #' + c.usuarioId, () => abrir());
            });
            if (!linhas.length) linhas.push(el('p', {}, 'Nenhum cadastro nesta situação.'));
            if (pagina > 1) linhas.push(botao('Anterior', () => { pagina--; atualizar(); }));
            if (r.mais) linhas.push(botao('Próxima', () => { pagina++; atualizar(); }));
            return el('div', { class: 'acoes' }, linhas);
        });
    }
    filtro.onchange = () => { pagina = 1; atualizar(); };
    carregar(alvo, signal, () => api('textos', signal).catch(e => { if (e.status !== 404) throw e; }), disponivel => {
        if (!disponivel) return el('div');
        const area = secao();
        area.append(el('h2', {}, 'Revisão profissional'), el('div', { class: 'acoes' }, filtro, botao('Atualizar fila', atualizar)), lista, ficha);
        atualizar();
        return area;
    });
    return alvo;
}
