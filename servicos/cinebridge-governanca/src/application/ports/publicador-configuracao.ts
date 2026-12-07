import type { ConfiguracaoDinamica } from '../../contratos/configuracao-dinamica.js';

export interface PublicadorConfiguracao {
  publicar(configuracao: ConfiguracaoDinamica): Promise<void>;
}
