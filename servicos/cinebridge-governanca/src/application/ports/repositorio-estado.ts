import type { EstadoGovernanca } from '../../domain/estado-governanca.js';

export interface RepositorioEstado {
  carregar(): Promise<EstadoGovernanca | undefined>;
  salvar(estado: EstadoGovernanca): Promise<void>;
}
