-- When a buyer taps yes to starting from the home address on their loan application.
alter table ft_clients add address_ok_at timestamptz;
