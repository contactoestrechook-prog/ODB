'use client';

import { useEffect } from 'react';

// Avisa que una PERSONA está usando el sistema (Leandro, 1/12/2026: «ver qué
// usuarios están online, cuándo fue la última vez»). Que el sistema esté abierto
// ya lo sabe el servidor; esto dice si alguien lo toca. No muestra nada.
//
// · Cuenta tocar, escribir (también la pistola) y la rueda del mouse. Lo que el
//   panel hace solo (consultar, recargarse) no cuenta.
// · Sale en el momento y después, como mucho, una vez por minuto. Con la
//   pantalla quieta no manda nada.
// · Va solo el nombre de la pantalla: ni lo que se toca ni lo que se escribe.
// · RESPONDE y los comprobantes están en una página embebida, y lo que pasa
//   adentro no le llega al panel: se escucha también ahí.
const CADA_MS = 60_000;
const REVISAR_MS = 15_000;
const EVENTOS = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;

export function RegistroDeUso() {
  useEffect(() => {
    let ultimoAviso = 0;
    let pendiente = false;
    const escuchados = new Set<EventTarget>();
    const documentosVistos = new WeakSet<Document>();

    const avisar = () => {
      pendiente = false;
      ultimoAviso = Date.now();
      // keepalive: sale aunque justo estén cerrando la pestaña o guardando el celular
      fetch('/api/conexiones', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pantalla: window.location.pathname }),
        keepalive: true,
      }).catch(() => { /* sin internet: se avisa con el próximo toque */ });
    };
    const tocaron = (e: Event) => {
      if (!e.isTrusted) return; // lo disparó el propio programa, no una persona
      pendiente = true;
      if (Date.now() - ultimoAviso >= CADA_MS) avisar();
    };
    const escuchar = (donde: EventTarget) => {
      for (const ev of EVENTOS) donde.addEventListener(ev, tocaron, { capture: true, passive: true });
      escuchados.add(donde);
    };
    const escucharEmbebidas = () => {
      for (const marco of document.querySelectorAll('iframe')) {
        try {
          const doc = marco.contentDocument;
          // cada vez que la página embebida carga, el documento es otro
          if (!doc || documentosVistos.has(doc)) continue;
          documentosVistos.add(doc);
          escuchar(doc);
        } catch { /* es de otro sitio: el navegador no deja escuchar ahí */ }
      }
    };

    const revisar = () => {
      escucharEmbebidas();
      if (pendiente && Date.now() - ultimoAviso >= CADA_MS) avisar();
    };
    const alEsconder = () => { if (document.visibilityState === 'hidden' && pendiente) avisar(); };

    escuchar(window);
    escucharEmbebidas();
    const t = setInterval(revisar, REVISAR_MS);
    document.addEventListener('visibilitychange', alEsconder);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', alEsconder);
      for (const donde of escuchados) for (const ev of EVENTOS) donde.removeEventListener(ev, tocaron, { capture: true });
    };
  }, []);

  return null;
}
