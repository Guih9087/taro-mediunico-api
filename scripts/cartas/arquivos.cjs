'use strict';
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const sha=b=>createHash('sha256').update(b).digest('hex');
function relativo(p) {
    return typeof p==='string' && p.length<240 && !p.includes('\\') && !p.includes(':') &&
        p.split('/').every(s=>/^[a-z0-9][a-z0-9._-]*$/.test(s)&&!/[. ]$/.test(s)&&!s.includes('..')&&!/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(s));
}
function seguro(raiz,p) {
    if(!relativo(p))throw Error(`Caminho relativo inválido: ${p}`);
    let atual=raiz;
    for(const parte of p.split('/')) { atual=path.join(atual,parte);if(fs.existsSync(atual)&&fs.lstatSync(atual).isSymbolicLink())throw Error(`Link simbólico/junction proibido: ${p}`); }
    return atual;
}
function dimensoes(b,ext) {
    if(ext==='.png') {
        if(b.length<33||!b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||b.toString('ascii',12,16)!=='IHDR')throw Error('Cabeçalho PNG inválido');
        return [b.readUInt32BE(16),b.readUInt32BE(20)];
    }
    if(ext==='.webp') {
        if(b.length<30||b.toString('ascii',0,4)!=='RIFF'||b.toString('ascii',8,12)!=='WEBP')throw Error('Cabeçalho WebP inválido');
        const t=b.toString('ascii',12,16);
        if(t==='VP8X')return [1+b.readUIntLE(24,3),1+b.readUIntLE(27,3)];
        if(t==='VP8 '&&b.subarray(23,26).equals(Buffer.from([157,1,42])))return [b.readUInt16LE(26)&16383,b.readUInt16LE(28)&16383];
        if(t==='VP8L'&&b[20]===47){const n=b.readUInt32LE(21);return [(n&16383)+1,((n>>>14)&16383)+1];}
        throw Error('Variante WebP não reconhecida');
    }
    if(ext==='.svg') {
        const s=b.toString('utf8');const tag=s.match(/^\s*(?:<\?xml[^?]*\?>\s*)?<svg\s([^>]+)>/i);
        if(!tag||!/<\/svg>\s*$/i.test(s))throw Error('Raiz SVG não reconhecida');
        // Triagem conservadora, não substitui sanitização XML e revisão de segurança.
        if(/<!|<\s*(script|foreignObject|iframe|image|use|style|animate\w*|set)\b|\bon\w+\s*=|\bhref\s*=|url\(\s*[^#]|@import|&(?:#|[a-z])/i.test(s))throw Error('SVG exige revisão: conteúdo ativo/externo ou entidade');
        const atributo=n=>tag[1].match(new RegExp('(?:^|\\s)'+n+'=["\']([^"\']+)["\']','i'))?.[1];
        const vb=atributo('viewBox')?.trim().split(/[ ,]+/).map(Number);
        const w=atributo('width'),h=atributo('height');
        if(w||h){if(!/^\d+(?:\.\d+)?(?:px)?$/.test(w||'')||!/^\d+(?:\.\d+)?(?:px)?$/.test(h||''))throw Error('Dimensões SVG precisam de px ou números absolutos');
            const d=[parseFloat(w),parseFloat(h)];if(vb&&(vb.length!==4||!vb.every(Number.isFinite)||vb[2]<=0||vb[3]<=0||Math.abs(d[0]/d[1]-vb[2]/vb[3])>1e-6))throw Error('viewBox incompatível');return d;}
        if(vb?.length===4&&vb.every(Number.isFinite))return vb.slice(2);
        throw Error('SVG sem dimensões verificáveis');
    }
    return null;
}
function dimensoesVitral(b, ext, exportacao) {
    const d = dimensoes(b, ext);
    const [w,h] = exportacao ? [800,1200] : [1024,1536];
    if (ext !== (exportacao ? '.webp' : '.png') || d?.[0] !== w || d[1] !== h)
        throw Error(`Perfil Vitral 2:3 exige ${w}×${h} em ${exportacao ? 'WebP' : 'PNG'}`);
    return d;
}
function verificarArquivo(raiz,p,hash,{exportacao=false,perfil}={}) {
    const f=seguro(raiz,p);if(!fs.existsSync(f)||!fs.statSync(f).isFile())throw Error(`Arquivo obrigatório ausente: ${p}`);
    const ext=path.extname(p);if(!(exportacao?['.svg','.png','.webp']:['.svg','.png','.webp','.psd','.kra']).includes(ext))throw Error(`Formato não permitido: ${p}`);
    if(fs.statSync(f).size>100*1024*1024)throw Error(`Arquivo acima de 100 MiB: ${p}`);
    const b=fs.readFileSync(f);if(!/^[a-f0-9]{64}$/.test(hash||'')||sha(b)!==hash)throw Error(`SHA-256 divergente: ${p}`);
    if(perfil==='vitral-2x3')return {dimensoes:dimensoesVitral(b,ext,exportacao),nota:'Dimensões por metadados.'};
    if(perfil!==undefined)throw Error('Perfil dimensional desconhecido');
    const d=dimensoes(b,ext);
    if(d&&(!d.every(n=>Number.isFinite(n)&&n>0)||Math.abs(d[0]/d[1]-160/248)>1e-6))throw Error(`Proporção inválida: ${p}`);
    if(exportacao&&(!d||d[0]<800||d[1]<1240))throw Error(`Exportação inferior a 800×1240: ${p}`);
    if(!exportacao&&['.png','.webp'].includes(ext)&&(d[0]<1600||d[1]<2480))throw Error(`Mestre raster inferior a 1600×2480: ${p}`);
    return {dimensoes:d,nota:d?'Dimensões por metadados; sem decodificação completa.':'Dimensões não verificadas neste formato mestre.'};
}
module.exports={sha,relativo,seguro,dimensoes,dimensoesVitral,verificarArquivo};
