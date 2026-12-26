-- The next available agent takes each showing. The buyer keeps one with "Set my agent", or asks for someone new.
alter table ft_clients add kept boolean not null default false;
