import { campo, el } from './ui.mjs';

export function apresentacao(form, perfil = {}, chave = 'bio') {
    campo(form, 'especialidade', 'Especialidades', { maxlength: 120, valor: perfil.especialidade,
        placeholder: 'Ex.: carreira e relacionamentos' });
    campo(form, chave, 'Apresentação', { type: 'textarea', maxlength: 2000, rows: 3, valor: perfil.apresentacao });
}

export function precos(form, perfil = {}) {
    const moeda = (nome, titulo, ajuda) => {
        const valor = perfil[nome];
        campo(form, nome, titulo, { inputmode: 'decimal', placeholder: '0,00', maxlength: 9,
            valor: valor == null || (!valor && nome === 'valorMinuto') ? '' : valor.toFixed(2).replace('.', ',') });
        form.append(el('small', { class: 'field-hint' }, ajuda));
    };
    moeda('valorMinuto', 'Tarifa por minuto (R$)', 'O agendamento custa a tarifa multiplicada pela duração em minutos. Para atender, informe de R$ 0,01 a R$ 1.000,00.');
    moeda('valorConsulta', 'Valor de referência da consulta (R$)', 'Valor informativo, de R$ 0,00 a R$ 100.000,00. Não altera o cálculo por minuto.');
}
export function valores(dados) {
    const ler = (k, maximo) => {
        const texto = dados.get(k).trim() || '0';
        const valor = Number(texto.replace(',', '.'));
        if (!/^\d+(?:[.,]\d{1,2})?$/.test(texto) || valor > maximo)
            throw new Error('Confira ' + (k === 'valorMinuto' ? 'a tarifa por minuto' : 'o valor de referência') + ' e use até duas casas decimais.');
        return valor;
    };
    return { valorMinuto: ler('valorMinuto', 1000), valorConsulta: ler('valorConsulta', 100000) };
}
