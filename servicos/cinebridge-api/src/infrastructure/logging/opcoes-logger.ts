import { pino, type Logger, type LoggerOptions } from 'pino';
import type { Config } from '../../config/config.js';
import { criarOpcoesLogger as criarOpcoesBase } from '../observabilidade/logs.js';

export const NOME_SERVICO = 'cinebridge-api';

export function criarOpcoesLogger(config: Config): LoggerOptions {
  return {
    ...criarOpcoesBase({
      servico: NOME_SERVICO,
      nivel: config.ambiente === 'test' ? 'silent' : config.log.nivel,
      desenvolvimento: config.ambiente === 'development',
    }),
    redact: ['req.headers.authorization'],
  };
}

export function criarLogger(config: Config): Logger {
  return pino(criarOpcoesLogger(config));
}
