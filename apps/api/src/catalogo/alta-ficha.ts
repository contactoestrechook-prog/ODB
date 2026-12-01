import { implicados } from '../auth/roles';
import type { CrearProductoDto } from './productos-admin.service';

// QUIÉN CREA PRODUCTOS Y CON QUÉ DATOS (Leandro, 1/12/2026: «tienen que poder cargar productos de
// forma manual», y que sea también para que caja y depósito los creen en el catálogo).
//
//  · Dueño, gerente, compras y administración: el alta completa, como siempre.
//  · Caja y depósito: solo la ficha. El precio y el costo los completa administración, y el stock
//    entra con la factura (misma regla del 1/12/2026). El servidor descarta todo lo demás aunque
//    lo manden, así que no depende de lo que muestre la pantalla.

const ALTA_COMPLETA = ['dueno', 'gerente', 'comprador'];
/** Los que pueden crear: los del alta completa (administración hereda compras) y los de la ficha. */
export const CREAN_PRODUCTOS = [...ALTA_COMPLETA, 'cajero', 'deposito'] as const;

/** ¿Alguno de sus roles hace el alta completa? Quien es administración y caja, sí. */
export function haceAltaCompleta(roles: readonly string[]): boolean {
  return roles.some((r) => implicados(r).some((x) => ALTA_COMPLETA.includes(x)));
}

export type FichaDto = Pick<CrearProductoDto,
  'nombre' | 'rubro' | 'marca' | 'codigoBarras' | 'codigosBarras' | 'volumenMl' | 'unidadesPack' | 'graduacion'
  | 'esAlcohol' | 'vendidoPorPeso' | 'controlaVencimiento'
> & {
  /** miró los que se llaman parecido y ninguno es este */
  esOtroProducto?: boolean;
};

const texto = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '') || undefined;
const positivo = (v: unknown) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : undefined);

/** Lo único que se guarda de lo que mandan caja y depósito. Es una lista de lo permitido. */
export function soloLaFicha(dto: FichaDto): CrearProductoDto {
  const graduacion = positivo(dto.graduacion);
  return {
    nombre: texto(dto.nombre) ?? '',
    rubro: texto(dto.rubro),
    marca: texto(dto.marca),
    codigoBarras: texto(dto.codigoBarras),
    codigosBarras: (Array.isArray(dto.codigosBarras) ? dto.codigosBarras : []).map(texto).filter((c): c is string => !!c).slice(0, 10),
    volumenMl: positivo(dto.volumenMl),
    unidadesPack: positivo(dto.unidadesPack),
    graduacion,
    esAlcohol: dto.esAlcohol === true || graduacion !== undefined, // con graduación es +18 sí o sí
    vendidoPorPeso: dto.vendidoPorPeso === true,
    controlaVencimiento: dto.controlaVencimiento === true,
  };
}
