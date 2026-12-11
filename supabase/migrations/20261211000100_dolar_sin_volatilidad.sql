-- El dólar MEP medido en dólares no se mueve: con volatilidad 1% una cartera 100% en dólares
-- mostraba 51% de chance de perder. Solo cambia el valor de carga; si alguien lo editó, se respeta.
update public.supuestos_rubros set vol = 0 where id = 'mep' and vol = 0.01;
