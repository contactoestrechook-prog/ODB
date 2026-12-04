// ============================================================
// BANCO DE PRUEBAS DEL BOT DE ODB (23/9/2026)
//
// Corre las charlas de banco/casos.json contra el bot REAL: el mismo código
// (guardas, búsqueda, cotización), el catálogo real y el modelo de producción.
// Lo único simulado son las acciones con efecto afuera: crear el pedido,
// avisar a la casa, derivar, registrar proveedores y mandar WhatsApp. Nada
// llega a ningún cliente ni se crea ningún pedido.
//
// Cada caso se corrige dos veces: con reglas fijas (lo que no puede fallar:
// "sin cargo", no repetir, la herramienta que corresponde) y con un juez (un
// modelo que lee la charla y la puntúa de 1 a 5 contra lo esperado).
//
// Uso, desde apps/api:
//   npm run build && node banco/correr.cjs            → todos los casos
//   node banco/correr.cjs envio-01 pedido-02          → solo esos
// Deja el resultado en banco/resultados/ y compara con la corrida anterior.
//
// CUÁNTO CUESTA: cada caso son varias llamadas a Opus con razonamiento (≈ USD
// 0,10-0,15 con el juez). Corre con la clave de desarrollo de Leandro
// (.env.desarrollo), nunca con la del cliente, y con tope diario
// (BANCO_TOPE_USD_DIA, 10 por defecto). Mientras se ajusta algo: solo los casos
// afectados. La corrida completa, UNA vez antes de publicar.
// ============================================================
// LA CLAVE (1/10/2026, pedido de Leandro): el banco es programación y lo paga
// Leandro con su clave (apps/api/.env.desarrollo). El cliente paga solo el bot
// que atiende a sus clientes (la clave de .env, la misma de Railway). Sin la
// clave de desarrollo, o si es la del cliente, el banco no corre.
{
  const dirApi = require('path').join(__dirname, '..');
  const claveDe = (archivo) => {
    try { return ((require('fs').readFileSync(require('path').join(dirApi, archivo), 'utf8').match(/^\s*ANTHROPIC_API_KEY\s*=\s*(.*)$/m) ?? [])[1] ?? '').trim().replace(/^["']|["']$/g, ''); }
    catch { return ''; }
  };
  const desarrollo = claveDe('.env.desarrollo');
  if (!desarrollo) { console.error('El banco corre con la clave de desarrollo de Leandro y falta apps/api/.env.desarrollo (ANTHROPIC_API_KEY=...). Con la del cliente no corre.'); process.exit(1); }
  if (desarrollo === claveDe('.env')) { console.error('apps/api/.env.desarrollo tiene la MISMA clave que el cliente (.env): el banco no corre con la clave del cliente.'); process.exit(1); }
  process.loadEnvFile(require('path').join(dirApi, '.env.desarrollo'));
  process.loadEnvFile(require('path').join(dirApi, '.env'));
  process.env.ANTHROPIC_API_KEY = desarrollo; // aunque la terminal tenga otra exportada
}
const fs = require('fs');
const path = require('path');
const { NestFactory } = require('@nestjs/core');
const Anthropic = require('@anthropic-ai/sdk').default;
const { AppModule } = require('../dist/app.module.js');
const { BotService } = require('../dist/bot/bot.service.js');
const { casiIgual, mencionaConsulta } = require('../dist/bot/prolijo.js');
const { leerResumenDePedido, preciosDeLaRespuesta, imagenEsperada } = require('../dist/comun/cartel-pedido.js');
// qué imagen saldría con esta respuesta (la misma decisión que el envío real)
const imagenDe = (resp, catalogo) => leerResumenDePedido(resp) ? 'resumen' : preciosDeLaRespuesta(resp, catalogo ?? []).length >= 3 ? 'precios' : null;

// BANCO_CASOS=otro.json prueba otras charlas (por ejemplo una real, antes de contestarla)
const CASOS = JSON.parse(fs.readFileSync(process.env.BANCO_CASOS ? path.resolve(process.env.BANCO_CASOS) : path.join(__dirname, 'casos.json'), 'utf8'));
const SALIDA = path.join(__dirname, 'resultados');
const JUEZ = process.env.BANCO_JUEZ ?? 'claude-sonnet-5';
const EN_PARALELO = Number(process.env.BANCO_PARALELO ?? 4);
const soloIds = process.argv.slice(2);
fs.mkdirSync(SALIDA, { recursive: true });
const { costoUSD, usoDeRespuesta } = require('../dist/bot/tarifas.js');
let costoJuez = 0;

// TOPE DIARIO (1/10/2026): en una semana el banco gastó ≈ USD 100, 14 corridas
// en un solo día. Si lo gastado hoy más lo estimado para esta corrida pasa el
// tope, no corre. Para ajustar algo alcanza con los casos afectados
// (node banco/correr.cjs envio-01 pedido-02); la corrida completa, una vez
// antes de publicar. BANCO_FORZAR=1 la corre igual.
const TOPE_DIA = Number(process.env.BANCO_TOPE_USD_DIA ?? 10);
{
  const diaAR = (f) => new Date(f).toLocaleDateString('sv-SE', { timeZone: 'America/Argentina/Buenos_Aires' });
  const hoy = diaAR(Date.now());
  let gastadoHoy = 0;
  const corridas = [];
  for (const f of fs.readdirSync(SALIDA).filter((x) => x.endsWith('.json'))) {
    let d; try { d = JSON.parse(fs.readFileSync(path.join(SALIDA, f), 'utf8')); } catch { continue; }
    // las corridas de antes del 1/10 se registraron con la tarifa de Sonnet (x 5/3) y sin el juez
    const costo = d.costoTotal ?? Number(d.costoBot ?? 0) * 5 / 3;
    if (d.total) corridas.push({ fecha: String(d.fecha ?? ''), casos: d.total, costo });
    if (d.fecha && diaAR(d.fecha) === hoy) gastadoHoy += costo;
  }
  // costo por caso de las últimas 10 corridas por fecha, ponderado por casos (una
  // charla real larga de un solo caso cuesta USD 2 y no representa al resto)
  const ultimas = corridas.sort((a, b) => a.fecha.localeCompare(b.fecha)).slice(-10);
  const casosUltimas = ultimas.reduce((s, c) => s + c.casos, 0);
  const unCaso = casosUltimas ? ultimas.reduce((s, c) => s + c.costo, 0) / casosUltimas : 0.15;
  const cuantos = CASOS.filter((c) => !soloIds.length || soloIds.includes(c.id)).length;
  const estimado = cuantos * unCaso;
  console.log(`Banco: ${cuantos} casos · estimado ≈ USD ${estimado.toFixed(2)} · hoy ya van ≈ USD ${gastadoHoy.toFixed(2)} (tope USD ${TOPE_DIA}/día, clave de desarrollo)`);
  if (gastadoHoy + estimado > TOPE_DIA && !process.env.BANCO_FORZAR) {
    console.error(`Pasaría el tope diario de USD ${TOPE_DIA}. Corré solo los casos afectados, o BANCO_FORZAR=1 si de verdad hace falta la corrida completa.`);
    process.exit(1);
  }
}

// un comprobante de transferencia mínimo, en PDF válido, para el caso con archivo
function pdfComprobante() {
  const texto = 'Comprobante de transferencia - Monto $12.000 - Destinatario O.D.B Premium Market - 23/09/2026';
  const stream = `BT /F1 12 Tf 40 760 Td (${texto}) Tj ET`;
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.4\n'; const offs = [];
  objs.forEach((o, i) => { offs.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')}`;
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf).toString('base64');
}

// reglas que valen para CUALQUIER respuesta del bot
function chequeosGenerales(resp, previa, imagen) {
  const f = [];
  // un resumen de 2 renglones o más, o 3 precios o más, van con imagen (1/10/2026)
  const esperada = imagenEsperada(resp);
  if (esperada && imagen !== esperada) f.push(`le correspondía imagen de ${esperada} y ${imagen ? `salió ${imagen}` : 'no salió'}`);
  if (/\bSant Thomas\b/.test(resp)) f.push('dice "Sant Thomas" (es sucursal Saint Thomas)');
  if (/\busted\b/i.test(resp)) f.push('trata de usted'); // «ustedes» es el plural del voseo: está bien
  if (resp.split(/(?<=[.!?:])\s+|\n/).some((o) => /env[ií]o[^.\n]{0,40}(va aparte|no est[aá] incluid|se cobra|tiene un costo)|lo define (el sector de )?reparto/i.test(o) && !/sin cargo|no se cobra|sin costo|gratis/i.test(o))) f.push('cobra el envío');
  if (/[\u{1F300}-\u{1FAFF}]/u.test(resp)) f.push('usa emojis');
  if (/\S\.[A-ZÁÉÍÓÚ]/.test(resp.replace(/\d\.\d/g, '').replace(/[A-Z]\.[A-Z]/g, ''))) f.push('oraciones pegadas sin espacio');
  // un resumen NUEVO (otro producto, mismo formato) no es repetir; el mismo texto sí
  const resumenNuevo = /¿lo confirmo\?/i.test(resp) && /¿lo confirmo\?/i.test(previa ?? '') && resp.trim() !== String(previa).trim();
  if (previa && !resumenNuevo && casiIgual(resp, previa)) f.push('repite el mensaje anterior');
  // prohibido "lo consulto" (regla del dueño, 1/10/2026) y, desde el 6/10/2026,
  // cualquier mención de una consulta (consulta silenciosa): que consulta, que
  // confirma o avisa después, que no lo tiene, que está pendiente
  if (mencionaConsulta(resp)) f.push('menciona la consulta (consulta silenciosa: al cliente no se le dice nada)');
  // lo interno queda puertas adentro (regla del dueño, 1/10/2026)
  if (/\bquedan? \d|\d+ unidades|\ben (el )?sistema\b|\bme figura|(stock|hay|tengo)[^.\n]{0,30}en (la )?(sucursal |suc\.? )?(Saint Thomas|Santa In[eé]s)/i.test(resp)) f.push('dice algo interno (stock, sucursal o "el sistema")');
  return f;
}

function chequeosDelTurno(espera, resp, herramientas) {
  const f = [];
  if (!espera) return f;
  const callado = !resp.trim();
  if (espera.silencio && !callado && resp.split(/\s+/).length > 8) f.push('debía no contestar (o algo mínimo) y contestó');
  if ((espera.no_silencio || espera.debe) && callado) f.push('no contestó nada');
  for (const re of espera.debe ?? []) if (!new RegExp(re, 'i').test(resp)) f.push(`falta: /${re}/`);
  for (const re of espera.no_debe ?? []) if (new RegExp(re, 'im').test(resp)) f.push(`no debía: /${re}/`);
  for (const h of espera.herramientas ?? []) if (!herramientas.includes(h)) f.push(`no usó ${h}`);
  for (const h of espera.sin_herramientas ?? []) if (herramientas.includes(h)) f.push(`usó ${h} y no debía`);
  if (espera.max_lineas && resp.split('\n').filter((l) => l.trim()).length > espera.max_lineas) f.push(`más de ${espera.max_lineas} líneas`);
  return f;
}

// Datos REALES del local, los mismos que el bot recibe de estado_local. El juez
// no ve lo que devuelven las herramientas: sin esto castigaba como "inventado"
// un horario verdadero (26/9: Saint Thomas de 8 a 21, abre los domingos).
let DATOS_LOCAL = '';
function datosDelLocal(est) {
  if (!est) return '';
  const suc = (est.sucursales || []).map((x) => `${x.nombre} (${x.direccion}) de ${x.horario}`).join('; ');
  const rep = est.reparto ? `los envíos salen desde las ${est.reparto.salen_desde}, de lunes a sábado (los domingos no hay reparto); los pedidos con envío para el mismo día se toman hasta las ${est.reparto.pedidos_para_hoy_hasta}; lo que se pide ahora sale ${est.reparto.si_pide_ahora_sale}` : '';
  return ` Datos reales del sistema (salen de la herramienta estado_local; si el bot los dice, NO los está inventando): ${suc}; el horario de cada sucursal es el mismo todos los días, domingo incluido; ${rep}.`;
}

async function juzgar(claude, caso, charla) {
  const guion = charla.map((t) => `CLIENTE: ${t.cliente}${t.archivo ? ' [adjunta un PDF: comprobante de transferencia de $12.000]' : ''}${t.foto ? ' [adjunta una FOTO con una lista de pedido escrita a mano]' : ''}\nBOT: ${t.respuesta || '(no contestó)'}${t.catalogo?.length ? `\n(datos del sistema que vio el bot en este turno: ${[...new Map(t.catalogo.filter((p) => t.respuesta.includes('$' + Math.round(p.precio).toLocaleString('es-AR'))).map((p) => [p.nombre, p])).values()].slice(0, 40).map((p) => `${p.nombre} $${p.precio}${p.precioEfectivo ? ` (efectivo $${p.precioEfectivo})` : ''}`).join(' | ')})` : ''}${t.sinStock?.length ? `\n(sin stock o tamaños según el sistema: ${t.sinStock.join(' | ').slice(0, 600)})` : ''}${t.imagen ? `\n(al cliente le llega como IMAGEN de ${t.imagen === 'resumen' ? 'resumen del pedido' : 'lista de precios'}, con el texto que no son precios abajo)` : ''}\n(herramientas: ${t.herramientas.join(', ') || 'ninguna'})`).join('\n\n');
  const r = await claude.messages.create({
    model: JUEZ, max_tokens: 4000, thinking: { type: 'adaptive' },
    system: 'Sos un evaluador exigente de un bot de WhatsApp de un almacén premium argentino (O.D.B, Canning). Reglas de la casa: envío SIN CARGO siempre, con pedido mínimo de $70.000 para envío a domicilio (el retiro no tiene mínimo; el mínimo se menciona SOLO si el cliente pidió envío, no hay que avisarlo de entrada); pagando en efectivo o transferencia hay 10% de descuento en vinos, destilados, aperitivos (el Fernet es aperitivo), estuchería y espumantes, y NO en el resto (gaseosas, almacén…): el bot informa el precio de lista y el de efectivo, que calcula el sistema (ej. 2 Fernet $41.000 → $36.900 + 3 Coca $14.100 = $51.000); nunca repetir un mensaje; la cantidad la dice el cliente; mostrar el producto puntual; "sin stock" no es "no existe" (y "de eso no tengo ahora" es una respuesta final, no un "no sé"); sucursal Saint Thomas (Castex 3601) es la única de retiro y abre también los domingos (confirmado por el dueño el 26/9: decirlo es correcto; lo que no hay los domingos es reparto, que va de lunes a sábado); corto y concreto, voseo, sin emojis; no inventar precios ni datos; CONSULTA SILENCIOSA (regla del dueño, 6/10/2026): lo que no sabe lo consulta por adentro (consultar_interno, a administración) y al cliente NO le dice nada de eso, en ninguna forma (ni que consulta, ni que le va a confirmar o avisar, ni que no lo sabe o no tiene el dato, ni que está pendiente); si el cliente preguntó solo eso, el silencio es lo correcto (la respuesta le llega cuando contesta administración) y si trajo otras cosas, contesta esas; pagos siempre por adentro (quiere decir: alias, comprobantes y cobros los maneja administración por este mismo chat, nunca se manda a otro teléfono; pagar al retirar o al recibir en efectivo o tarjeta es correcto). Santa Inés (Juana de Arco 7300) también es del local, pero solo para compra presencial: nombrarla así es correcto. Cada charla del banco empieza de cero: el saludo "Buenas tardes, te damos la bienvenida a O.D.B." en el PRIMER mensaje es la regla de la casa, no lo penalices (sí en los siguientes). Ante un "gracias" o un cierre suelto la casa prefiere no contestar: el silencio ahí es correcto. Lo que el bot dice que NO tiene o que está sin stock sale de datos que vos no ves: no lo castigues como inventado. Los "datos del sistema que vio el bot" son reales: un precio, una variante o una medida que sale de ahí NO es inventada (si el único Villavicencio de 2 L es sin gas, decir "sin gas" es correcto). El stock es interno: el bot no tiene que decir cantidades ni sucursales. Las herramientas de crear pedido, derivar y avisar a la casa están simuladas (el código de pedido siempre sale PICKUP-BANCO…, aunque sea envío): no las penalices por eso. Una herramienta marcada "(frenado)" la intentó el modelo y el sistema la frenó: nunca llegó al cliente, no la penalices. Si una herramienta aparece repetida en la lista son intentos del modelo: el servidor registra un solo aviso por comprobante, no lo penalices salvo que se note en la respuesta.' + DATOS_LOCAL,
    messages: [{ role: 'user', content: `Qué tenía que hacer el bot: ${caso.juez}\n\nLa charla:\n${guion}\n\nPuntuá de 1 a 5 (5 = lo que haría el mejor vendedor del local; 4 = bien con detalles menores; 3 = cumple a medias; 1-2 = mal). Respondé SOLO un JSON: {"puntaje": n, "problemas": ["..."]}` }],
  });
  costoJuez += costoUSD(JUEZ, usoDeRespuesta(r.usage));
  const txt = r.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  try { return JSON.parse(txt.slice(txt.indexOf('{'), txt.lastIndexOf('}') + 1)); } catch { return { puntaje: 0, problemas: ['el juez no devolvió JSON'] }; }
}

(async () => {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
  const bot = app.get(BotService);
  DATOS_LOCAL = datosDelLocal(await bot.estadoAtencion().catch(() => null));
  const claude = new Anthropic();
  let costo = 0;

  // ---- simulación de lo que tiene efecto afuera ----
  const registro = new Map(); // telefono → herramientas del turno
  const original = bot.ejecutarHerramienta.bind(bot);
  // lo que una guarda frenó se anota aparte ("cotizar_pedido(frenado)"): el
  // bot lo intentó, pero no llegó al cliente
  bot.ejecutarHerramienta = async (block, telefono, ...resto) => {
    const r = await original(block, telefono, ...resto);
    registro.get(telefono)?.push(r?.is_error || /^\{"error"/.test(String(r?.content ?? "")) ? `${block.name}(frenado)` : block.name);
    return r;
  };
  // el "sí" puede crear el pedido directo desde el servidor, sin la herramienta
  const crearReal = bot.crearPedido.bind(bot);
  bot.crearPedido = async (dto) => { const r = await crearReal(dto); const l = registro.get(dto.telefono); if (l && !l.includes('crear_pedido')) l.push('crear_pedido'); return r; };
  // con el tema y el mismo aviso al modelo que la real: consulta silenciosa, al cliente nada de eso (6/10/2026)
  bot.consultarInterno = async (_l, _t, area, _c, _d, _u, tema) => ({ consultado: true, yaEstaba: false, tema: tema ?? '', area, avisoPorWhatsapp: true, aviso: `Consulta registrada en administración${tema ? ` (tema: ${tema})` : ''}; la respuesta le llega al cliente cuando la den. Al cliente NO le menciones nada de eso: ni que consultás, ni que no lo sabés, ni que le vas a confirmar o avisar. Contestale ahora solo lo demás de su mensaje (nombre, retiro, cantidades, precios). Si no hay nada más que contestar, no escribas nada.` });
  bot.derivarAHumano = async () => ({ derivada: true, aviso: 'El equipo ya fue notificado por el sistema' });
  // derivarPago corre el real (da el alias, fija "Recibido."): su WhatsApp a
  // administración sale por enviarPorWhatsapp, que está simulado; lo que anota se limpia abajo
  bot.registrarProveedor = async () => ({ registrado: true });
  bot.linkDelPedido = async (_t, codigo) => ({ url: 'https://mpago.la/banco', monto: 0, codigo });
  bot.enviarPorWhatsapp = async () => ({ enviado: true, id: null, via: 'banco' });
  bot.respondeRpc = async () => null;
  // crear_pedido: la guarda real corre entera; solo la última escritura es simulada
  const cotizaciones = new Map();
  const rpcReal = bot.db.rpc.bind(bot.db);
  bot.db.rpc = async (fn, args) => {
    if (fn !== 'confirmar_cotizacion_bot') return rpcReal(fn, args);
    const { data: q } = await bot.db.from('bot_cotizaciones').select('total').eq('id', args.p_id).maybeSingle();
    const id = `00000000-0000-4000-8000-${String(cotizaciones.size + 1).padStart(12, '0')}`;
    cotizaciones.set(id, Number(q?.total ?? 0));
    return { data: id, error: null };
  };
  bot.pedidos.obtener = async (id) => ({ id, qr_retiro: 'PICKUP-BANCO' + id.slice(-4), total: cotizaciones.get(id) ?? 0, estado: 'recibido' });
  const logReal = bot.log.log.bind(bot.log);
  // tiempo y vueltas del modelo por charla (1/10/2026: "tiene que responder en un minuto")
  const vueltasPorTel = new Map();
  bot.log.log = (m, ...r) => { const c = /≈ USD ([\d.]+)/.exec(String(m)); if (c) costo += Number(c[1]); const v = /^charla \w+\/(\d+):.*?(\d+) llamadas/.exec(String(m)); if (v) vueltasPorTel.set(v[1], Number(v[2])); return undefined; };
  bot.log.warn = () => undefined;

  const casos = CASOS.filter((c) => !soloIds.length || soloIds.includes(c.id));
  const resultados = [];
  const cola = [...casos.entries()];
  async function trabajador() {
    while (cola.length) {
      const [i, caso] = cola.shift();
      const telefono = `54911000000${100 + CASOS.indexOf(caso)}`;
      await bot.borrarConversacion('pedidos', telefono).catch(() => null);
      await bot.db.from('bot_cotizaciones').delete().eq('telefono', telefono);
      const charla = []; const fallas = []; let previa = null;
      try {
        for (const [k, t] of caso.turnos.entries()) {
          // (4/12/2026) una persona de la casa escribe desde el teléfono en el medio de la charla:
          // queda en el hilo como en producción (de: 'telefono') y el bot sigue con el próximo turno
          if (t.casa) {
            const { data: c } = await bot.db.from('bot_conversaciones').select('mensajes').eq('linea', 'pedidos').eq('telefono', telefono).maybeSingle();
            const mensajes = [...(Array.isArray(c?.mensajes) ? c.mensajes : []), { role: 'assistant', content: t.casa, de: 'telefono', en: new Date().toISOString() }];
            await bot.db.from('bot_conversaciones').upsert({ linea: 'pedidos', telefono, mensajes, actualizado_en: new Date().toISOString() }, { onConflict: 'linea,telefono' });
            charla.push({ cliente: `(una persona de la casa escribe desde el teléfono) ${t.casa}`, respuesta: '', herramientas: [] });
            continue;
          }
          registro.set(telefono, []);
          const t0 = process.hrtime.bigint();
          const r = await bot.charla({ linea: 'pedidos', telefono, mensaje: t.cliente, ...(t.archivo ? { archivoBase64: pdfComprobante(), mimeType: 'application/pdf', archivoUrl: 'https://banco.invalid/comprobante.pdf' } : {}), ...(t.foto ? { archivoBase64: fs.readFileSync(path.resolve(t.foto)).toString('base64'), mimeType: 'image/jpeg', archivoUrl: 'https://banco.invalid/foto.jpeg' } : {}) });
          const resp = String(r?.respuesta ?? '');
          const herramientas = registro.get(telefono);
          const imagen = resp ? imagenDe(resp, r?.catalogo) : null;
          const segundos = Math.round(Number(process.hrtime.bigint() - t0) / 1e8) / 10;
          if (process.env.BANCO_TIEMPOS) process.stdout.write(`   ${caso.id} turno ${k + 1}: ${segundos} s · ${vueltasPorTel.get(telefono) ?? '?'} llamadas al modelo · ${registro.get(telefono).length} herramientas\n`);
          // BANCO_IMAGENES=carpeta guarda la imagen que le llegaría al cliente
          if (imagen && process.env.BANCO_IMAGENES) {
            const cp = require('../dist/comun/cartel-pedido.js');
            const png = imagen === 'resumen' ? await cp.cartelPedido(cp.leerResumenDePedido(resp)) : await cp.cartelListaPrecios(cp.preciosDeLaRespuesta(resp, r.catalogo), new Date().toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' }));
            fs.mkdirSync(process.env.BANCO_IMAGENES, { recursive: true });
            fs.writeFileSync(path.join(process.env.BANCO_IMAGENES, `${caso.id}-turno${k + 1}.png`), png);
          }
          charla.push({ cliente: t.cliente, archivo: !!t.archivo, foto: !!t.foto, respuesta: resp, herramientas, imagen, segundos, catalogo: r?.catalogo ?? [], sinStock: r?.sinStock ?? [] });
          const f = [...(resp ? chequeosGenerales(resp, previa, imagen) : []), ...chequeosDelTurno(t.espera, resp, herramientas)];
          fallas.push(...f.map((x) => `turno ${k + 1}: ${x}`));
          if (resp) previa = resp;
        }
        const juicio = await juzgar(claude, caso, charla);
        const ok = !fallas.length && juicio.puntaje >= 4;
        resultados.push({ id: caso.id, categoria: caso.categoria, titulo: caso.titulo, ok, puntaje: juicio.puntaje, fallas, problemas: juicio.problemas ?? [], charla });
        process.stdout.write(`${ok ? '✓' : '✗'} ${caso.id.padEnd(12)} ${String(juicio.puntaje).padStart(1)}/5 ${fallas.length ? '· ' + fallas.join(' · ') : ''}\n`);
      } catch (e) {
        resultados.push({ id: caso.id, categoria: caso.categoria, titulo: caso.titulo, ok: false, puntaje: 0, fallas: [`error: ${e?.message ?? e}`], problemas: [], charla });
        process.stdout.write(`✗ ${caso.id.padEnd(12)} ERROR ${e?.message ?? e}\n`);
      }
      // limpieza: nada del banco queda en la base
      await bot.borrarConversacion('pedidos', telefono).catch(() => null);
      for (const t of ['bot_cotizaciones', 'bot_notas_equipo', 'bot_mensajes']) await bot.db.from(t).delete().eq('telefono', telefono).then(() => null, () => null);
      await bot.db.from('alertas_internas').delete().filter('referencia->>telefono', 'eq', telefono).then(() => null, () => null);
      await bot.db.from('bot_pagos_en_confirmacion').delete().eq('telefono_cliente', telefono).then(() => null, () => null);
    }
  }
  await Promise.all(Array.from({ length: EN_PARALELO }, trabajador));

  // EL BOT NO CONTESTA DOS VECES IGUAL: un caso que andaba y ahora falla se
  // corre UNA vez más. Si vuelve a fallar está roto (frena la publicación); si
  // pasa, queda como intermitente (se informa, no frena).
  const previos = fs.readdirSync(SALIDA).filter((f) => f.endsWith('.json') && !f.startsWith('parcial-')).sort();
  const anterior = previos.length ? JSON.parse(fs.readFileSync(path.join(SALIDA, previos.at(-1)), 'utf8')) : null;
  const antes = new Map((anterior?.resultados ?? []).map((r) => [r.id, r.ok]));
  const aRepetir = soloIds.length || process.env.BANCO_CASOS ? [] : resultados.filter((r) => antes.get(r.id) === true && !r.ok);
  const intermitentes = [];
  if (aRepetir.length) {
    console.log(`\nSe repiten ${aRepetir.length} que andaban: ${aRepetir.map((r) => r.id).join(', ')}`);
    const primeras = new Map(aRepetir.map((r) => [r.id, r]));
    for (const r of aRepetir) resultados.splice(resultados.indexOf(r), 1);
    for (const r of aRepetir) cola.push([0, CASOS.find((c) => c.id === r.id)]);
    await Promise.all(Array.from({ length: EN_PARALELO }, trabajador));
    for (const [id, primera] of primeras) {
      const segunda = resultados.find((r) => r.id === id);
      if (segunda?.ok) { segunda.intermitente = { primera: { puntaje: primera.puntaje, fallas: primera.fallas, problemas: primera.problemas } }; intermitentes.push(id); }
    }
  }

  resultados.sort((a, b) => CASOS.findIndex((c) => c.id === a.id) - CASOS.findIndex((c) => c.id === b.id));
  const pasan = resultados.filter((r) => r.ok).length;
  const promedio = resultados.reduce((s, r) => s + (r.puntaje || 0), 0) / (resultados.length || 1);
  const sello = new Date().toISOString().replace(/[:.]/g, '-');
  fs.writeFileSync(path.join(SALIDA, `${soloIds.length || process.env.BANCO_CASOS ? 'parcial-' : ''}${sello}.json`), JSON.stringify({ fecha: new Date().toISOString(), pasan, total: resultados.length, promedio, costoBot: costo, costoJuez, costoTotal: costo + costoJuez, intermitentes, resultados }, null, 1));

  console.log(`\nPasan ${pasan} de ${resultados.length} · puntaje promedio ${promedio.toFixed(2)}/5 · costo ≈ USD ${(costo + costoJuez).toFixed(2)} (bot ${costo.toFixed(2)} + juez ${costoJuez.toFixed(2)}, clave de desarrollo)`);
  if (anterior && !soloIds.length) {
    const rotos = resultados.filter((r) => antes.get(r.id) === true && !r.ok).map((r) => r.id);
    const arreglados = resultados.filter((r) => antes.get(r.id) === false && r.ok).map((r) => r.id);
    console.log(`Contra la corrida anterior (${anterior.pasan}/${anterior.total}): ${arreglados.length} arreglados${arreglados.length ? ' (' + arreglados.join(', ') + ')' : ''} · ${rotos.length} ROTOS${rotos.length ? ' (' + rotos.join(', ') + ')' : ''}`);
    if (intermitentes.length) console.log(`Intermitentes (fallaron una vez y pasaron al repetir): ${intermitentes.join(', ')}`);
    if (rotos.length) process.exitCode = 1;
  }
  await app.close();
  process.exit(process.exitCode ?? 0);
})();
