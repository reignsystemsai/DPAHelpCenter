create table public.daisy_program_knowledge (
  slug text primary key,
  state text not null check (state in ('FL','GA')),
  name text not null,
  agency text not null,
  aliases text not null,
  official_url text not null check (official_url like 'https://%'),
  official_links jsonb not null,
  public_summary text not null,
  max_amount text,
  last_checked date not null
);
alter table public.daisy_program_knowledge enable row level security;
revoke all on public.daisy_program_knowledge from public, anon, authenticated;
grant select on public.daisy_program_knowledge to service_role;

create table public.daisy_text_practice_sessions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  mode text not null check (mode in ('inbound','outbound')),
  test_only boolean not null default true check (test_only),
  label text not null,
  payload jsonb not null,
  turns jsonb not null default '[]' check (jsonb_typeof(turns)='array'),
  stage text not null default 'identity',
  program_questions integer not null default 0 check (program_questions between 0 and 2),
  revision integer not null default 0,
  ended boolean not null default false,
  verdict text not null default 'pending' check (verdict in ('pending','pass','fail')),
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.daisy_text_practice_sessions(owner_id,created_at desc);
alter table public.daisy_text_practice_sessions enable row level security;
revoke all on public.daisy_text_practice_sessions from public, anon, authenticated;
grant select,insert,update on public.daisy_text_practice_sessions to service_role;

