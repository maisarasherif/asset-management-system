ALTER TABLE compliance_record_versions
    ADD COLUMN document_number TEXT,
    ADD CONSTRAINT compliance_record_versions_document_number_check
        CHECK (char_length(btrim(document_number)) BETWEEN 1 AND 100);
