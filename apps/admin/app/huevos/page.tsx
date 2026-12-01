import { Pantalla } from '../ui/kit/Pantalla';
import { HuevosAdministracion } from '../ui/salon/Huevos';

export const dynamic = 'force-dynamic';

// Administración le pasa los cajones de huevos a fiambrería y ve qué pasó con cada uno
// (Leandro, 1/12/2026). Fiambrería los recibe y los divide en Salón › Huevos.
export default function PaginaHuevos() {
  return (
    <Pantalla activo="/huevos">
      <HuevosAdministracion />
    </Pantalla>
  );
}
