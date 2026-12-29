import { editarOferta, lerOferta } from './oferta.mjs';
import { requisitar } from './api.mjs';
import { sessao } from './session.mjs';
import { el, campo, envio, aviso, selo, carregar } from './ui.mjs';

export function profissional(signal) {
    const alvo = el('div');
    const atualizar = () => carregar(alvo, signal, () => requisitar('/tarologos/meu-perfil', { auth: true, signal }), p => {
        const form = el('form', { id: 'perfil-profissional', class: 'celestial-form profile-form' });
        if (!p.cadastroProfissional) campo(form, 'nome', 'Nome profissional', { required: true, maxlength: 100, valor: p.nome });
        campo(form, 'especialidade', 'Especialidade', { maxlength: 120, valor: p.especialidade || '' });
        if (!p.cadastroProfissional) campo(form, 'bio', 'Apresentação', { type: 'textarea', maxlength: 2000, rows: 4, valor: p.bio || '' });
        const oferta = editarOferta(form,p.oferta);
        const idiomas = el('button', { type: 'button', class: 'button button-outline button-small',
            'aria-controls': oferta.id, hidden: Boolean(p.oferta?.idiomas?.length), onClick: () => {
                oferta.open = true;
                oferta.querySelector('input[name="idiomas"]').focus();
            } }, 'Informar idiomas de atendimento');
        oferta.before(idiomas);
        campo(form, 'valorMinuto', 'Tarifa por minuto (R$)', { type: 'number', min: 0, max: 1000, step: '0.01', required: true, valor: p.valorMinuto });
        campo(form, 'valorConsulta', 'Valor de referência da consulta (R$)', { type: 'number', min: 0, max: 100000, step: '0.01', required: true, valor: p.valorConsulta });
        form.append(el('p', { class: 'field-hint' }, 'O valor dos agendamentos segue a tarifa por minuto multiplicada pela duração.'));
        campo(form, 'disponivel', 'Estou disponível para consultas', { type: 'checkbox', checked: p.disponivel });
        envio(form, 'Salvar meu perfil', async (dados, mensagens) => {
            const atual = sessao.ler();
            if (!atual) throw new Error('Sua sessão terminou. Entre novamente.');
            const r = await requisitar('/tarologos/' + atual.usuario.id, { auth: true, method: 'PUT', body: {
                ...(!p.cadastroProfissional ? { nome: dados.get('nome').trim(), bio: dados.get('bio').trim() } : {}), especialidade: dados.get('especialidade').trim(),
                oferta: lerOferta(dados), valorMinuto: Number(dados.get('valorMinuto')), valorConsulta: Number(dados.get('valorConsulta')), disponivel: dados.has('disponivel')
            } });
            if (sessao.ler()?.token === atual.token) sessao.salvar({ token: atual.token, usuario: { ...atual.usuario, nome: r.tarologo.nome } });
            idiomas.hidden = Boolean(r.tarologo.oferta?.idiomas?.length);
            mensagens.replaceChildren(aviso('Perfil atualizado com sucesso.', 'sucesso'));
        });
        return el('div', {}, el('div', { class: 'profile-summary' }, el('div', {}, el('h3', {}, p.nome), el('p', { class: 'muted' }, p.email)), selo(p.status)),
            p.status === 'PENDENTE' ? aviso('Seu perfil ainda não aparece no catálogo. Confira a situação na seção de verificação.') : null, form);
    });
    atualizar(); return alvo;
}
