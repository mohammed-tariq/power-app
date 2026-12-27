-- Security Advisor: pin the trigger function's search_path (it only uses clock_timestamp()).
alter function public.sync_rows_touch() set search_path = '';