insert into public.daisy_program_knowledge
select * from jsonb_populate_recordset(null::public.daisy_program_knowledge,$bank$[
  {
    "state": "FL",
    "slug": "fl-housing",
    "name": "Florida Housing Homebuyer Program",
    "agency": "Florida Housing",
    "aliases": "florida housing|bond program|first-time homebuyer bond",
    "official_url": "https://floridahousing.org/programs/homebuyer-overview-page",
    "public_summary": "Florida Housing lists statewide homebuyer programs through participating lenders.",
    "max_amount": null,
    "official_links": [
      "https://floridahousing.org/programs/homebuyer-overview-page"
    ],
    "last_checked": "2026-12-02"
  },
  {
    "state": "FL",
    "slug": "fl-hometown",
    "name": "Florida Hometown Heroes",
    "agency": "Florida Housing",
    "aliases": "hometown heroes|hometown hero",
    "official_url": "https://www.floridahousing.org/live-local-act/hometown-heroes-program",
    "public_summary": "The program is generally for first-time buyers in eligible occupations. Funding is first-come, first-served when available.",
    "max_amount": "$35,000",
    "official_links": [
      "https://www.floridahousing.org/live-local-act/hometown-heroes-program",
      "https://www.floridahousing.org/programs/homebuyer-overview-page/hometown-heroes"
    ],
    "last_checked": "2026-12-02"
  },
  {
    "state": "FL",
    "slug": "fl-assist",
    "name": "Florida Assist",
    "agency": "Florida Housing",
    "aliases": "florida assist|fl assist",
    "official_url": "https://floridahousing.org/programs/homebuyer-overview-page",
    "public_summary": "The program offers down payment assistance through participating Florida Housing lenders. The assistance is generally repaid after certain ownership or occupancy changes.",
    "max_amount": "$10,000",
    "official_links": [
      "https://floridahousing.org/programs/homebuyer-overview-page"
    ],
    "last_checked": "2026-12-02"
  },
  {
    "state": "FL",
    "slug": "fl-hlp",
    "name": "Florida Homeownership Loan Program",
    "agency": "Florida Housing",
    "aliases": "fl hlp|florida homeownership loan program",
    "official_url": "https://floridahousing.org/programs/homebuyer-overview-page",
    "public_summary": "The state lists this as a separate down payment assistance option through participating lenders.",
    "max_amount": "$12,500",
    "official_links": [
      "https://floridahousing.org/programs/homebuyer-overview-page"
    ],
    "last_checked": "2026-12-02"
  },
  {
    "state": "FL",
    "slug": "fl-plus",
    "name": "HFA Preferred and HFA Advantage PLUS",
    "agency": "Florida Housing",
    "aliases": "hfa preferred|hfa advantage|florida plus|preferred plus|hfa plus",
    "official_url": "https://floridahousing.org/programs/homebuyer-overview-page",
    "public_summary": "The PLUS programs list assistance that can be forgiven over time if program conditions are met.",
    "max_amount": null,
    "official_links": [
      "https://floridahousing.org/programs/homebuyer-overview-page"
    ],
    "last_checked": "2026-12-02"
  },
  {
    "state": "FL",
    "slug": "fl-orange",
    "name": "Orange County Down Payment Assistance",
    "agency": "Orange County",
    "aliases": "orange county|orange county florida",
    "official_url": "https://engageorange.ocfl.net/down-payment-assistance",
    "public_summary": "Orange County offers assistance for first-time buyers in the county. The county posts current application restrictions and exceptions on its page.",
    "max_amount": "$70,000",
    "official_links": [
      "https://engageorange.ocfl.net/down-payment-assistance",
      "https://www.orlando.gov/Building-Development/Housing-and-Development-Grants-Incentives-and-Assistance/Housing-Assistance-Programs/Request-Down-Payment-Assistance"
    ],
    "last_checked": "2026-12-02"
  },
  {
    "state": "FL",
    "slug": "fl-hillsborough",
    "name": "Hillsborough County Home Sweet Home",
    "agency": "Hillsborough County",
    "aliases": "hillsborough county|hillsborough|home sweet home",
    "official_url": "https://hcfl.gov/residents/human-services/affordable-housing-assistance/down-payment-assistance",
    "public_summary": "The county lists Home Sweet Home and an Affordable Income Subsidy Grant. The location of the home affects which program applies.",
    "max_amount": null,
    "official_links": [
      "https://hcfl.gov/residents/human-services/affordable-housing-assistance/down-payment-assistance",
      "https://ehousingplus.com/homeownership/hfa-hillsborough-county/program-highlights/"
    ],
    "last_checked": "2026-12-02"
  },
  {
    "state": "FL",
    "slug": "fl-tampa",
    "name": "City of Tampa Mortgage Assistance",
    "agency": "City of Tampa",
    "aliases": "tampa|dare to own|tampa cra",
    "official_url": "https://www.tampa.gov/housing-and-community-development/programs/mortgage-assistance",
    "public_summary": "The city lists separate homebuyer assistance programs, including programs for properties in designated areas.",
    "max_amount": null,
    "official_links": [
      "https://www.tampa.gov/housing-and-community-development/programs/mortgage-assistance"
    ],
    "last_checked": "2026-12-02"
  },
  {
    "state": "FL",
    "slug": "fl-dade-hap",
    "name": "Miami-Dade Economic Advocacy Trust Homeownership Assistance",
    "agency": "Miami-Dade County",
    "aliases": "economic advocacy trust|mdeat|hap program",
    "official_url": "https://www.miamidade.gov/global/government/trusts/economicadvocacy/pathway-to-homeownership.page",
    "public_summary": "The trust lists down payment help for homebuyers and provides its own requirements.",
    "max_amount": null,
    "official_links": [
      "https://www.miamidade.gov/global/government/trusts/economicadvocacy/pathway-to-homeownership.page",
      "https://www.miamidade.gov/economicadvocacytrust/homeownership.asp"
    ],
    "last_checked": "2026-12-02"
  },
  {
    "state": "FL",
    "slug": "fl-dade",
    "name": "Miami-Dade Homebuyer Down Payment Assistance",
    "agency": "Miami-Dade County",
    "aliases": "miami-dade|miami dade|dade county",
    "official_url": "https://www.miamidade.gov/global/housing/downpayment-assistance.page",
    "public_summary": "The county lists assistance for first-time buyers and requires approved counseling or education. Funding and availability can change.",
    "max_amount": "$35,000",
    "official_links": [
      "https://www.miamidade.gov/global/housing/downpayment-assistance.page"
    ],
    "last_checked": "2026-12-02"
  },
  {
    "state": "FL",
    "slug": "fl-miami",
    "name": "City of Miami First-Time Homebuyer Assistance",
    "agency": "City of Miami",
    "aliases": "city of miami|miami first-time",
    "official_url": "https://www.miami.gov/residents/housing/apply-for-first-time-homebuyer-assistance",
    "public_summary": "This separate city program applies to properties inside Miami city limits.",
    "max_amount": null,
    "official_links": [
      "https://www.miami.gov/residents/housing/apply-for-first-time-homebuyer-assistance"
    ],
    "last_checked": "2026-12-02"
  },
  {
    "state": "FL",
    "slug": "fl-broward",
    "name": "Broward Homebuyer Purchase Assistance",
    "agency": "Broward County",
    "aliases": "broward county|broward",
    "official_url": "https://www.broward.org/Housing/Pages/Homebuyer.aspx",
    "public_summary": "Funds vary by city or commission district. Broward posts current availability and participating lender information.",
    "max_amount": "$120,000",
    "official_links": [
      "https://www.broward.org/Housing/Pages/Homebuyer.aspx"
    ],
    "last_checked": "2026-12-02"
  },
  {
    "state": "GA",
    "slug": "ga-dream",
    "name": "Georgia Dream Homeownership Program",
    "agency": "Georgia Department of Community Affairs",
    "aliases": "georgia dream|georgia dream standard|standard program",
    "official_url": "https://dca.georgia.gov/affordable-housing/home-ownership/georgia-dream-mortgage-products/georgia-dream",
    "public_summary": "Georgia Dream lists statewide assistance options through participating lenders.",
    "max_amount": null,
    "official_links": [
      "https://dca.georgia.gov/affordable-housing/home-ownership/georgia-dream-mortgage-products/georgia-dream",
      "https://dca.georgia.gov/node/3776",
      "https://gadream.com"
    ],
    "last_checked": "2026-12-02"
  },
  {
    "state": "GA",
    "slug": "ga-standard",
    "name": "Georgia Dream Standard",
    "agency": "Georgia Department of Community Affairs",
    "aliases": "dream standard|standard assistance|standard down payment",
    "official_url": "https://dca.georgia.gov/affordable-housing/home-ownership/georgia-dream-mortgage-products/georgia-dream",
    "public_summary": "Standard is the general down payment assistance option under Georgia Dream.",
    "max_amount": "$10,000",
    "official_links": [
      "https://dca.georgia.gov/affordable-housing/home-ownership/georgia-dream-mortgage-products/georgia-dream"
    ],
    "last_checked": "2026-12-02"
  },
  {
    "state": "GA",
    "slug": "ga-pen",
    "name": "Georgia Dream PEN",
    "agency": "Georgia Department of Community Affairs",
    "aliases": "georgia dream pen|pen|protectors|educators|nurses|active military",
    "official_url": "https://dca.georgia.gov/affordable-housing/home-ownership/georgia-dream-mortgage-products/georgia-dream",
    "public_summary": "PEN is generally for public protectors, educators, health care workers, and active military.",
    "max_amount": "$12,500",
    "official_links": [
      "https://dca.georgia.gov/affordable-housing/home-ownership/georgia-dream-mortgage-products/georgia-dream"
    ],
    "last_checked": "2026-12-02"
  },
  {
    "state": "GA",
    "slug": "ga-choice",
    "name": "Georgia Dream CHOICE",
    "agency": "Georgia Department of Community Affairs",
    "aliases": "georgia dream choice|choice|household with a disability",
    "official_url": "https://dca.georgia.gov/affordable-housing/home-ownership/georgia-dream-mortgage-products/georgia-dream",
    "public_summary": "CHOICE is generally for households with a family member living with a disability.",
    "max_amount": "$12,500",
    "official_links": [
      "https://dca.georgia.gov/affordable-housing/home-ownership/georgia-dream-mortgage-products/georgia-dream"
    ],
    "last_checked": "2026-12-02"
  },
  {
    "state": "GA",
    "slug": "ga-peach-plus",
    "name": "Georgia Dream Peach Plus",
    "agency": "Georgia Department of Community Affairs",
    "aliases": "peach plus",
    "official_url": "https://dca.georgia.gov/affordable-housing/home-ownership/georgia-dream-mortgage-products/homebuyers",
    "public_summary": "Peach Plus lists options for first-time and repeat buyers under different program rules.",
    "max_amount": null,
    "official_links": [
      "https://dca.georgia.gov/affordable-housing/home-ownership/georgia-dream-mortgage-products/homebuyers"
    ],
    "last_checked": "2026-12-02"
  },
  {
    "state": "GA",
    "slug": "ga-peach-advantage",
    "name": "Georgia Dream Peach Advantage",
    "agency": "Georgia Department of Community Affairs",
    "aliases": "peach advantage",
    "official_url": "https://dca.georgia.gov/affordable-housing/home-ownership/georgia-dream-mortgage-products/homebuyers",
    "public_summary": "Peach Advantage lists options for first-time and repeat buyers under different program rules.",
    "max_amount": null,
    "official_links": [
      "https://dca.georgia.gov/affordable-housing/home-ownership/georgia-dream-mortgage-products/homebuyers"
    ],
    "last_checked": "2026-12-02"
  },
  {
    "state": "GA",
    "slug": "ga-peach-select",
    "name": "Georgia Dream Peach Select VA",
    "agency": "Georgia Department of Community Affairs",
    "aliases": "peach select|veteran|veterans|military va",
    "official_url": "https://dca.georgia.gov/affordable-housing/home-ownership/georgia-dream-mortgage-products/peach-select-va-loan-program",
    "public_summary": "The state lists Peach Select VA for eligible military buyers and says it does not include Georgia Dream down payment assistance.",
    "max_amount": null,
    "official_links": [
      "https://dca.georgia.gov/affordable-housing/home-ownership/georgia-dream-mortgage-products/peach-select-va-loan-program"
    ],
    "last_checked": "2026-12-02"
  },
  {
    "state": "GA",
    "slug": "ga-fulton",
    "name": "Fulton County Homeownership Program",
    "agency": "Fulton County",
    "aliases": "fulton county|fulton|fulton hop",
    "official_url": "https://www.fultoncountyga.gov/inside-fulton-county/fulton-county-departments/community-development/fulton-homeownership-program",
    "public_summary": "The county lists assistance for first-time buyers in eligible areas outside the City of Atlanta.",
    "max_amount": "$22,500",
    "official_links": [
      "https://www.fultoncountyga.gov/inside-fulton-county/fulton-county-departments/community-development/fulton-homeownership-program"
    ],
    "last_checked": "2026-12-02"
  },
  {
    "state": "GA",
    "slug": "ga-atlanta",
    "name": "Invest Atlanta Homebuyer Incentives",
    "agency": "Invest Atlanta",
    "aliases": "invest atlanta|atlanta|beltline|homenow",
    "official_url": "https://www.investatlanta.com/homebuyers",
    "public_summary": "Invest Atlanta lists separate homebuyer incentives for properties within the City of Atlanta.",
    "max_amount": null,
    "official_links": [
      "https://www.investatlanta.com/homebuyers"
    ],
    "last_checked": "2026-12-02"
  },
  {
    "state": "GA",
    "slug": "ga-gwinnett",
    "name": "Gwinnett Homestretch",
    "agency": "Gwinnett County",
    "aliases": "gwinnett|homestretch",
    "official_url": "https://www.gwinnettcounty.com/government/departments/planning-development/services/hud-programs/down-payment-assistance",
    "public_summary": "Homestretch helps eligible first-time buyers purchase in Gwinnett County. The county provides an application and counseling information.",
    "max_amount": "$10,000",
    "official_links": [
      "https://www.gwinnettcounty.com/government/departments/planning-development/services/hud-programs/down-payment-assistance"
    ],
    "last_checked": "2026-12-02"
  },
  {
    "state": "GA",
    "slug": "ga-dekalb",
    "name": "DeKalb County First-Time Homebuyer Program",
    "agency": "DeKalb County",
    "aliases": "dekalb|de kalb|homestart",
    "official_url": "https://www.dekalbcountyga.gov/community-development/dekalb-first-time-homebuyersdown-payment-assistance-program",
    "public_summary": "DeKalb lists assistance for eligible first-time buyers. Availability and new program details can change.",
    "max_amount": null,
    "official_links": [
      "https://www.dekalbcountyga.gov/community-development/dekalb-first-time-homebuyersdown-payment-assistance-program"
    ],
    "last_checked": "2026-12-02"
  },
  {
    "state": "GA",
    "slug": "ga-cobb",
    "name": "Cobb County My Home",
    "agency": "Cobb County",
    "aliases": "cobb county|cobb|my home",
    "official_url": "https://cobbcounty.org/node/10039",
    "public_summary": "Cobb County lists homebuyer assistance through participating lenders. Doug’s team can explain what applies to a particular buyer.",
    "max_amount": null,
    "official_links": [
      "https://cobbcounty.org/node/10039",
      "https://georgiabuyerdpa.com/cobb"
    ],
    "last_checked": "2026-12-02"
  },
  {
    "state": "GA",
    "slug": "ga-chatham",
    "name": "Savannah DreamMaker",
    "agency": "City of Savannah",
    "aliases": "chatham|savannah|dreammaker",
    "official_url": "https://savannahga.gov/3401/DreamMaker-Home-Purchase-Assistance",
    "public_summary": "DreamMaker lists purchase assistance for eligible first-time buyers inside the City of Savannah. Assistance varies by location and home type.",
    "max_amount": "$50,000",
    "official_links": [
      "https://savannahga.gov/3401/DreamMaker-Home-Purchase-Assistance"
    ],
    "last_checked": "2026-12-02"
  }
]
$bank$::jsonb);
