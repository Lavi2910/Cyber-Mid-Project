ALTER TABLE ticket_messages
    ADD COLUMN reply_request_id UUID,
    ADD CONSTRAINT ticket_messages_reply_request_key UNIQUE (ticket_id, author_id, reply_request_id);
