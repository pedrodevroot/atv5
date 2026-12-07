import type { Metricas } from '../../../../src/infrastructure/observabilidade/metricas.js';

export async function valorMetrica(
  metricas: Metricas,
  nome: string,
  rotulos: Readonly<Record<string, string>>,
  serie = nome,
): Promise<number | undefined> {
  const dados = await metricas.registro.getSingleMetric(nome)?.get();
  const amostra = dados?.values.find(
    (item) =>
      ('metricName' in item ? item.metricName : nome) === serie &&
      Object.entries(rotulos).every(([chave, esperado]) => item.labels[chave] === esperado),
  );
  return amostra?.value;
}
