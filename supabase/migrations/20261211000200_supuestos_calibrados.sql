-- Volatilidad y sensibilidades medidas con precios mensuales en dólares, 2016-01 a 2026-11
-- (calibracion/calibrar.mjs, corrida del 11/12/2026). No cambia rendimientos ni golpes de crisis.
-- Cada fila se actualiza solo si todavía tiene los valores de antes, así no pisa una edición a mano.

update public.supuestos_rubros set vol = 0.3, beta_ar = 0.34, beta_global = 0.04
  where id = 'pesos' and vol = 0.28 and beta_ar = 0.6 and beta_global = 0.1;

update public.supuestos_rubros set vol = 0.44, beta_ar = 0.9, beta_global = 0.4
  where id = 'soberanos' and vol = 0.24 and beta_ar = 0.85 and beta_global = 0.2;

update public.supuestos_rubros set vol = 0.54, beta_ar = 0.65, beta_global = 0.31
  where id = 'merval' and vol = 0.42 and beta_ar = 0.8 and beta_global = 0.3;

update public.supuestos_rubros set vol = 0.15, beta_ar = 0, beta_global = 1
  where id = 'cedears' and vol = 0.17 and beta_ar = 0.1 and beta_global = 0.95;
