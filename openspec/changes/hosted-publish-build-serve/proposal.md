# Publish, build and serve contract artifacts

Refs #4; related #8. Convert the proposed Cloudflare architecture into staged
acceptance criteria. Forge distributes verified compiler bundles and provides
explicit native key builds; it does not cache proofs/test outcomes or optimize CI.
First deliver a reproducible local publication and real SDK fetch workflow.
Cloud infrastructure and asynchronous generation remain later slices.
