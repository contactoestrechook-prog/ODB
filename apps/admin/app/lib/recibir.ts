// RECIBIR, EN LA PANTALLA (1/12/2026). Leandro: «que ingresen por foto o tienen que escanear uno
// por uno y poner las cantidades» y «tienen que poder cargar productos de forma manual». De las
// tres formas, la cantidad la pone SIEMPRE una persona: lo que dice el papel se muestra al lado,
// nunca se toma solo. Nada de acá mueve stock ni crea productos.
// Se prueba en apps/api/src/recepcion/recibir-pantalla.spec.ts.
import { cantidadEscrita } from './rafaga-lector';

export type Unidad = 'u.' | 'kg';
/** `porKilo`: el catálogo dice que se vende por peso, y entonces su stock se lleva en kilos. */
export type Corto = { sku: string; nombre: string; porKilo?: boolean };

export type Renglon = {
  clave: string;
  /** el producto del sistema; null mientras no se sabe */
  sku: string | null;
  nombre: string;
  /** lo que dice el papel, tal cual; null si no salió de un papel */
  texto: string | null;
  codigo: string | null;
  /** cuánto dice el papel; null si no se puede saber o no está en el papel */
  papel: number | null;
  duda: string | null;
  unidad: Unidad;
  /** como se escribe («1,05»): se pasa a número recién al guardar */
  cantidad: string;
  /** se parece, pero nadie lo confirmó */
  parecido: Corto | null;
  /** no se reconoció: queda contado y lo resuelve administración */
  paraAdministracion: boolean;
  /** al seguir una recepción ya guardada: cuánto decía antes */
  antes: number | null;
  /** algo cambió con la cantidad y una persona lo tiene que mirar */
  aviso: string | null;
};

export type Papel = { indice: number; texto: string; codigo: string | null; dice: number | null; duda: string | null; unidad: Unidad; producto: Corto | null; parecido: Corto | null };
type Suelto = { id: string; descripcion: string; codigo: string | null; cantidad: number; papel: number | null; unidad?: Unidad; delPapel?: boolean };
export type Guardada = {
  items: { sku: string | null; nombre: string; cantidad: number; papel: number | null; unidad?: Unidad }[];
  sinResolver: Suelto[];
};

const vacio = { texto: null, codigo: null, papel: null, duda: null, unidad: 'u.' as Unidad, cantidad: '', parecido: null, paraAdministracion: false, antes: null, aviso: null };
const escrita = (n: number) => String(n).replace('.', ',');
const redondo = (n: number) => Math.round(n * 1000) / 1000;

/** «1,05 kg» o «12»: lo que se lleva por kilo lo dice. */
export const conUnidad = (n: number, unidad?: Unidad | null) =>
  `${n.toLocaleString('es-AR', { maximumFractionDigits: 3 })}${unidad === 'kg' ? ' kg' : ''}`;

/** El mismo nombre, sin mirar mayúsculas, tildes ni espacios de más. «Parecido» NO es el mismo. */
export const mismoNombre = (a: string, b: string) => {
  const limpio = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  return !!limpio(a) && limpio(a) === limpio(b);
};

/** Un código escrito o leído, no un nombre. */
export const pareceCodigo = (t: string) => /^\d{6,}$/.test(t.replace(/\s/g, ''));

/** Dos renglones sin reconocer que son el mismo: el mismo código o, si a uno le falta, el mismo nombre. */
const mismoSuelto = (a: { nombre: string; codigo: string | null }, b: { nombre: string; codigo: string | null }) =>
  (a.codigo && b.codigo ? a.codigo === b.codigo : mismoNombre(a.nombre, b.nombre));

/** Qué le falta a un renglón para poder guardarlo. */
export function faltaEn(r: Renglon): 'producto' | 'cantidad' | null {
  if (!r.sku && !r.paraAdministracion) return 'producto';
  return cantidadEscrita(r.cantidad) == null ? 'cantidad' : null;
}

/** Un producto escaneado o buscado. Si ya está en la lista no se suma otro ni cambia la cantidad. */
export function conProducto(renglones: Renglon[], p: Corto, clave: string, codigo: string | null = null): { renglones: Renglon[]; clave: string; yaEstaba: boolean } {
  const ya = renglones.find((r) => r.sku === p.sku);
  if (ya) return { renglones, clave: ya.clave, yaEstaba: true };
  return { renglones: [{ ...vacio, clave, sku: p.sku, nombre: p.nombre, codigo, unidad: p.porKilo ? 'kg' : 'u.' }, ...renglones], clave, yaEstaba: false };
}

/**
 * A MANO: algo que no está en el sistema, con el nombre que escribe quien recibe (y el código, si
 * lo escaneó). Queda contado para administración: no se une con nada que se parezca y no crea el
 * producto. El mismo dos veces no es otro renglón: lleva al que ya está.
 */
