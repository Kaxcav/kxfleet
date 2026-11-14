-- 0027_partition_ticker_grant.sql — O ticker do worker chamava
-- create_month_partitions() e falhava a cada execução com
-- "permission denied for schema public": a função é plpgsql comum, então rodava
-- com o privilégio do chamador, e kxfleet_worker não tem (nem deve ter) DDL em
-- public.
--
-- Em vez de conceder CREATE on schema public ao worker — o que lhe daria DDL
-- arbitrário —, a função passa a ser SECURITY DEFINER: o worker só consegue
-- criar partições por meio dela, e nada além disso. O search_path é fixado na
-- própria função, que é o cuidado obrigatório em SECURITY DEFINER para impedir
-- sequestro de resolução de nomes por quem a executa.

-- +goose Up
alter function create_month_partitions(date, date) security definer;
alter function create_month_partitions(date, date) set search_path = public, pg_temp;

revoke all on function create_month_partitions(date, date) from public;
grant execute on function create_month_partitions(date, date) to kxfleet_worker;

-- +goose Down
revoke execute on function create_month_partitions(date, date) from kxfleet_worker;
alter function create_month_partitions(date, date) reset search_path;
alter function create_month_partitions(date, date) security invoker;
