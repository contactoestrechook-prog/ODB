// RENGLONES JUNTADOS: qué parte de lo registrado es de ESTE renglón del papel (1/12/2026).
//
// LEONCIO ARIZU 0175-00004815 (24/11): 14 cajas de La Linda Malbec y, en otro renglón, 8 cajas
// sin cargo. Al cargarla se juntaron («junto en el 1»): 22 cajas × 6 = 132 botellas, y la cuenta
// de la factura cerró. El repaso (scripts/repasar-fichas.ts) comparaba las 84 del primer renglón
// contra las 132 de los dos, y frenaba toda publicación que tocara la carga de facturas.
//
// Se reparte SOLO si no hay nada que suponer: el mismo producto, la misma descripción y las mismas
// unidades por bulto, y lo que dice el papel suma justo lo registrado. Si algo no coincide (la
// persona cambió una cantidad), se compara todo, como siempre, y el repaso frena igual.

type Registrado = {
  renglon?: unknown; producto_id?: unknown; descripcion?: unknown; entra_como?: unknown;
  unidades_por_bulto?: unknown; unidades?: unknown; cantidad_stock?: unknown;
};
type Leido = { descripcion?: unknown; cantidad?: unknown; unidadesPorBulto?: unknown; interpretado?: { cantidad?: unknown } | null } | null | undefined;

const num = (v: unknown): number | null => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/** Lo que entró al stock por este renglón del papel, sin lo de los que se juntaron en él. */
export function registradoDelRenglon(h: Registrado, grupo: Registrado[], items: Leido[]): number | null {
  const total = num(h.cantidad_stock);
  const juntados = grupo.filter((x) => x !== h && String(x.entra_como ?? '') === `junto en el ${h.renglon}`);
  if (total == null || !juntados.length) return total;

  const leido = (r: Registrado) => items[Number(r.renglon) - 1];
  const cantidad = (r: Registrado) => num(leido(r)?.interpretado?.cantidad ?? leido(r)?.cantidad);
  const todos = [h, ...juntados];
  const iguales = todos.every((r) => (
    String(leido(r)?.descripcion ?? '') === String(r.descripcion ?? '')
    && String(r.descripcion ?? '') === String(h.descripcion ?? '')
    && h.producto_id != null && r.producto_id === h.producto_id
    && num(leido(r)?.unidadesPorBulto) === num(leido(h)?.unidadesPorBulto)
    && (cantidad(r) ?? 0) > 0
  ));
  if (!iguales) return total;
  const suma = todos.reduce((s, r) => s + cantidad(r)!, 0);
  return num(h.unidades) === suma ? (total * cantidad(h)!) / suma : total;
}
