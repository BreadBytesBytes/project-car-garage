-- Parent cascades may clear Vehicle, Task and capture context in different orders.
-- Keep referential integrity at commit, after all SET NULL/CASCADE actions complete.
alter table public.private_references
 alter constraint private_references_garage_id_fkey deferrable initially deferred,
 alter constraint private_references_vehicle_id_fkey deferrable initially deferred,
 alter constraint private_references_task_id_fkey deferrable initially deferred,
 alter constraint private_references_source_inbox_item_id_fkey deferrable initially deferred;
