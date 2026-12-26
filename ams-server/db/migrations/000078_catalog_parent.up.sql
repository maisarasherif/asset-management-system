ALTER TABLE catalog_scope_categories ADD CONSTRAINT catalog_parent_membership FOREIGN KEY (scope_id, main_category_id) REFERENCES catalog_scope_main_categories(scope_id, main_category_id) NOT VALID;
