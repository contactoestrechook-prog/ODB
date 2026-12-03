import { Body, Controller, ForbiddenException, Headers, HttpCode, Post } from '@nestjs/common';
import { timingSafeEqual } from 'crypto';
import { Publico } from '../auth/decorators';
import { BotService } from './bot.service';

// UN SOLO INTERRUPTOR (Leandro, 3/12/2026). Cuando en la app de RESPONDE tocan IA/Vos en una charla
// de ODB (o escriben desde ahí, que la pone en «Vos»), la base de RESPONDE avisa acá en el momento
// (disparador responde.avisar_interruptor, db/responde-interruptor-unico.sql) y el cambio se aplica
// a la charla de ODB, que es la que manda. Lo que cambia ODB vuelve a la app por odb_interruptor,
// marcado para que no rebote. No usa la API key del bot: se protege con la clave del puente, la
// misma que ODB usa para escribirle a RESPONDE (RESPONDE_PUENTE_CLAVE / responde.puentes_externos).
@Publico()
@Controller('bot/responde')
export class RespondeInterruptorController {
  constructor(private readonly bot: BotService) {}

  @Post('interruptor')
  @HttpCode(200)
  async interruptor(@Body() b: any, @Headers('x-puente-clave') clave?: string) {
    const esperada = process.env.RESPONDE_PUENTE_CLAVE ?? '';
    const dada = String(clave ?? '');
    const ok = !!esperada && dada.length === esperada.length && timingSafeEqual(Buffer.from(dada), Buffer.from(esperada));
    if (!ok) throw new ForbiddenException('Clave del puente inválida');
    return this.bot.interruptorDesdeResponde({
      whatsappId: String(b?.whatsapp_id ?? ''),
      linea: b?.linea ? String(b.linea) : null,
      modoHumano: b?.modo_humano === true,
      hasta: b?.hasta ? String(b.hasta) : null,
    });
  }
}
