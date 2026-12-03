update public.daisy_program_knowledge
set public_summary='Georgia Dream lists up to $10,000 under Standard and up to $12,500 under PEN and CHOICE. PEN serves public protectors, educators, nurses and other healthcare workers, and active military. CHOICE serves households with a person with a disability. Standard Georgia Dream generally requires a 640 credit score, a $1,000 minimum buyer contribution and homebuyer education.',
    official_links=official_links || '["https://dca.georgia.gov/georgia-dream-loan-program-faqs","https://dca.georgia.gov/affordable-housing/home-ownership/georgia-dream-mortgage-products/homebuyers/how-do-i-steps-obtain"]'::jsonb,
    last_checked='2026-12-02'
where state='GA' and slug='ga-dream';

update public.daisy_program_knowledge
set public_summary='Orange County’s general application intake is currently paused, with exceptions for certain properties. We can help you review other Florida assistance options.',
    last_checked='2026-12-02'
where state='FL' and slug='fl-orange';

update public.daisy_program_knowledge
set public_summary='Broward County has homebuyer purchase assistance in participating areas. Available funding varies by city, and program rules apply.',
    official_links=official_links || '["https://www.broward.org/housing"]'::jsonb,
    last_checked='2026-12-02'
where state='FL' and slug='fl-broward';
