'use client';

import { useEffect, useRef } from 'react';
import { codigoDeLaRafaga, conTecla, SIN_RAFAGA } from '../../lib/rafaga-lector';

/**
 * El lector de mano, en toda la pantalla: no hace falta tocar ningún campo. Si el cursor está
 * en la cantidad, el código no cae ahí: el campo vuelve a lo que tenía y se usa el código
 * (lib/rafaga-lector.ts). Con `activo` en false (una ventana abierta) no hace nada.
 */
export function usePistola(alLeer: (codigo: string) => void, activo = true) {
  const avisar = useRef(alLeer);
  avisar.current = alLeer;
  useEffect(() => {
    if (!activo) return;
    let rafaga = SIN_RAFAGA;
    const alTeclear = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      const campo = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement ? e.target : null;
      if (e.key === 'Enter') {
        const codigo = codigoDeLaRafaga(rafaga, performance.now());
        const antes = rafaga.antes;
        rafaga = SIN_RAFAGA;
        if (!codigo) return; // un Enter de una persona
        e.preventDefault();
        e.stopPropagation();
        if (campo) {
          // así React se entera de que el campo volvió a lo de antes
          const proto = campo instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
          Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(campo, antes);
          campo.dispatchEvent(new Event('input', { bubbles: true }));
        }
        avisar.current(codigo);
        return;
      }
      if (e.key.length === 1) rafaga = conTecla(rafaga, e.key, performance.now(), campo?.value ?? '');
    };
    window.addEventListener('keydown', alTeclear, true);
    return () => window.removeEventListener('keydown', alTeclear, true);
  }, [activo]);
}
