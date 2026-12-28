'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {validar,conferir}=require('../src/services/agenda');
const a = {ativa:true,fuso:'America/Sao_Paulo',semanal:[{dia:1,inicio:540,fim:720},{dia:1,inicio:780,fim:960}],
    excecoes:[{data:'2030-01-07',inicio:600,fim:615,abrir:false},{data:'2030-01-08',inicio:480,fim:540,abrir:true}]};
const periodo=(dia,inicio,fim,agenda=a)=>conferir(agenda,new Date(dia+'T'+inicio+'Z'),new Date(dia+'T'+fim+'Z'));
test('Agenda aplica intervalos completos, sobreposição parcial, fuso e exceções',()=>{
    validar(a);
    periodo('2030-01-07','12:00','13:00');
    assert.throws(()=>periodo('2030-01-07','12:55','13:05'));
    assert.throws(()=>periodo('2030-01-07','14:30','16:30'));
    periodo('2030-01-08','11:00','12:00');
    assert.throws(()=>periodo('2030-01-08','11:00','12:01'));
    periodo('2030-01-08','11:00','12:01',null);
});
test('As duas ocorrências da hora de outono respeitam o bloqueio local',()=>{
    const v=validar({ativa:false,fuso:'America/New_York',semanal:[],excecoes:[{data:'2025-11-02',inicio:60,fim:120,abrir:false}]});
    for (const h of ['05','06']) assert.throws(()=>periodo('2025-11-02',h+':15',h+':45',v));
});
test('Agenda recusa datas, fusos e janelas inválidos',()=>{
    for(const b of [{fuso:'X/Invalido'},{semanal:[{dia:0,inicio:70,fim:60}]},{ativa:'true'},
        {excecoes:[{...a.excecoes[0],data:'2025-02-29'}]}]) assert.throws(()=>validar({...a,...b}));
});