export function conNombre(renglones: Renglon[], nombre: string | null, clave: string, codigo: string | null = null): { renglones: Renglon[]; clave: string; yaEstaba: boolean } {
  const escrito = String(nombre ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  const suNombre = escrito || `Código ${codigo}`;
  const ya = renglones.find((r) => !r.sku && mismoSuelto({ nombre: r.texto ?? r.nombre, codigo: r.codigo }, { nombre: suNombre, codigo }));
  if (!ya) return { renglones: [{ ...vacio, clave, sku: null, nombre: suNombre, codigo, paraAdministracion: true }, ...renglones], clave, yaEstaba: false };
  // se había dejado sólo con el código y ahora alguien dice qué es
  const mejor = !!escrito && ya.texto == null && ya.nombre === `Código ${ya.codigo}`;
  return {
    renglones: renglones.map((r) => (r.clave === ya.clave ? { ...r, nombre: mejor ? escrito : r.nombre, codigo: r.codigo ?? codigo } : r)),
    clave: ya.clave, yaEstaba: true,
  };
}

/** Dos hormas no son dos kilos: si el producto se lleva por kilo, lo que estaba en unidades no sirve. */
function enSuUnidad(r: Renglon, p: Corto): Renglon {
  const contado = cantidadEscrita(r.cantidad);
  // al revés no siempre es un error (hay productos por kilo sin marcar): se avisa y no se toca
  if (r.unidad === 'kg' && p.porKilo === false && contado) {
    return { ...r, aviso: `Se contaron ${conUnidad(contado, 'kg')} y este producto figura por unidad. Fijate que la cantidad esté bien.` };
  }
  if (!p.porKilo || r.unidad === 'kg') return r;
  const dicho = [r.papel != null && `el papel dice ${conUnidad(r.papel)}`, !!contado && `se contaron ${conUnidad(contado)}`].filter(Boolean).join(' y ');
  return {
    ...r, unidad: 'kg', papel: null, duda: null, antes: null, cantidad: contado === 0 ? r.cantidad : '',
    aviso: dicho ? `${dicho[0].toUpperCase()}${dicho.slice(1)} en unidades, pero este producto se lleva por kilo. Pesalo y poné cuántos kilos son.`
      : 'Este producto se lleva por kilo. Pesalo y poné cuántos kilos son.',
  };
}

/** Una persona dice qué producto es un renglón. Si ese producto ya estaba en la lista, se juntan. */
export function elegirProducto(renglones: Renglon[], clave: string, p: Corto): Renglon[] {
  const tal = renglones.find((r) => r.clave === clave);
  if (!tal) return renglones;
  const este = enSuUnidad(tal, p);
  const otro = renglones.find((r) => r.sku === p.sku && r.clave !== clave);
  if (!otro) return renglones.map((r) => (r.clave === clave ? { ...este, sku: p.sku, nombre: p.nombre, parecido: null, paraAdministracion: false } : r));

  const mismaUnidad = este.unidad === otro.unidad;
  // el mismo producto dos veces en el papel: lo que dice el papel se suma
  const papel = este.papel == null && otro.papel == null ? null : !mismaUnidad ? null : redondo((este.papel ?? 0) + (otro.papel ?? 0));
  const a = cantidadEscrita(otro.cantidad);
  const b = cantidadEscrita(este.cantidad);
  let cantidad = otro.cantidad || este.cantidad;
  let aviso = otro.aviso ?? este.aviso;
  if (a != null && b != null) {
    // los dos estaban contados aparte (uno escaneado y otro sin reconocer): se suman, igual que
    // en la base. Antes el segundo se perdía sin avisar.
    if (!a || !b || mismaUnidad) {
      cantidad = a && b ? escrita(redondo(a + b)) : a ? otro.cantidad : este.cantidad;
      if (a && b) aviso = `Estaba en dos renglones, con ${conUnidad(a, otro.unidad)} y ${conUnidad(b, este.unidad)}. Fijate que el total esté bien.`;
    } else {
      cantidad = '';
      aviso = `Estaba en dos renglones, con ${conUnidad(a, otro.unidad)} y ${conUnidad(b, este.unidad)}. Poné cuánto llegó en total.`;
    }
  }
  return renglones.filter((r) => r.clave !== clave).map((r) => (r.clave === otro.clave
    ? { ...r, papel, texto: r.texto ?? este.texto, duda: r.duda ?? este.duda, cantidad, aviso } : r));
}

/** Lo que se leyó de la foto, debajo de lo ya cargado. Sin ninguna cantidad puesta. */
export function conLaFoto(renglones: Renglon[], papel: Papel[], prefijo: string): Renglon[] {
  let lista = [...renglones];
  for (const p of papel) {
    const clave = `${prefijo}-${p.indice}`;
    // volver a leer la misma foto no repite renglones
    if (lista.some((r) => r.clave === clave)) continue;
    lista.push({
      ...vacio, clave, sku: null, nombre: p.producto?.nombre ?? p.texto, texto: p.texto, codigo: p.codigo,
      papel: p.dice, duda: p.duda, unidad: p.unidad, parecido: p.parecido,
    });
    if (p.producto) lista = elegirProducto(lista, clave, p.producto);
  }
  return lista;
}

/**
 * «Seguir con esa» (el 16370 del 1/12: primero un producto, después los cuatro). Lo guardado se
 * suma a lo que hay en pantalla SIN sumar cantidades: si un producto está en los dos, vale lo de
 * la pantalla y se muestra cuánto decía antes. Con lo que no se reconoció, lo mismo.
 */
export function seguirGuardada(enPantalla: Renglon[], g: Guardada): Renglon[] {
  let lista = enPantalla.map((r) => {
    const antes = r.sku ? g.items.find((i) => i.sku === r.sku) : undefined;
    return antes ? { ...r, antes: antes.cantidad, cantidad: r.cantidad || escrita(antes.cantidad), papel: r.papel ?? antes.papel } : r;
  });
  for (const i of g.items) {
    if (!i.sku || lista.some((r) => r.sku === i.sku)) continue;
    lista = [...lista, { ...vacio, clave: `guardado-${i.sku}`, sku: i.sku, nombre: i.nombre, papel: i.papel, unidad: i.unidad ?? 'u.', cantidad: escrita(i.cantidad), antes: i.cantidad }];
  }
  const usados = new Set<string>(); // dos iguales en el papel son dos renglones, uno para cada uno
  for (const s of g.sinResolver) {
    const clave = `guardado-${s.id}`;
    if (lista.some((r) => r.clave === clave)) continue;
    const unidad = s.unidad ?? 'u.';
    const ya = enPantalla.find((r) => !r.sku && !r.clave.startsWith('guardado-') && !usados.has(r.clave)
      && mismoSuelto({ nombre: r.texto ?? r.nombre, codigo: r.codigo }, { nombre: s.descripcion, codigo: s.codigo }));
    if (ya) {
      usados.add(ya.clave);
      const igual = ya.unidad === unidad;
      lista = lista.map((r) => (r.clave !== ya.clave ? r : {
        ...r, antes: igual ? s.cantidad : null, papel: r.papel ?? (igual ? s.papel : null), cantidad: r.cantidad || (igual ? escrita(s.cantidad) : ''),
        aviso: igual ? r.aviso : `Antes decía ${s.cantidad ? conUnidad(s.cantidad, unidad) : '0'}${unidad === 'u.' ? ' en unidades' : ''}. Fijate cuál es la cantidad correcta.`,
      }));
      continue;
    }
    lista = [...lista, {
      ...vacio, clave, sku: null, nombre: s.descripcion, texto: s.delPapel ? s.descripcion : null, codigo: s.codigo, papel: s.papel,
      unidad, cantidad: escrita(s.cantidad), paraAdministracion: true, antes: s.cantidad,
    }];
  }
  return lista;
}

/** Cómo se cargó de verdad: con la foto, con algún código leído, o todo a mano. */
export function formaDe(renglones: Renglon[], lecturaId: string | null): 'foto' | 'escaneo' | 'mano' {
  if (lecturaId) return 'foto';
  return renglones.some((r) => r.codigo && r.texto == null) ? 'escaneo' : 'mano';
}

/** Lo que se manda a guardar. Lanza si algo está incompleto: no se guarda a medias. */
export function paraGuardar(renglones: Renglon[]) {
  const pendientes = renglones.filter((r) => faltaEn(r));
  if (pendientes.length) throw new Error(`Falta completar ${pendientes[0].nombre}`);
  const cantidad = (r: Renglon) => cantidadEscrita(r.cantidad)!;
  return {
    items: renglones.filter((r) => r.sku).map((r) => ({ sku: r.sku!, cantidad: cantidad(r), papel: r.papel })),
    sinProducto: renglones.filter((r) => !r.sku).map((r) => ({
      descripcion: r.texto ?? r.nombre, codigo: r.codigo, cantidad: cantidad(r), papel: r.papel, unidad: r.unidad, delPapel: r.texto != null,
    })),
  };
}

export type Cuenta = { productos: number; unidades: number; kilos: number; sinProducto: number; sinCantidad: number; distintos: number; aAdministracion: number };
export function cuentaDe(renglones: Renglon[]): Cuenta {
  const suma = (u: Unidad) => redondo(renglones.filter((r) => r.unidad === u).reduce((s, r) => s + (cantidadEscrita(r.cantidad) ?? 0), 0));
  return {
    productos: renglones.length, unidades: suma('u.'), kilos: suma('kg'),
    sinProducto: renglones.filter((r) => faltaEn(r) === 'producto').length,
    sinCantidad: renglones.filter((r) => faltaEn(r) === 'cantidad').length,
    distintos: renglones.filter((r) => r.papel != null && cantidadEscrita(r.cantidad) != null && Math.abs(cantidadEscrita(r.cantidad)! - r.papel) > 0.0005).length,
    aAdministracion: renglones.filter((r) => r.paraAdministracion && !r.sku).length,
  };
}
