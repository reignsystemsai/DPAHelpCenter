-- We only serve Florida right now.
delete from public.daisy_program_knowledge where state = 'GA';
update public.daisy_call_scripts set content = jsonb_set(content, '{script_text}', to_jsonb(
  replace(replace(content->>'script_text',
    E'[If Georgia, say:]\nThat''s great. For those who qualify, programs can help with up to $12,500 in Georgia toward your down payment or closing costs.\n\n', ''),
    'up to $35,000 in Florida or up to $12,500 in Georgia', 'up to $35,000 in Florida'))), version = version + 1, updated_at = now()
where content->>'script_text' ~ 'Georgia';
