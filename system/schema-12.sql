-- Other documents the buyer names themselves, like a letter of explanation, a DD-214 or a pension letter.
alter table ft_documents drop constraint ft_documents_kind_check, add constraint ft_documents_kind_check check (kind in ('pre_approval','purchase_contract','other')),
  add label text check (length(label) between 1 and 60), add constraint ft_documents_label check ((kind = 'other') = (label is not null));
