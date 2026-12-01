// El lector de códigos con la cámara, para todas las pantallas. Android trae uno en el
// navegador; iPhone no, y se le carga uno (44 KB, sólo ahí). Es el mismo que usa el armado de
// pedidos (ui/ArmadoPantalla.tsx).
const RESPALDO = 'https://cdn.jsdelivr.net/npm/barcode-detector@3.1.3/dist/iife/polyfill.js';
const FORMATOS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf'];

export async function lectorDeCodigos(): Promise<{ detect: (v: HTMLVideoElement) => Promise<{ rawValue?: string }[]> } | null> {
  const w = globalThis as any;
  if (!w.BarcodeDetector) {
    await new Promise<void>((listo) => {
      const s = document.createElement('script');
      s.src = RESPALDO;
      s.async = true;
      s.onload = () => listo();
      s.onerror = () => { s.remove(); listo(); };
      document.head.appendChild(s);
    });
  }
  if (!w.BarcodeDetector) return null;
  try { return new w.BarcodeDetector({ formats: FORMATOS }); } catch { return new w.BarcodeDetector(); }
}
