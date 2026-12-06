ALTER TABLE tickets
    ADD COLUMN creation_request_id UUID,
    ADD CONSTRAINT tickets_user_creation_request_key UNIQUE (user_id, creation_request_id);
