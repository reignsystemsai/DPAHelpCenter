-- Launch city is Fort Lauderdale: the made-up homes sit there and nearby, priced like the real market. Houses and townhomes only.
alter table public.ft_homes add column if not exists kind text;
delete from public.ft_homes where sample and id > 'S5';
insert into public.ft_homes (id, sample, kind, price, beds, baths, sqft, address, city, zip, lat, lng, brokerage, about, modified_at, added_at) values
 ('S1', true, 'House', 615000, 3, 2, 1480, '120 Sample St', 'Fort Lauderdale', '33312', 26.0990, -80.1790, 'Sample Brokerage', 'Made-up home for the preview. Fenced yard and a one-car garage.', now(), now()),
 ('S2', true, 'Townhome', 389000, 2, 2.5, 1240, '48 Example Ave', 'Plantation', '33317', 26.1210, -80.2370, 'Sample Brokerage', 'Made-up townhome for the preview. Community pool.', now() - interval '1 hour', now()),
 ('S3', true, 'House', 549000, 3, 2, 1350, '77 Sample Ct', 'Hollywood', '33021', 26.0230, -80.1890, 'Sample Brokerage', 'Made-up home for the preview. Pool and a carport.', now() - interval '2 hours', now()),
 ('S4', true, 'House', 445000, 2, 1, 940, '9 Preview Rd', 'Oakland Park', '33334', 26.1780, -80.1430, 'Sample Brokerage', 'Made-up home for the preview. Big yard.', now() - interval '3 hours', now()),
 ('S5', true, 'Townhome', 465000, 3, 2.5, 1610, '310 Example Blvd', 'Davie', '33324', 26.0800, -80.2650, 'Sample Brokerage', 'Made-up townhome for the preview. One-car garage and a new roof.', now() - interval '4 hours', now()),
 ('S6', true, 'House', 725000, 4, 3, 2050, '15 Sample Ln', 'Fort Lauderdale', '33308', 26.1890, -80.1130, 'Sample Brokerage', 'Made-up home for the preview. Pool, two-car garage and a new roof.', now() - interval '5 hours', now()),
 ('S7', true, 'House', 525000, 3, 2, 1420, '204 Preview Ct', 'Pompano Beach', '33060', 26.2310, -80.1230, 'Sample Brokerage', 'Made-up home for the preview. Fenced yard.', now() - interval '6 hours', now()),
 ('S8', true, 'Townhome', 429000, 3, 2.5, 1520, '62 Example Way', 'Fort Lauderdale', '33311', 26.1420, -80.1720, 'Sample Brokerage', 'Made-up townhome for the preview. Two parking spots.', now() - interval '7 hours', now())
on conflict (id) do update set kind = excluded.kind, price = excluded.price, beds = excluded.beds, baths = excluded.baths, sqft = excluded.sqft, address = excluded.address, city = excluded.city, zip = excluded.zip, lat = excluded.lat, lng = excluded.lng, about = excluded.about, modified_at = excluded.modified_at where ft_homes.sample;
notify pgrst, 'reload schema';
