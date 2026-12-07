import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';

export function tratarErro(
  erro: FastifyError | Error,
  requisicao: FastifyRequest,
  resposta: FastifyReply,
) {
  if ('validation' in erro && erro.validation) {
    return resposta.status(400).send({
      codigo: 'REQUISICAO_INVALIDA',
      mensagem: 'A requisição não atende ao contrato esperado.',
      detalhes: erro.validation.map(
        (falha) =>
          `${falha.instancePath || erro.validationContext || 'requisicao'}: ${falha.message ?? ''}`,
      ),
    });
  }

  requisicao.log.error({ err: erro }, 'Erro inesperado ao atender a requisição');
  return resposta.status(500).send({
    codigo: 'ERRO_INTERNO',
    mensagem: 'Erro inesperado no cinebridge-governanca.',
  });
}
