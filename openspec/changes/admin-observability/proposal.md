# Explicit administration for the Forge preview

Refs #108. Keep ordinary publishing, keys and onboarding focused on the signed-in
account. Add a separate, calm read-only `/admin` area for the explicitly configured
numeric GitHub administrator, initially yshyn-iohk (`102033808`). The user explicitly
selected one account with an Admin switch, rather than a separate admin account.

Do not change publication ownership, account/quota admission, credential lifecycle,
billing, public SDK delivery, native generation or qualified dependency pins. No
administrative mutation, impersonation, deletion or quota override is included.
