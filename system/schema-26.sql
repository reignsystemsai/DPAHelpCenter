-- The same offer tools for a realtor working under another broker. The broker's name goes on everything that leaves here for that offer.
alter table public.ft_offers add column if not exists brand text;
notify pgrst, 'reload schema';
