-- Match the Unicode whitespace set used by Go's strings.TrimSpace.
-- Keep any legacy rows for review while enforcing the check on writes.
ALTER TABLE projects ADD CONSTRAINT projects_name_not_blank CHECK (
    btrim(project_name, U&'\0009\000A\000B\000C\000D\0020\0085\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000') <> ''
) NOT VALID;
