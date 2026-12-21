# Standalone publishing CLI installer

Refs #119. Provide a curl-accessible installation of zkforge without cloning or
Nix. Package the current source, including explicit file/environment credentials,
in a new immutable signed small release; preserve historical releases.
