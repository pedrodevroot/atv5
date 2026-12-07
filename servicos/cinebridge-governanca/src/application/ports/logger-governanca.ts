export interface LoggerGovernanca {
  info(dados: object, mensagem: string): void;
  warn(dados: object, mensagem: string): void;
  error(dados: object, mensagem: string): void;
  debug(dados: object, mensagem: string): void;
}
