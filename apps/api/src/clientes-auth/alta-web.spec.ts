// Alta de cuenta desde la tienda web: DNI, WhatsApp y domicilio con barrio, lote y fracción (11/12/2026).
import { BadRequestException } from '@nestjs/common';
import { domicilioDeAlta, soloLoQueFalta, telefonoDeAlta } from './alta-web';

describe('el domicilio del alta, como ya lo escribe el sistema', () => {
  it('barrio, lote y fracción → «Barrio El Principado, Lote 1, Fracción 9» y el barrio aparte', () => {
    expect(domicilioDeAlta({ barrio: 'El Principado', lote: '1', fraccion: '9' })).toEqual({ domicilio: 'Barrio El Principado, Lote 1, Fracción 9', barrio: 'El Principado' });
  });
  it('sin fracción no la nombra; «Barrio», «Lote» y «Fracción» escritos de más no se repiten', () => {
    expect(domicilioDeAlta({ barrio: 'Santa Inés', lote: '76' }).domicilio).toBe('Barrio Santa Inés, Lote 76');
    expect(domicilioDeAlta({ barrio: 'Barrio Privado Los Talas', lote: 'lote 292', fraccion: 'Fracción 3' }))
      .toEqual({ domicilio: 'Barrio Los Talas, Lote 292, Fracción 3', barrio: 'Los Talas' });
  });
  it('barrio sin lote no se acepta', () => {
    expect(() => domicilioDeAlta({ barrio: 'Terralagos' })).toThrow(BadRequestException);
  });
  it('en la calle: calle y número, y la localidad', () => {
    expect(domicilioDeAlta({ calle: 'Perito Moreno 551', localidad: 'Canning' })).toEqual({ domicilio: 'Perito Moreno 551, Canning', barrio: null });
    expect(domicilioDeAlta({})).toEqual({ domicilio: null, barrio: null });
  });
  it('sin restos de marcado ni saltos de línea (el endpoint es público)', () => {
    expect(domicilioDeAlta({ barrio: 'Santa Rita\n<script>', lote: '19' }).domicilio).not.toMatch(/\n|<script>/);
  });
});

describe('el WhatsApp del alta', () => {
  it('se guarda como 549 + 10 cifras', () => {
    expect(telefonoDeAlta('011 15 5177-5014')).toBe('5491151775014');
    expect(telefonoDeAlta('11 5177 5014')).toBe('5491151775014');
    expect(telefonoDeAlta('')).toBeNull();
  });
  it('uno mal escrito frena el alta antes de crear la cuenta', () => {
    expect(() => telefonoDeAlta('1234')).toThrow(BadRequestException);
  });
});

describe('una ficha que ya existe (compró en la caja) no se pisa', () => {
  it('se completa solo lo vacío: el nombre, el WhatsApp y el domicilio que ya están quedan', () => {
    const ficha = { nombre: 'Estela Principado lote1 fraccion9', telefono: '5491100000000', domicilio: null, barrio: '' };
    expect(soloLoQueFalta(ficha, { nombre: 'Otra Persona', telefono: '5491199999999', domicilio: 'Barrio El Principado, Lote 1', barrio: 'El Principado' }))
      .toEqual({ domicilio: 'Barrio El Principado, Lote 1', barrio: 'El Principado' });
  });
  it('lo que no vino no se toca', () => {
    expect(soloLoQueFalta({ telefono: null }, { telefono: null, domicilio: '' })).toEqual({});
  });
});
