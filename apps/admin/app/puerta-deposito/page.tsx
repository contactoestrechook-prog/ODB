import { Pantalla } from '../ui/kit/Pantalla';
import { Conciliaciones } from '../ui/recepcion/Conciliaciones';

export const dynamic = 'force-dynamic';

// Lo que se recibió y espera su factura (5/11/2026). Desde el 1/12/2026 es la misma lista de
// Facturas de compra: escribir el número acá ya no suma al stock, lo suma cargar la factura.
export default function PuertaDeposito() {
  return (
    <Pantalla activo="/puerta-deposito" ancho="ancho">
      <Conciliaciones />
    </Pantalla>
  );
}
