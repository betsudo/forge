# Design

Keep the exact closed schema1 file configuration. Add closed schema2 containing
only schema, server and api_key_env. Configure requires exactly one of
--api-key-file PATH or --api-key-env NAME. An exported variable never implicitly
shadows a file profile. Validate a bounded portable variable name and a current
bounded ASCII Forge token during configure and every command; never persist or
print its value. Missing/invalid environment credentials fail with no fallback.

Pass the selected variable name internally to publication signing. Both Git
signer lookup and GPG signing receive explicit child environments omitting that
variable and the conventional FORGE_API_KEY; never mutate the parent environment.
Keep existing file/Action callers compatible, public signing input and current
redaction. This supersedes the file-only consumer restriction, not file safety,
HTTP authentication, key scopes, service credentials or native generation rules.

Use synthetic credentials and loopback HTTP fixtures only. Signed archive and
curl distribution are a separate follow-up #119; old immutable assets remain.
