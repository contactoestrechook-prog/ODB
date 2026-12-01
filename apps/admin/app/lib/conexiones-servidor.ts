import { TITULOS } from '../ui/Header';
import { nombreDePantalla, type Conexiones } from './conexiones';

// Solo en el servidor: el nombre de cada pantalla sale del menú (Header lee la
// sesión). Va a la pantalla «Caja», nunca la ruta «/caja».
export function conPantallas(datos: Conexiones): Conexiones {
  return { ...datos, personas: datos.personas.map((p) => ({ ...p, pantalla: nombreDePantalla(p.pantalla, TITULOS) })) };
}
