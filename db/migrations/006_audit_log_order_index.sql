CREATE INDEX audit_log_created_at_id_desc_idx
ON audit_log (created_at DESC, id DESC);
