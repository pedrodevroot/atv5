import type { PublicadorConfiguracao } from '../../application/ports/publicador-configuracao.js';
import {
  EXCHANGE_GOVERNANCA,
  TIPO_CONFIGURACAO_ALTERADA,
  chaveConfiguracao,
  type ConfiguracaoAlterada,
  type ConfiguracaoDinamica,
} from '../../contratos/configuracao-dinamica.js';
import { criarEnvelope } from '../../contratos/mensageria.js';
import type { PublicadorConfirmado } from './publicador-confirmado.js';

export const SERVICO_ALVO = 'cinebridge-api';
export const ORIGEM_GOVERNANCA = 'cinebridge-governanca';

export class PublicadorConfiguracaoRabbitMQ implements PublicadorConfiguracao {
  constructor(
    private readonly publicador: Pick<PublicadorConfirmado, 'publicarNaExchange'>,
    private readonly agora: () => Date = () => new Date(),
  ) {}

  async publicar(configuracao: ConfiguracaoDinamica): Promise<void> {
    const envelope: ConfiguracaoAlterada = criarEnvelope(
      TIPO_CONFIGURACAO_ALTERADA,
      configuracao,
      ORIGEM_GOVERNANCA,
      { ocorridoEm: this.agora() },
    );
    await this.publicador.publicarNaExchange(
      EXCHANGE_GOVERNANCA,
      chaveConfiguracao(SERVICO_ALVO),
      envelope,
      { messageId: envelope.id, type: TIPO_CONFIGURACAO_ALTERADA },
    );
  }
}
