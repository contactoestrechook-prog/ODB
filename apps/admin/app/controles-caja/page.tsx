import { Pantalla } from '../ui/kit/Pantalla';
import { ControlesCaja } from '../ui/ControlesCaja';

export const dynamic = 'force-dynamic';

export default async function Controles({ searchParams }: { searchParams: Promise<{ dia?: string }> }) {
  const { dia } = await searchParams;
  const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());
  return (
    <Pantalla activo="/controles-caja">
      <ControlesCaja hoy={hoy} diaInicial={/^\d{4}-\d{2}-\d{2}$/.test(dia ?? '') ? dia! : hoy} />
    </Pantalla>
  );
}
