import { Montserrat } from 'next/font/google';

// La letra de las etiquetas de góndola: Montserrat, la de la web de ODB y la del
// «PREMIUM» del logo. La etiqueta se dibuja en el navegador con esta letra y le
// llega a la impresora como imagen, así sale igual en la Zebra que en pantalla.
// next/font la sirve desde el mismo dominio: el equipo de mano no la pide a Google.
export const letraEtiqueta = Montserrat({
  subsets: ['latin'],
  weight: ['600', '700', '800'],
  display: 'block',
  preload: false,
});
